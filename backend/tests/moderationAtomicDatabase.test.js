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

const TABLES = [
    "users",
    "profiles",
    "skills",
    "user_skills",
    "saved_skills",
    "exchange_requests",
    "sessions",
    "conversations",
    "messages",
    "notifications",
    "user_settings",
    "blocked_users",
    "hidden_users",
    "reports",
    "moderation_actions"
];

const INSERT_ACTION =
    "INSERT INTO moderation_actions " +
    "(admin_id, target_user_id, action, " +
    "previous_status, new_status, reason) " +
    "VALUES (?, ?, ?, ?, ?, ?)";

function hash(value) {

    return crypto
        .createHash("sha256")
        .update(value)
        .digest("hex");
}

// ========================================
// DATABASE SNAPSHOT
// ========================================

async function snapshotDatabase() {

    const connection = await pool.getConnection();

    let destroyed = false;

    try {

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        const snapshot = {};

        for (const table of TABLES) {

            const [rows] = await connection.query(
                "SELECT * FROM " + table
            );

            const [schema] = await connection.query(
                "SHOW CREATE TABLE " + table
            );

            const definition =
                schema[0]["Create Table"].replace(
                    /\sAUTO_INCREMENT=\d+/g,
                    ""
                );

            snapshot[table] = {

                count: rows.length,

                content: hash(
                    JSON.stringify(
                        rows.map(row =>
                            JSON.stringify(row)
                        ).sort()
                    )
                ),

                schema: hash(definition)
            };
        }

        await connection.commit();

        return snapshot;

    } catch (error) {

        try {

            await connection.rollback();

        } catch {

            destroyed = true;

            connection.destroy();
        }

        throw error;

    } finally {

        if (!destroyed) {
            connection.release();
        }
    }
}

// ========================================
// ROLLBACK-ONLY TEST TRANSACTION
// ========================================

async function withRollback(callback) {

    assert.ok(
        isLocalAdminEnvironment(),
        "Local development required"
    );

    const connection = await pool.getConnection();

    try {

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
        );

        await connection.beginTransaction();

        return await callback(connection);

    } finally {

        try {

            await connection.rollback();

        } finally {

            connection.destroy();
        }
    }
}

// ========================================
// ACCOUNT HELPERS
// ========================================

async function getAccount(connection, id) {

    const [rows] = await connection.execute(
        "SELECT id, email, role, status " +
        "FROM users WHERE id = ?",
        [id]
    );

    assert.equal(rows.length, 1);

    return rows[0];
}

async function countRecords(connection) {

    const [rows] = await connection.query(
        "SELECT COUNT(*) AS total " +
        "FROM moderation_actions"
    );

    return Number(rows[0].total);
}

async function changeStatus(
    connection,
    userId,
    previousStatus,
    newStatus
) {

    const [result] = await connection.execute(

        "UPDATE users SET status = ? " +
        "WHERE id = ? AND role = 'user' " +
        "AND status = ?",

        [
            newStatus,
            userId,
            previousStatus
        ]
    );

    assert.equal(result.affectedRows, 1);
}

// ========================================
// ACTUAL DATABASE TESTS
// ========================================

test(
    "Actual MySQL moderation atomic verification",
    { timeout: 120000 },
    async t => {

        try {

            assert.ok(isLocalAdminEnvironment());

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
            const userId = users[0].id;

            const before = await snapshotDatabase();

            assert.equal(
                before.moderation_actions.count,
                0
            );

            console.log(
                "BASELINE: ALL 15 TABLES CAPTURED"
            );

            // ====================================
            // 1. TABLE ENGINE
            // ====================================

            await t.test(
                "Transactional storage engines",
                async () => {

                    const [rows] = await pool.query(

                        "SELECT TABLE_NAME, ENGINE " +
                        "FROM information_schema.TABLES " +
                        "WHERE TABLE_SCHEMA = DATABASE() " +
                        "AND TABLE_NAME IN " +
                        "('users', 'moderation_actions')"
                    );

                    assert.equal(rows.length, 2);

                    assert.ok(
                        rows.every(row =>
                            row.ENGINE === "InnoDB"
                        )
                    );
                }
            );

            // ====================================
            // 2. VALID SUSPENSION RECORD
            // ====================================

            await t.test(
                "Valid suspension record insertion",
                async () => {

                    await withRollback(
                        async connection => {

                            const [result] =
                                await connection.execute(
                                    INSERT_ACTION,
                                    [
                                        adminId,
                                        userId,
                                        "suspend",
                                        "active",
                                        "suspended",
                                        "test_moderation"
                                    ]
                                );

                            assert.equal(
                                result.affectedRows,
                                1
                            );

                            assert.equal(
                                await countRecords(connection),
                                1
                            );
                        }
                    );

                    assert.equal(
                        await countRecords(pool),
                        0
                    );
                }
            );

            // ====================================
            // 3. VALID RESTORATION RECORD
            // ====================================

            await t.test(
                "Valid restoration record insertion",
                async () => {

                    await withRollback(
                        async connection => {

                            const [result] =
                                await connection.execute(
                                    INSERT_ACTION,
                                    [
                                        adminId,
                                        userId,
                                        "restore",
                                        "suspended",
                                        "active",
                                        "review_completed"
                                    ]
                                );

                            assert.equal(
                                result.affectedRows,
                                1
                            );

                            assert.equal(
                                await countRecords(connection),
                                1
                            );
                        }
                    );

                    assert.equal(
                        await countRecords(pool),
                        0
                    );
                }
            );

            // ====================================
            // 4-7. INVALID STATUS TRANSITIONS
            // ====================================

            const invalidTransitions = [

                ["suspend", "active", "active"],

                ["suspend", "suspended", "active"],

                ["restore", "suspended", "suspended"],

                ["restore", "active", "suspended"]
            ];

            for (const transition of invalidTransitions) {

                await t.test(

                    "Reject transition " +
                    transition.join(" / "),

                    async () => {

                        await withRollback(
                            async connection => {

                                await assert.rejects(

                                    connection.execute(
                                        INSERT_ACTION,
                                        [
                                            adminId,
                                            userId,
                                            ...transition,
                                            "test_moderation"
                                        ]
                                    ),

                                    error =>
                                        error.errno === 3819
                                );

                                assert.equal(
                                    await countRecords(
                                        connection
                                    ),
                                    0
                                );
                            }
                        );
                    }
                );
            }

            // ====================================
            // 8. SAME ACCOUNT REJECTION
            // ====================================

            await t.test(
                "Reject same admin and target ID",
                async () => {

                    await withRollback(
                        async connection => {

                            await assert.rejects(

                                connection.execute(
                                    INSERT_ACTION,
                                    [
                                        adminId,
                                        adminId,
                                        "suspend",
                                        "active",
                                        "suspended",
                                        "test_moderation"
                                    ]
                                ),

                                error =>
                                    error.errno === 3819
                            );

                            assert.equal(
                                await countRecords(connection),
                                0
                            );
                        }
                    );
                }
            );

            // ====================================
            // 9-10. FOREIGN KEY ENFORCEMENT
            // ====================================

            const missingId = 4294967295;

            assert.ok(
                !accounts.some(row =>
                    row.id === missingId
                )
            );

            for (const ids of [

                [missingId, userId],

                [adminId, missingId]

            ]) {

                await t.test(

                    "Reject nonexistent foreign key " +
                    ids.join(" / "),

                    async () => {

                        await withRollback(
                            async connection => {

                                await assert.rejects(

                                    connection.execute(
                                        INSERT_ACTION,
                                        [
                                            ...ids,
                                            "suspend",
                                            "active",
                                            "suspended",
                                            "test_moderation"
                                        ]
                                    ),

                                    error =>
                                        error.errno === 1452
                                );

                                assert.equal(
                                    await countRecords(
                                        connection
                                    ),
                                    0
                                );
                            }
                        );
                    }
                );
            }

            // ====================================
            // 11. ATOMIC SUSPENSION ROLLBACK
            // ====================================

            await t.test(
                "Suspension and record rollback together",
                async () => {

                    await withRollback(
                        async connection => {

                            await changeStatus(
                                connection,
                                userId,
                                "active",
                                "suspended"
                            );

                            await connection.execute(
                                INSERT_ACTION,
                                [
                                    adminId,
                                    userId,
                                    "suspend",
                                    "active",
                                    "suspended",
                                    "test_moderation"
                                ]
                            );

                            const inside =
                                await getAccount(
                                    connection,
                                    userId
                                );

                            assert.equal(
                                inside.status,
                                "suspended"
                            );

                            assert.equal(
                                await countRecords(connection),
                                1
                            );

                            const outside =
                                await getAccount(
                                    pool,
                                    userId
                                );

                            assert.equal(
                                outside.status,
                                "active"
                            );

                            assert.equal(
                                await countRecords(pool),
                                0
                            );
                        }
                    );

                    const after =
                        await getAccount(pool, userId);

                    assert.equal(
                        after.status,
                        "active"
                    );

                    assert.equal(
                        await countRecords(pool),
                        0
                    );
                }
            );

            // ====================================
            // 12. ATOMIC RESTORATION ROLLBACK
            // ====================================

            await t.test(
                "Restoration and record rollback together",
                async () => {

                    await withRollback(
                        async connection => {

                            await changeStatus(
                                connection,
                                userId,
                                "active",
                                "suspended"
                            );

                            await changeStatus(
                                connection,
                                userId,
                                "suspended",
                                "active"
                            );

                            await connection.execute(
                                INSERT_ACTION,
                                [
                                    adminId,
                                    userId,
                                    "restore",
                                    "suspended",
                                    "active",
                                    "review_completed"
                                ]
                            );

                            const inside =
                                await getAccount(
                                    connection,
                                    userId
                                );

                            assert.equal(
                                inside.status,
                                "active"
                            );

                            assert.equal(
                                await countRecords(connection),
                                1
                            );
                        }
                    );

                    assert.equal(
                        await countRecords(pool),
                        0
                    );

                    assert.equal(
                        (await getAccount(pool, userId)).status,
                        "active"
                    );
                }
            );

            // ====================================
            // 13. INSERTION FAILURE ROLLBACK
            // ====================================

            await t.test(
                "Failed moderation insert rolls back status",
                async () => {

                    await assert.rejects(

                        withRollback(
                            async connection => {

                                await changeStatus(
                                    connection,
                                    userId,
                                    "active",
                                    "suspended"
                                );

                                assert.equal(
                                    (
                                        await getAccount(
                                            connection,
                                            userId
                                        )
                                    ).status,
                                    "suspended"
                                );

                                // Intentionally invalid
                                // transition.

                                await connection.execute(
                                    INSERT_ACTION,
                                    [
                                        adminId,
                                        userId,
                                        "suspend",
                                        "active",
                                        "active",
                                        "test_moderation"
                                    ]
                                );
                            }
                        ),

                        error =>
                            error.errno === 3819
                    );

                    assert.equal(
                        (await getAccount(pool, userId)).status,
                        "active"
                    );

                    assert.equal(
                        await countRecords(pool),
                        0
                    );
                }
            );

            // ====================================
            // 14. FINAL ADMIN STATUS
            // ====================================

            await t.test(
                "Actual admin remains suspended",
                async () => {

                    const admin =
                        await getAccount(pool, adminId);

                    assert.equal(admin.role, "admin");

                    assert.equal(
                        admin.status,
                        "suspended"
                    );
                }
            );

            // ====================================
            // 15. FINAL DATABASE INTEGRITY
            // ====================================

            await t.test(
                "All 15 table fingerprints unchanged",
                async () => {

                    const after =
                        await snapshotDatabase();

                    for (const table of TABLES) {

                        assert.deepEqual(
                            after[table],
                            before[table],
                            table + " changed unexpectedly"
                        );

                        console.log(
                            table + ": UNCHANGED"
                        );
                    }
                }
            );

            // ====================================
            // 16. FINAL MODERATION INVENTORY
            // ====================================

            await t.test(
                "Zero committed moderation records",
                async () => {

                    assert.equal(
                        await countRecords(pool),
                        0
                    );
                }
            );

        } finally {

            await pool.end();

            console.log("DATABASE POOL CLOSED");
        }
    }
);