"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

let targetId;
let originalAccount;

// ========================================
// DATABASE SAFETY CHECKS
// ========================================

test.before(async () => {

    assert.ok(
        isLocalAdminEnvironment(),
        "Local development only"
    );

    const [database] = await pool.query(
        "SELECT DATABASE() AS name"
    );

    assert.equal(database[0].name, "uprevix");

    const [accounts] = await pool.query(
        "SELECT id, email, role, status, " +
        "session_version FROM users ORDER BY id"
    );

    assert.equal(accounts.length, 6);

    const users = accounts.filter(
        row => row.role === "user"
    );

    const admins = accounts.filter(
        row => row.role === "admin"
    );

    assert.equal(users.length, 5);
    assert.equal(admins.length, 1);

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
            row.status === "active" &&
            row.session_version === 1
        )
    );

    targetId = users[0].id;

    originalAccount = {
        ...users[0]
    };

    const [records] = await pool.query(
        "SELECT COUNT(*) AS total " +
        "FROM moderation_actions"
    );

    assert.equal(
        Number(records[0].total),
        0
    );
});

// ========================================
// DATABASE READ HELPER
// ========================================

async function readAccount(connection, lock = false) {

    const [rows] = await connection.execute(
        "SELECT id, email, role, status, " +
        "session_version FROM users " +
        "WHERE id = ? LIMIT 1" +
        (lock ? " FOR UPDATE" : ""),
        [targetId]
    );

    assert.equal(rows.length, 1);

    return rows[0];
}

// ========================================
// ROLLBACK-ONLY TRANSACTION
// ========================================

async function withRollback(operation) {

    const connection =
        await pool.getConnection();

    let discard = false;

    try {

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL " +
            "READ COMMITTED"
        );

        await connection.beginTransaction();

        const account =
            await readAccount(connection, true);

        assert.deepEqual(
            account,
            originalAccount
        );

        return await operation(connection);

    } finally {

        try {

            await connection.rollback();

        } catch (error) {

            discard = true;

            throw error;

        } finally {

            if (discard) {

                connection.destroy();

            } else {

                connection.release();
            }
        }
    }
}

// ========================================
// SQL TRANSITION HELPERS
// ========================================

async function suspend(connection, version) {

    const [result] = await connection.execute(
        "UPDATE users " +
        "SET status = ?, " +
        "session_version = session_version + 1 " +
        "WHERE id = ? AND email = ? " +
        "AND role = ? AND status = ? " +
        "AND session_version = ? " +
        "AND session_version < 4294967295",
        [
            "suspended",
            targetId,
            originalAccount.email,
            "user",
            "active",
            version
        ]
    );

    return result.affectedRows;
}

async function restore(connection) {

    const [result] = await connection.execute(
        "UPDATE users SET status = ? " +
        "WHERE id = ? AND email = ? " +
        "AND role = ? AND status = ?",
        [
            "active",
            targetId,
            originalAccount.email,
            "user",
            "suspended"
        ]
    );

    return result.affectedRows;
}

// ========================================
// TEST 01
// ========================================

test("Actual MySQL session version increment", async () => {

    await withRollback(async connection => {

        assert.equal(
            await suspend(connection, 1),
            1
        );

        const account =
            await readAccount(connection);

        assert.equal(
            account.status,
            "suspended"
        );

        assert.equal(
            account.session_version,
            2
        );
    });
});

// ========================================
// TEST 02
// ========================================

test("Repeated suspension does not increment version", async () => {

    await withRollback(async connection => {

        assert.equal(
            await suspend(connection, 1),
            1
        );

        assert.equal(
            await suspend(connection, 2),
            0
        );

        const account =
            await readAccount(connection);

        assert.equal(
            account.session_version,
            2
        );
    });
});

// ========================================
// TEST 03
// ========================================

test("Restoration preserves session version", async () => {

    await withRollback(async connection => {

        await suspend(connection, 1);

        assert.equal(
            await restore(connection),
            1
        );

        const account =
            await readAccount(connection);

        assert.equal(account.status, "active");

        assert.equal(
            account.session_version,
            2
        );
    });
});

// ========================================
// TEST 04
// ========================================

test("Second suspension increments version again", async () => {

    await withRollback(async connection => {

        await suspend(connection, 1);

        await restore(connection);

        assert.equal(
            await suspend(connection, 2),
            1
        );

        const account =
            await readAccount(connection);

        assert.equal(
            account.session_version,
            3
        );

        assert.equal(
            account.status,
            "suspended"
        );
    });
});

// ========================================
// TEST 05
// ========================================

test("Incorrect expected version prevents update", async () => {

    await withRollback(async connection => {

        assert.equal(
            await suspend(connection, 2),
            0
        );

        assert.deepEqual(
            await readAccount(connection),
            originalAccount
        );
    });
});

// ========================================
// TEST 06
// ========================================

test("Uncommitted suspension is invisible to another connection", async () => {

    await withRollback(async connection => {

        await suspend(connection, 1);

        const inside =
            await readAccount(connection);

        assert.equal(
            inside.session_version,
            2
        );

        const outside =
            await readAccount(pool);

        assert.deepEqual(
            outside,
            originalAccount
        );
    });
});

// ========================================
// TEST 07
// ========================================

test("Rollback restores status and version together", async () => {

    await withRollback(async connection => {

        await suspend(connection, 1);

        const account =
            await readAccount(connection);

        assert.equal(
            account.status,
            "suspended"
        );

        assert.equal(
            account.session_version,
            2
        );
    });

    assert.deepEqual(
        await readAccount(pool),
        originalAccount
    );
});

// ========================================
// TEST 08
// ========================================

test("Operation failure rolls back session version", async () => {

    await assert.rejects(

        () => withRollback(async connection => {

            await suspend(connection, 1);

            throw new Error(
                "Simulated operation failure"
            );
        }),

        /Simulated operation failure/
    );

    assert.deepEqual(
        await readAccount(pool),
        originalAccount
    );
});

// ========================================
// TEST 09
// ========================================

test("Maximum unsigned version prevents increment", async () => {

    await withRollback(async connection => {

        await connection.execute(
            "UPDATE users SET session_version = ? " +
            "WHERE id = ?",
            [4294967295, targetId]
        );

        assert.equal(
            await suspend(
                connection,
                4294967295
            ),
            0
        );

        const account =
            await readAccount(connection);

        assert.equal(
            account.session_version,
            4294967295
        );

        assert.equal(account.status, "active");
    });
});

// ========================================
// TEST 10
// ========================================

test("Final account state remains unchanged", async () => {

    assert.deepEqual(
        await readAccount(pool),
        originalAccount
    );

    const [accounts] = await pool.query(
        "SELECT role, status, session_version " +
        "FROM users"
    );

    assert.equal(accounts.length, 6);

    assert.ok(
        accounts.every(
            row => row.session_version === 1
        )
    );

    assert.equal(
        accounts.filter(
            row => row.role === "admin" &&
                row.status === "suspended"
        ).length,
        1
    );

    const [records] = await pool.query(
        "SELECT COUNT(*) AS total " +
        "FROM moderation_actions"
    );

    assert.equal(
        Number(records[0].total),
        0
    );
});

test.after(async () => {

    await pool.end();
});