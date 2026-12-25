"use strict";

require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const mysql = require("mysql2/promise");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

const {
    suspendUser,
    restoreUser
} = require("../services/adminUserStatusService");

const TEST_DB = "uprevix_session_test";

let testPool;

function hash(value) {

    return crypto.createHash("sha256")
        .update(value)
        .digest("hex");
}

function pass(message) {

    console.log("PASS: " + message);
}

async function verifyOriginal() {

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

    const snapshot = await runAdminUserRead(
        pool,
        async connection => {

            const [database] = await connection.query(
                "SELECT DATABASE() AS name"
            );

            assert.equal(
                database[0].name,
                "uprevix"
            );

            const [tables] = await connection.query(
                "SELECT TABLE_NAME FROM information_schema.TABLES " +
                "WHERE TABLE_SCHEMA = DATABASE() " +
                "AND TABLE_TYPE = 'BASE TABLE'"
            );

            assert.equal(tables.length, 15);

            const result = {};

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

                result[table] = {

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

            return result;
        }
    );

    assert.deepEqual(
        snapshot,
        baseline.tables
    );

    pass("21 original file fingerprints unchanged");

    pass("15 original table fingerprints unchanged");
}

async function verifyState(
    targetId,
    status,
    version,
    count
) {

    const [users] = await testPool.execute(
        "SELECT status, session_version " +
        "FROM users WHERE id = ?",
        [targetId]
    );

    assert.equal(users.length, 1);

    assert.equal(users[0].status, status);

    assert.equal(
        users[0].session_version,
        version
    );

    const [records] = await testPool.query(
        "SELECT action, admin_id, target_user_id, " +
        "previous_status, new_status " +
        "FROM moderation_actions ORDER BY id"
    );

    assert.equal(records.length, count);

    return records;
}

async function concurrentOperations(operation) {

    const results = await Promise.allSettled(
        Array.from(
            { length: 4 },
            () => operation()
        )
    );

    for (const result of results) {

        if (result.status === "rejected") {

            throw result.reason;
        }
    }

    const values = results.map(
        result => result.value
    );

    assert.equal(
        values.filter(
            result => result.changed === true
        ).length,
        1
    );

    assert.equal(
        values.filter(
            result => result.changed === false
        ).length,
        3
    );

    return values;
}

async function main() {

    assert.ok(isLocalAdminEnvironment());

    assert.equal(process.env.DB_NAME, "uprevix");

    assert.equal(
        process.env.DB_USER,
        "uprevix_app"
    );

    assert.ok(
        ["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        )
    );

    await verifyOriginal();

    testPool = mysql.createPool({

        host: process.env.DB_HOST,

        port: Number(process.env.DB_PORT || 3306),

        user: process.env.DB_USER,

        password: process.env.DB_PASSWORD,

        database: TEST_DB,

        connectionLimit: 4,

        waitForConnections: true,

        connectTimeout: 10000,

        timezone: "Z",

        charset: "utf8mb4",

        serverPublicKey: fs.readFileSync(
            path.join(
                __dirname,
                "../config/mysql-public-key.pem"
            )
        )
    });

    const [database] = await testPool.query(
        "SELECT DATABASE() AS name"
    );

    assert.equal(database[0].name, TEST_DB);

    const [accounts] = await testPool.query(
        "SELECT id, email, role, status, " +
        "session_version FROM users ORDER BY id"
    );

    assert.equal(accounts.length, 2);

    const admin = accounts.find(
        row => row.role === "admin"
    );

    const target = accounts.find(
        row => row.role === "user"
    );

    assert.ok(admin);
    assert.ok(target);

    assert.equal(
        admin.email,
        "admin-demo@example.com"
    );

    assert.equal(admin.status, "active");

    assert.equal(admin.session_version, 1);

    assert.ok(
        DEMO_USER_EMAILS.includes(target.email)
    );

    await verifyState(
        target.id,
        "suspended",
        3,
        3
    );

    pass("01 - Phase E.2 starting state verified");

    const isolatedPool = {

        async getConnection() {

            const connection =
                await testPool.getConnection();

            try {

                const [rows] = await connection.query(
                    "SELECT DATABASE() AS name"
                );

                assert.equal(
                    rows[0].name,
                    TEST_DB
                );

                await connection.query(
                    "SET SESSION innodb_lock_wait_timeout = 10"
                );

                return connection;

            } catch (error) {

                connection.destroy();

                throw error;
            }
        }
    };

    const req = {

        user: {
            ...admin
        },

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {
            origin: "http://localhost:5000",
            "sec-fetch-site": "same-origin"
        }
    };

    const restore = {

        userId: target.id,

        action: "restore",

        reason: "review_completed",

        confirm: true
    };

    const suspend = {

        userId: target.id,

        action: "suspend",

        reason: "test_moderation",

        confirm: true
    };

    await concurrentOperations(
        () => restoreUser(
            isolatedPool,
            req,
            restore
        )
    );

    pass("02 - Four concurrent restoration requests");

    await verifyState(
        target.id,
        "active",
        3,
        4
    );

    pass("03 - Exactly one restoration committed");

    await concurrentOperations(
        () => suspendUser(
            isolatedPool,
            req,
            suspend
        )
    );

    pass("04 - Four concurrent suspension requests");

    let records = await verifyState(
        target.id,
        "suspended",
        4,
        5
    );

    pass("05 - Exactly one session version increment");

    assert.deepEqual(
        records.map(row => row.action),
        [
            "suspend",
            "restore",
            "suspend",
            "restore",
            "suspend"
        ]
    );

    assert.ok(records.every(row =>
        row.admin_id === admin.id &&
        row.target_user_id === target.id
    ));

    pass("06 - No duplicate moderation records");

    await concurrentOperations(
        () => restoreUser(
            isolatedPool,
            req,
            restore
        )
    );

    records = await verifyState(
        target.id,
        "active",
        4,
        6
    );

    assert.equal(
        records[5].action,
        "restore"
    );

    pass("07 - Restoration preserves invalidated version");

    const [adminRows] = await testPool.execute(
        "SELECT status, session_version " +
        "FROM users WHERE id = ?",
        [admin.id]
    );

    assert.equal(adminRows[0].status, "active");

    assert.equal(
        adminRows[0].session_version,
        1
    );

    pass("08 - Isolated administrator unchanged");

    const connection =
        await isolatedPool.getConnection();

    try {

        await connection.beginTransaction();

        const [rows] = await connection.execute(
            "SELECT id FROM users " +
            "WHERE id = ? FOR UPDATE",
            [target.id]
        );

        assert.equal(rows.length, 1);

        await connection.rollback();

        pass("09 - Target row lock released");

    } catch (error) {

        try {
            await connection.rollback();
        } catch {
            connection.destroy();
            throw error;
        }

        throw error;

    } finally {

        connection.release();
    }

    console.log("==============================");
    console.log("12 CONCURRENT REQUESTS COMPLETED");
    console.log("9 CONCURRENCY CHECKS PASSED");
    console.log("ISOLATED USERS: 2");
    console.log("ISOLATED MODERATION RECORDS: 6");
    console.log("TARGET STATUS: ACTIVE");
    console.log("TARGET SESSION VERSION: 4");
    console.log("==============================");
}

async function run() {

    try {

        await main();

    } finally {

        try {

            await verifyOriginal();

        } finally {

            try {

                if (testPool) {
                    await testPool.end();
                }

            } finally {

                await pool.end();
            }
        }
    }

    console.log("PHASE E.3.1 PASSED");
    console.log("DATABASE POOLS CLOSED");
}

run().catch(error => {

    console.error(
        "FAILED:",
        error.code || error.name,
        error.message
    );

    process.exitCode = 1;
});
