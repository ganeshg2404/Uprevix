"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const LOCK_ACCOUNT =
    "SELECT id, role, status FROM users " +
    "WHERE id = ? FOR UPDATE";

const INSERT_RECORD =
    "INSERT INTO moderation_actions " +
    "(admin_id, target_user_id, action, " +
    "previous_status, new_status, reason) " +
    "VALUES (?, ?, ?, ?, ?, ?)";

async function countRecords(connection) {

    const [rows] = await connection.query(
        "SELECT COUNT(*) AS total FROM moderation_actions"
    );

    return Number(rows[0].total);
}

async function fingerprint() {

    const [rows] = await pool.query(
        "SELECT * FROM users ORDER BY id"
    );

    return crypto
        .createHash("sha256")
        .update(JSON.stringify(rows))
        .digest("hex");
}

async function begin(connection) {

    await connection.query(
        "SET SESSION innodb_lock_wait_timeout = 3"
    );

    await connection.query(
        "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
    );

    await connection.beginTransaction();
}

async function cleanup(connection) {

    if (!connection) {
        return;
    }

    try {

        await connection.rollback();

    } finally {

        connection.destroy();
    }
}

test(
    "Actual MySQL moderation concurrency",
    { timeout: 60000 },
    async t => {

        try {

            assert.ok(
                isLocalAdminEnvironment()
            );

            const [database] = await pool.query(
                "SELECT DATABASE() AS name"
            );

            assert.equal(
                database[0].name,
                "uprevix"
            );

            const [accounts] = await pool.query(
                "SELECT id, email, role, status " +
                "FROM users ORDER BY id"
            );

            const admins = accounts.filter(
                row => row.role === "admin"
            );

            const users = accounts.filter(
                row => row.role === "user"
            );

            assert.equal(accounts.length, 6);
            assert.equal(admins.length, 1);
            assert.equal(users.length, 5);

            assert.equal(
                admins[0].email,
                "admin-demo@example.com"
            );

            assert.equal(
                admins[0].status,
                "suspended"
            );

            assert.ok(
                users.every(row =>
                    DEMO_USER_EMAILS.includes(row.email) &&
                    row.status === "active"
                )
            );

            const adminId = admins[0].id;
            const targetId = users[0].id;

            const before = await fingerprint();

            assert.equal(
                await countRecords(pool),
                0
            );

            // TEST 1
            // Concurrent account lock rejection.

            await t.test(
                "Concurrent account lock waits and times out",
                async () => {

                    let a;
                    let b;

                    try {

                        a = await pool.getConnection();
                        b = await pool.getConnection();

                        await begin(a);
                        await begin(b);

                        const [rows] = await a.execute(
                            LOCK_ACCOUNT,
                            [targetId]
                        );

                        assert.equal(rows.length, 1);
                        assert.equal(
                            rows[0].status,
                            "active"
                        );

                        await assert.rejects(

                            b.execute(
                                LOCK_ACCOUNT,
                                [targetId]
                            ),

                            error =>
                                error.code ===
                                "ER_LOCK_WAIT_TIMEOUT"
                        );

                        console.log(
                            "CONCURRENT LOCK CONTENTION VERIFIED"
                        );

                    } finally {

                        try {
                            await cleanup(b);
                        } finally {
                            await cleanup(a);
                        }
                    }
                }
            );

            // TEST 2
            // Status and record remain isolated.

            await t.test(
                "Uncommitted moderation remains isolated",
                async () => {

                    let a;
                    let b;

                    try {

                        a = await pool.getConnection();
                        b = await pool.getConnection();

                        await begin(a);
                        await begin(b);

                        await a.execute(
                            LOCK_ACCOUNT,
                            [targetId]
                        );

                        const [update] = await a.execute(

                            "UPDATE users SET status = ? " +
                            "WHERE id = ? AND role = 'user' " +
                            "AND status = ?",

                            [
                                "suspended",
                                targetId,
                                "active"
                            ]
                        );

                        assert.equal(
                            update.affectedRows,
                            1
                        );

                        const [record] = await a.execute(

                            INSERT_RECORD,

                            [
                                adminId,
                                targetId,
                                "suspend",
                                "active",
                                "suspended",
                                "test_moderation"
                            ]
                        );

                        assert.equal(
                            record.affectedRows,
                            1
                        );

                        assert.equal(
                            await countRecords(a),
                            1
                        );

                        assert.equal(
                            await countRecords(b),
                            0
                        );

                        const [outside] = await b.execute(

                            "SELECT status FROM users " +
                            "WHERE id = ?",

                            [targetId]
                        );

                        assert.equal(
                            outside[0].status,
                            "active"
                        );

                        await assert.rejects(

                            b.execute(
                                LOCK_ACCOUNT,
                                [targetId]
                            ),

                            error =>
                                error.code ===
                                "ER_LOCK_WAIT_TIMEOUT"
                        );

                    } finally {

                        try {
                            await cleanup(b);
                        } finally {
                            await cleanup(a);
                        }
                    }
                }
            );

            // TEST 3
            // Lock released after rollback.

            await t.test(
                "Account lock released after rollback",
                async () => {

                    let a;
                    let b;

                    try {

                        a = await pool.getConnection();
                        b = await pool.getConnection();

                        await begin(a);
                        await begin(b);

                        await a.execute(
                            LOCK_ACCOUNT,
                            [targetId]
                        );

                        await a.rollback();

                        const [rows] = await b.execute(
                            LOCK_ACCOUNT,
                            [targetId]
                        );

                        assert.equal(rows.length, 1);

                        assert.equal(
                            rows[0].status,
                            "active"
                        );

                    } finally {

                        try {
                            await cleanup(b);
                        } finally {
                            await cleanup(a);
                        }
                    }
                }
            );

            // TEST 4
            // Second transaction reads restored state.

            await t.test(
                "Status rechecked after transaction rollback",
                async () => {

                    let a;
                    let b;

                    try {

                        a = await pool.getConnection();
                        b = await pool.getConnection();

                        await begin(a);

                        await a.execute(
                            LOCK_ACCOUNT,
                            [targetId]
                        );

                        const [update] = await a.execute(

                            "UPDATE users SET status = ? " +
                            "WHERE id = ? AND role = 'user' " +
                            "AND status = ?",

                            [
                                "suspended",
                                targetId,
                                "active"
                            ]
                        );

                        assert.equal(
                            update.affectedRows,
                            1
                        );

                        await a.rollback();

                        await begin(b);

                        const [rows] = await b.execute(
                            LOCK_ACCOUNT,
                            [targetId]
                        );

                        assert.equal(
                            rows[0].status,
                            "active"
                        );

                        assert.equal(
                            await countRecords(b),
                            0
                        );

                    } finally {

                        try {
                            await cleanup(b);
                        } finally {
                            await cleanup(a);
                        }
                    }
                }
            );

            // TEST 5
            // Original account data preserved.

            await t.test(
                "All account fingerprints unchanged",
                async () => {

                    assert.equal(
                        await fingerprint(),
                        before
                    );
                }
            );

            // TEST 6
            // No committed records.

            await t.test(
                "Zero committed moderation records",
                async () => {

                    assert.equal(
                        await countRecords(pool),
                        0
                    );
                }
            );

            // TEST 7
            // Admin remains suspended.

            await t.test(
                "Actual admin remains suspended",
                async () => {

                    const [rows] = await pool.execute(

                        "SELECT role, status FROM users " +
                        "WHERE id = ?",

                        [adminId]
                    );

                    assert.equal(rows.length, 1);

                    assert.equal(
                        rows[0].role,
                        "admin"
                    );

                    assert.equal(
                        rows[0].status,
                        "suspended"
                    );
                }
            );

        } finally {

            await pool.end();

            console.log("DATABASE POOL CLOSED");
        }
    }
);