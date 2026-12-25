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

async function originalSnapshot() {

    return runAdminUserRead(pool, async connection => {

        const [db] = await connection.query(
            "SELECT DATABASE() AS name"
        );

        assert.equal(db[0].name, "uprevix");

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

            const [records] = await connection.query(
                "SELECT * FROM " + table
            );

            const [schema] = await connection.query(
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
    });
}

function verifyFiles(baseline) {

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
}

async function verifyTestDatabase() {

    const [rows] = await testPool.query(
        "SELECT DATABASE() AS name"
    );

    assert.equal(rows[0].name, TEST_DB);

    const [tables] = await testPool.query(
        "SELECT TABLE_NAME FROM information_schema.TABLES " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND TABLE_TYPE = 'BASE TABLE'"
    );

    assert.deepEqual(
        tables.map(row => row.TABLE_NAME).sort(),
        ["moderation_actions", "users"]
    );

    const [keys] = await testPool.query(
        "SELECT REFERENCED_TABLE_SCHEMA, " +
        "REFERENCED_TABLE_NAME " +
        "FROM information_schema.KEY_COLUMN_USAGE " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND REFERENCED_TABLE_NAME IS NOT NULL"
    );

    assert.equal(keys.length, 2);

    assert.ok(keys.every(row =>
        row.REFERENCED_TABLE_SCHEMA === TEST_DB &&
        row.REFERENCED_TABLE_NAME === "users"
    ));

    pass("Isolated database and foreign keys verified");
}

async function createFixtures() {

    const connection = await testPool.getConnection();

    try {

        await connection.beginTransaction();

        const [db] = await connection.query(
            "SELECT DATABASE() AS name"
        );

        assert.equal(db[0].name, TEST_DB);

        const [users] = await connection.query(
            "SELECT COUNT(*) AS total FROM users"
        );

        const [records] = await connection.query(
            "SELECT COUNT(*) AS total FROM moderation_actions"
        );

        assert.equal(Number(users[0].total), 0);
        assert.equal(Number(records[0].total), 0);

        const email = DEMO_USER_EMAILS[0];

        assert.equal(typeof email, "string");

        const disabledPassword =
            "ISOLATED_TEST_LOGIN_DISABLED";

        const [admin] = await connection.execute(
            "INSERT INTO users " +
            "(name, email, password_hash, role, status, session_version) " +
            "VALUES (?, ?, ?, ?, ?, ?)",
            [
                "Isolated Test Admin",
                "admin-demo@example.com",
                disabledPassword,
                "admin",
                "active",
                1
            ]
        );

        const [target] = await connection.execute(
            "INSERT INTO users " +
            "(name, email, password_hash, role, status, session_version) " +
            "VALUES (?, ?, ?, ?, ?, ?)",
            [
                "Isolated Test User",
                email,
                disabledPassword,
                "user",
                "active",
                1
            ]
        );

        await connection.commit();

        return {
            adminId: admin.insertId,
            targetId: target.insertId
        };

    } catch (error) {

        await connection.rollback();

        throw error;

    } finally {

        connection.release();
    }
}

async function readState(targetId) {

    const [users] = await testPool.execute(
        "SELECT id, status, session_version " +
        "FROM users WHERE id = ?",
        [targetId]
    );

    assert.equal(users.length, 1);

    const [records] = await testPool.query(
        "SELECT admin_id, target_user_id, action, " +
        "previous_status, new_status, reason " +
        "FROM moderation_actions ORDER BY id"
    );

    return {
        user: users[0],
        records
    };
}

async function verifyState(
    targetId,
    status,
    version,
    recordCount
) {

    const state = await readState(targetId);

    assert.equal(state.user.status, status);

    assert.equal(
        state.user.session_version,
        version
    );

    assert.equal(
        state.records.length,
        recordCount
    );

    return state;
}

async function main() {

    assert.ok(isLocalAdminEnvironment());

    assert.equal(process.env.DB_NAME, "uprevix");

    assert.equal(process.env.DB_USER, "uprevix_app");

    assert.ok(
        ["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        )
    );

    const baseline = JSON.parse(
        fs.readFileSync(
            "../database/session-invalidation-baseline.json",
            "utf8"
        )
    );

    assert.equal(baseline.database, "uprevix");

    verifyFiles(baseline);

    assert.deepEqual(
        await originalSnapshot(),
        baseline.tables
    );

    pass("Original baseline matches");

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

    await verifyTestDatabase();

    // Every service transaction must use
    // a connection belonging to the test schema.

    const isolatedPool = {

        async getConnection() {

            const connection =
                await testPool.getConnection();

            try {

                const [rows] = await connection.query(
                    "SELECT DATABASE() AS name"
                );

                assert.equal(rows[0].name, TEST_DB);

                return connection;

            } catch (error) {

                connection.destroy();

                throw error;
            }
        }
    };

    const { adminId, targetId } =
        await createFixtures();

    pass("Fictional isolated accounts committed");

    const req = {

        user: {
            id: adminId,
            email: "admin-demo@example.com",
            role: "admin",
            status: "active",
            session_version: 1
        },

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {
            origin: "http://localhost:5000",
            "sec-fetch-site": "same-origin"
        }
    };

    const suspendInput = {

        userId: targetId,

        action: "suspend",

        reason: "test_moderation",

        confirm: true
    };

    const restoreInput = {

        userId: targetId,

        action: "restore",

        reason: "review_completed",

        confirm: true
    };

    await verifyState(targetId, "active", 1, 0);

    pass("01 - Initial account state");

    const first = await suspendUser(
        isolatedPool,
        req,
        suspendInput
    );

    assert.equal(first.changed, true);

    let state = await verifyState(
        targetId,
        "suspended",
        2,
        1
    );

    assert.equal(state.records[0].action, "suspend");

    assert.equal(
        state.records[0].admin_id,
        adminId
    );

    assert.equal(
        state.records[0].target_user_id,
        targetId
    );

    assert.equal(
        state.records[0].previous_status,
        "active"
    );

    assert.equal(
        state.records[0].new_status,
        "suspended"
    );

    assert.equal(
        state.records[0].reason,
        "test_moderation"
    );

    pass("02 - Suspension committed atomically");

    const repeated = await suspendUser(
        isolatedPool,
        req,
        suspendInput
    );

    assert.equal(repeated.changed, false);

    await verifyState(targetId, "suspended", 2, 1);

    pass("03 - Repeated suspension is idempotent");

    const restored = await restoreUser(
        isolatedPool,
        req,
        restoreInput
    );

    assert.equal(restored.changed, true);

    state = await verifyState(
        targetId,
        "active",
        2,
        2
    );

    assert.equal(state.records[1].action, "restore");

    assert.equal(
        state.records[1].previous_status,
        "suspended"
    );

    assert.equal(
        state.records[1].new_status,
        "active"
    );

    assert.equal(
        state.records[1].reason,
        "review_completed"
    );

    pass("04 - Restoration committed without version reset");

    const repeatRestore = await restoreUser(
        isolatedPool,
        req,
        restoreInput
    );

    assert.equal(repeatRestore.changed, false);

    await verifyState(targetId, "active", 2, 2);

    pass("05 - Repeated restoration is idempotent");

    const second = await suspendUser(
        isolatedPool,
        req,
        suspendInput
    );

    assert.equal(second.changed, true);

    state = await verifyState(
        targetId,
        "suspended",
        3,
        3
    );

    assert.deepEqual(
        state.records.map(row => row.action),
        ["suspend", "restore", "suspend"]
    );

    pass("06 - Second suspension increments version");

    for (const result of [
        first,
        repeated,
        restored,
        repeatRestore,
        second
    ]) {

        assert.equal(
            Object.hasOwn(result, "session_version"),
            false
        );

        assert.equal(
            Object.hasOwn(result, "sessionVersion"),
            false
        );
    }

    pass("07 - Session version response privacy");

    const [admins] = await testPool.execute(
        "SELECT status, session_version " +
        "FROM users WHERE id = ?",
        [adminId]
    );

    assert.equal(admins[0].status, "active");
    assert.equal(admins[0].session_version, 1);

    pass("08 - Isolated administrator unchanged");

    console.log("==============================");
    console.log("8 ACTUAL COMMIT CHECKS PASSED");
    console.log("ISOLATED USERS: 2");
    console.log("ISOLATED MODERATION RECORDS: 3");
    console.log("TARGET SESSION VERSION: 3");
    console.log("==============================");
}

async function run() {

    try {

        await main();

    } finally {

        try {

            const baseline = JSON.parse(
                fs.readFileSync(
                    "../database/session-invalidation-baseline.json",
                    "utf8"
                )
            );

            verifyFiles(baseline);

            assert.deepEqual(
                await originalSnapshot(),
                baseline.tables
            );

            pass("All 21 original file fingerprints unchanged");

            pass("All 15 original table fingerprints unchanged");

            pass("Original accounts and moderation records preserved");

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

    console.log("PHASE E.2 ACTUAL COMMIT TESTS PASSED");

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