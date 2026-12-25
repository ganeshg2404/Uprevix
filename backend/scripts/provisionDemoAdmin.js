"use strict";

require("dotenv").config();

const bcrypt = require("bcrypt");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const ADMIN_EMAIL = "admin-demo@example.com";
const ADMIN_NAME = "Uprevix Demo Admin";

async function main() {

    assert.ok(
        isLocalAdminEnvironment(),
        "Local development environment required"
    );

    const connection = await pool.getConnection();

    let transactionStarted = false;

    try {

        const [database] = await connection.query(
            "SELECT DATABASE() AS name"
        );

        assert.equal(
            database[0].name,
            "uprevix"
        );

        await connection.beginTransaction();

        transactionStarted = true;

        const [existing] = await connection.execute(
            `SELECT id, name, email, role, status
             FROM users
             WHERE email = ?
             FOR UPDATE`,
            [ADMIN_EMAIL]
        );

        if (existing.length > 0) {

            const account = existing[0];

            assert.equal(account.email, ADMIN_EMAIL);
            assert.equal(account.name, ADMIN_NAME);
            assert.equal(account.role, "admin");
            assert.equal(account.status, "suspended");

            await connection.rollback();

            transactionStarted = false;

            console.log(
                "Demo admin already provisioned."
            );

            console.log(
                "Existing account unchanged."
            );

            return;

        }

        const [admins] = await connection.query(
            `SELECT id
             FROM users
             WHERE role = 'admin'
             FOR UPDATE`
        );

        assert.equal(
            admins.length,
            0,
            "Unexpected existing admin account"
        );

        const [baseline] = await connection.query(
            `SELECT id, name, email, role, status,
                    password_hash, created_at, updated_at
             FROM users
             ORDER BY id
             FOR UPDATE`
        );

        assert.equal(
            baseline.length,
            5,
            "Unexpected user inventory"
        );

        assert.ok(
            baseline.every(
                user => user.role === "user"
            ),
            "Unexpected account role"
        );

        // Generate a random temporary credential.
        // Do not print or persist the plain password.

        const password = crypto
            .randomBytes(32)
            .toString("base64url");

        const passwordHash = await bcrypt.hash(
            password,
            12
        );

        assert.ok(
            await bcrypt.compare(
                password,
                passwordHash
            )
        );

        // Create a disabled fictional admin account.

        const [result] = await connection.execute(
            `INSERT INTO users
             (name, email, password_hash, role, status)
             VALUES (?, ?, ?, 'admin', 'suspended')`,
            [
                ADMIN_NAME,
                ADMIN_EMAIL,
                passwordHash
            ]
        );

        const adminId = result.insertId;

        assert.ok(
            Number.isSafeInteger(adminId) &&
            adminId > 0
        );

        // Create default profile.

        await connection.execute(
            `INSERT INTO profiles
             (user_id, interests)
             VALUES (?, JSON_ARRAY())`,
            [adminId]
        );

        // Create default settings.

        await connection.execute(
            `INSERT INTO user_settings
             (user_id)
             VALUES (?)`,
            [adminId]
        );

        // Verify the new account.

        const [created] = await connection.execute(
            `SELECT id, name, email, role, status
             FROM users
             WHERE id = ?`,
            [adminId]
        );

        assert.equal(created.length, 1);
        assert.equal(created[0].email, ADMIN_EMAIL);
        assert.equal(created[0].role, "admin");
        assert.equal(created[0].status, "suspended");

        // Verify all previous users are unchanged.

        const [after] = await connection.execute(
            `SELECT id, name, email, role, status,
                    password_hash, created_at, updated_at
             FROM users
             WHERE id <> ?
             ORDER BY id`,
            [adminId]
        );

        assert.deepEqual(after, baseline);

        await connection.commit();

        transactionStarted = false;

        console.log("==============================");
        console.log("DEMO ADMIN PROVISIONED");
        console.log("Admin ID:", adminId);
        console.log("Email:", ADMIN_EMAIL);
        console.log("Role: admin");
        console.log("Status: suspended");
        console.log("Profile created");
        console.log("Default settings created");
        console.log("Existing five users unchanged");
        console.log("No plaintext password stored");
        console.log("==============================");

    } catch (error) {

        if (transactionStarted) {

            await connection.rollback();

        }

        throw error;

    } finally {

        connection.release();

    }

}

main()
    .catch(error => {

        console.error(
            "PROVISIONING FAILED:",
            error.code || error.name
        );

        process.exitCode = 1;

    })
    .finally(async () => {

        await pool.end();

        console.log("DATABASE POOL CLOSED");

    });