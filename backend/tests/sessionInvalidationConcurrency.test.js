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

let baseline;
let target;
let partner;

function wait(ms) {

    return new Promise(resolve => {
        setTimeout(resolve, ms);
    });
}

// ========================================
// ACCOUNT READ HELPERS
// ========================================

async function readAccounts(connection) {

    const [rows] = await connection.query(
        "SELECT id, email, role, status, " +
        "session_version FROM users ORDER BY id"
    );

    return rows;
}

async function readUser(connection, id, lock = false) {

    const [rows] = await connection.execute(
        "SELECT id, email, role, status, " +
        "session_version FROM users " +
        "WHERE id = ? LIMIT 1" +
        (lock ? " FOR UPDATE" : ""),
        [id]
    );

    assert.equal(rows.length, 1);

    return rows[0];
}

// ========================================
// LOCAL DATABASE PREFLIGHT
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

    const [engine] = await pool.query(
        "SELECT ENGINE FROM information_schema.TABLES " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND TABLE_NAME = ?",
        ["users"]
    );

    assert.equal(engine[0].ENGINE, "InnoDB");

    baseline = await readAccounts(pool);

    assert.equal(baseline.length, 6);

    const users = baseline.filter(
        row => row.role === "user"
    );

    const admins = baseline.filter(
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
        baseline.every(
            row => row.session_version === 1
        )
    );

    assert.ok(
        users.every(row =>
            DEMO_USER_EMAILS.includes(row.email) &&
            row.status === "active"
        )
    );

    target = users[0];
    partner = users[1];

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
// ROLLBACK-ONLY CONNECTION HELPERS
// ========================================

async function begin(connection) {

    await connection.query(
        "SET TRANSACTION ISOLATION LEVEL " +
        "READ COMMITTED"
    );

    await connection.query(
        "SET SESSION innodb_lock_wait_timeout = 2"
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

        // Dedicated test connections are discarded
        // so modified session settings are not reused.

        connection.destroy();
    }
}

async function withConnections(operation) {

    let first;
    let second;

    try {

        first = await pool.getConnection();
        second = await pool.getConnection();

        await begin(first);
        await begin(second);

        await operation(first, second);

    } finally {

        const results = await Promise.allSettled([
            cleanup(first),
            cleanup(second)
        ]);

        for (const result of results) {

            if (result.status === "rejected") {
                throw result.reason;
            }
        }
    }
}

// ========================================
// CONDITIONAL SUSPENSION
// ========================================

async function suspend(connection, account, version) {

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
            account.id,
            account.email,
            "user",
            "active",
            version
        ]
    );

    return result.affectedRows;
}

// ========================================
// TEST 01
// ========================================

test("Separate MySQL connections verified", async () => {

    await withConnections(async (first, second) => {

        const [a] = await first.query(
            "SELECT CONNECTION_ID() AS id"
        );

        const [b] = await second.query(
            "SELECT CONNECTION_ID() AS id"
        );

        assert.notEqual(
            a[0].id,
            b[0].id
        );
    });
});

// ========================================
// TEST 02
// ========================================

test("Concurrent row lock waits and times out", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        await assert.rejects(
            () => readUser(second, target.id, true),
            error =>
                error.code === "ER_LOCK_WAIT_TIMEOUT"
        );

        assert.deepEqual(
            await readUser(first, target.id),
            target
        );
    });
});

// ========================================
// TEST 03
// ========================================

test("Concurrent suspension cannot update locked account", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        assert.equal(
            await suspend(first, target, 1),
            1
        );

        await assert.rejects(
            () => suspend(second, target, 1),
            error =>
                error.code === "ER_LOCK_WAIT_TIMEOUT"
        );

        const account =
            await readUser(first, target.id);

        assert.equal(account.status, "suspended");

        assert.equal(
            account.session_version,
            2
        );
    });
});

// ========================================
// TEST 04
// ========================================

test("Uncommitted version invisible to second connection", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        assert.equal(
            await suspend(first, target, 1),
            1
        );

        assert.deepEqual(
            await readUser(second, target.id),
            target
        );
    });
});

// ========================================
// TEST 05
// ========================================

test("Waiting row lock succeeds after rollback", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        assert.equal(
            await suspend(first, target, 1),
            1
        );

        let settled = false;

        const pending = readUser(
            second,
            target.id,
            true
        ).then(
            account => {

                settled = true;

                return { account };
            },
            error => {

                settled = true;

                return { error };
            }
        );

        await wait(150);

        const waited = !settled;

        await first.rollback();

        const result = await pending;

        assert.equal(waited, true);

        assert.equal(result.error, undefined);

        assert.deepEqual(
            result.account,
            target
        );
    });
});

// ========================================
// TEST 06
// ========================================

test("Retry after rollback increments version only once", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        assert.equal(
            await suspend(first, target, 1),
            1
        );

        await first.rollback();

        const account =
            await readUser(second, target.id, true);

        assert.deepEqual(account, target);

        assert.equal(
            await suspend(second, target, 1),
            1
        );

        assert.equal(
            await suspend(second, target, 2),
            0
        );

        const updated =
            await readUser(second, target.id);

        assert.equal(
            updated.session_version,
            2
        );

        assert.equal(
            updated.status,
            "suspended"
        );
    });
});

// ========================================
// TEST 07
// ========================================

test("Different account can be locked independently", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        const account =
            await readUser(second, partner.id, true);

        assert.deepEqual(account, partner);

        assert.equal(
            await suspend(first, target, 1),
            1
        );

        assert.deepEqual(
            await readUser(second, partner.id),
            partner
        );
    });
});

// ========================================
// TEST 08
// ========================================

test("Stale session version cannot change account", async () => {

    await withConnections(async (first, second) => {

        await readUser(first, target.id, true);

        assert.equal(
            await suspend(first, target, 2),
            0
        );

        assert.deepEqual(
            await readUser(first, target.id),
            target
        );

        assert.deepEqual(
            await readUser(second, target.id),
            target
        );
    });
});

// ========================================
// TEST 09
// ========================================

test("All locks released after transaction cleanup", async () => {

    await withConnections(async (first, second) => {

        assert.deepEqual(
            await readUser(first, target.id, true),
            target
        );

        assert.deepEqual(
            await readUser(second, partner.id, true),
            partner
        );
    });

    assert.deepEqual(
        await readAccounts(pool),
        baseline
    );
});

// ========================================
// TEST 10
// ========================================

test("All accounts and moderation records preserved", async () => {

    assert.deepEqual(
        await readAccounts(pool),
        baseline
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