"use strict";

require("dotenv").config();

const fs = require("node:fs");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

function hash(value) {

    return crypto.createHash("sha256")
        .update(value)
        .digest("hex");
}

function pass(message) {

    console.log("PASS: " + message);
}

async function main() {

    assert.ok(isLocalAdminEnvironment());

    assert.equal(process.env.DB_NAME, "uprevix");

    const baseline = JSON.parse(
        fs.readFileSync(
            "../database/session-invalidation-baseline.json",
            "utf8"
        )
    );

    assert.equal(baseline.database, "uprevix");

    assert.equal(
        Object.keys(baseline.files).length,
        21
    );

    for (const [file, expected] of
        Object.entries(baseline.files)) {

        assert.equal(
            hash(fs.readFileSync(file)),
            expected,
            "File changed: " + file
        );
    }

    pass("01 - All 21 source fingerprints unchanged");

    await runAdminUserRead(
        pool,
        async connection => {

            const [database] = await connection.query(
                "SELECT DATABASE() AS name"
            );

            assert.equal(
                database[0].name,
                "uprevix"
            );

            pass("02 - Original database identity verified");

            const [tables] = await connection.query(
                "SELECT TABLE_NAME FROM information_schema.TABLES " +
                "WHERE TABLE_SCHEMA = DATABASE() " +
                "AND TABLE_TYPE = 'BASE TABLE'"
            );

            assert.equal(tables.length, 15);

            const snapshot = {};

            for (const row of tables) {

                const table = row.TABLE_NAME;

                assert.match(table, /^[a-z_]+$/);

                const [records] =
                    await connection.query(
                        "SELECT * FROM " + table
                    );

                const [schema] =
                    await connection.query(
                        "SHOW CREATE TABLE " + table
                    );

                snapshot[table] = {

                    count: records.length,

                    content: hash(
                        JSON.stringify(
                            records.map(
                                row => JSON.stringify(row)
                            ).sort()
                        )
                    ),

                    schema: hash(
                        schema[0]["Create Table"]
                    )
                };
            }

            assert.deepEqual(
                snapshot,
                baseline.tables
            );

            pass("03 - All 15 table fingerprints unchanged");

            const [users] = await connection.query(
                "SELECT id, email, role, status, " +
                "session_version FROM users ORDER BY id"
            );

            assert.equal(users.length, 6);

            pass("04 - Six original accounts preserved");

            const admins = users.filter(
                row => row.role === "admin"
            );

            assert.equal(admins.length, 1);

            assert.equal(
                admins[0].email,
                "admin-demo@example.com"
            );

            assert.equal(
                admins[0].status,
                "suspended"
            );

            pass("05 - Original administrator remains suspended");

            const regularUsers = users.filter(
                row => row.role === "user"
            );

            assert.equal(regularUsers.length, 5);

            assert.ok(
                regularUsers.every(
                    row => row.status === "active"
                )
            );

            pass("06 - Five original users remain active");

            assert.ok(
                users.every(
                    row => row.session_version === 1
                )
            );

            pass("07 - Original session versions unchanged");

            const [moderation] = await connection.query(
                "SELECT COUNT(*) AS total " +
                "FROM moderation_actions"
            );

            assert.equal(
                Number(moderation[0].total),
                0
            );

            pass("08 - Zero original moderation records");

            const [columns] = await connection.query(
                "SELECT COLUMN_TYPE, IS_NULLABLE, COLUMN_DEFAULT " +
                "FROM information_schema.COLUMNS " +
                "WHERE TABLE_SCHEMA = DATABASE() " +
                "AND TABLE_NAME = 'users' " +
                "AND COLUMN_NAME = 'session_version'"
            );

            assert.equal(columns.length, 1);

            assert.equal(
                columns[0].COLUMN_TYPE,
                "int unsigned"
            );

            assert.equal(
                columns[0].IS_NULLABLE,
                "NO"
            );

            assert.equal(
                Number(columns[0].COLUMN_DEFAULT),
                1
            );

            pass("09 - Session version schema verified");

            const [testSchema] = await connection.query(
                "SELECT SCHEMA_NAME " +
                "FROM information_schema.SCHEMATA " +
                "WHERE SCHEMA_NAME = ?",
                ["uprevix_session_test"]
            );

            if (process.argv.includes("--after-cleanup")) {

                assert.equal(testSchema.length, 0);

                pass("10 - Test schema not visible to app account");

            } else {

                assert.equal(testSchema.length, 1);

                pass("10 - Isolated schema available before cleanup");
            }
        }
    );

    console.log("==============================");
    console.log("10 FINAL INTEGRITY CHECKS PASSED");
    console.log("ORIGINAL FILES VERIFIED: 21");
    console.log("ORIGINAL TABLES VERIFIED: 15");
    console.log("ORIGINAL USERS: 6");
    console.log("ORIGINAL MODERATION RECORDS: 0");
    console.log("==============================");
}

async function run() {

    try {

        await main();

    } finally {

        await pool.end();
    }

    console.log("DATABASE POOL CLOSED");
}

run().catch(error => {

    console.error(
        "FAILED:",
        error.code || error.name,
        error.message
    );

    process.exitCode = 1;
});