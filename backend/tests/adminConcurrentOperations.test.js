
"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    runStatusTransaction,
    isRetryableStatusError
} = require("../utils/adminUserStatusTransaction");

const {
    runWithPostCommitInvalidation
} = require("../utils/socketSessionRegistry");

// ========================================
// FICTIONAL ACCOUNT FIXTURES
// ========================================

const ADMIN = Object.freeze({
    id: 100,
    email: "admin-demo@example.com",
    role: "admin",
    status: "active",
    session_version: 1
});

const TARGET = Object.freeze({
    id: 101,
    email: DEMO_USER_EMAILS[0],
    role: "user",
    status: "active",
    session_version: 1
});

const TARGET_TWO = Object.freeze({
    ...TARGET,
    id: 102,
    email: DEMO_USER_EMAILS[1]
});

function makeRequest(user = ADMIN) {

    return {
        user: { ...user },
        socket: {
            remoteAddress: "127.0.0.1"
        },
        headers: {}
    };
}

// ========================================
// CONTROLLED ASYNCHRONOUS OPERATIONS
// ========================================

function deferred() {

    let resolve;
    let reject;

    const promise = new Promise((yes, no) => {

        resolve = yes;
        reject = no;
    });

    return { promise, resolve, reject };
}

function tick() {

    return new Promise(resolve =>
        setImmediate(resolve)
    );
}

// ========================================
// ISOLATED CONCURRENT MOCK DATABASE
// ========================================

function makeDatabase(options = {}) {

    const rows = new Map(
        (options.accounts || [
            ADMIN,
            TARGET,
            TARGET_TWO
        ]).map(row => [row.id, { ...row }])
    );

    const events = [];
    const connections = [];
    const locks = new Map();

    let nextId = 0;

    async function acquireLock(connection, id) {

        while (
            locks.has(id) &&
            locks.get(id).owner !== connection.id
        ) {

            const current = locks.get(id);

            events.push(
                `wait:${connection.id}:${id}`
            );

            await current.done.promise;
        }

        if (!locks.has(id)) {

            locks.set(id, {
                owner: connection.id,
                done: deferred()
            });
        }

        connection.held.add(id);

        events.push(
            `lock:${connection.id}:${id}`
        );
    }

    function releaseLocks(connection) {

        for (const id of connection.held) {

            const lock = locks.get(id);

            if (lock?.owner === connection.id) {

                locks.delete(id);

                lock.done.resolve();
            }
        }

        connection.held.clear();
    }

    function createConnection() {

        const id = ++nextId;

        const connection = {

            id,

            held: new Set(),

            staged: new Map(),

            started: false,

            cleaned: false,

            async query(sql) {

                assert.equal(
                    sql,
                    "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
                );

                assert.equal(this.started, false);

                events.push(`isolation:${id}`);

                return [[]];
            },

            async beginTransaction() {

                assert.equal(this.started, false);

                this.started = true;

                events.push(`begin:${id}`);
            },

            async execute(sql, params) {

                assert.equal(this.started, true);

                assert.match(sql, /FOR UPDATE/i);

                assert.match(sql, /WHERE id = \?/i);

                assert.equal(params.length, 1);

                const accountId = params[0];

                await acquireLock(
                    this,
                    accountId
                );

                const row =
                    this.staged.get(accountId) ||
                    rows.get(accountId);

                return [
                    row ? [{ ...row }] : []
                ];
            },

            stage(accountId, changes) {

                assert.equal(this.started, true);

                assert.ok(
                    this.held.has(accountId)
                );

                const row =
                    this.staged.get(accountId) ||
                    rows.get(accountId);

                assert.ok(row);

                this.staged.set(accountId, {
                    ...row,
                    ...changes
                });
            },

            async commit() {

                assert.equal(this.started, true);

                events.push(`commit:${id}`);

                if (options.failCommit === id) {

                    throw new Error(
                        "Simulated commit failure"
                    );
                }

                for (
                    const [accountId, row]
                    of this.staged
                ) {

                    rows.set(accountId, {
                        ...row
                    });
                }

                this.staged.clear();

                this.started = false;

                releaseLocks(this);
            },

            async rollback() {

                events.push(`rollback:${id}`);

                this.staged.clear();

                this.started = false;

                releaseLocks(this);
            },

            release() {

                assert.equal(this.cleaned, false);

                assert.equal(this.started, false);

                assert.equal(this.held.size, 0);

                this.cleaned = true;

                events.push(`release:${id}`);
            },

            destroy() {

                assert.equal(this.cleaned, false);

                this.staged.clear();

                this.started = false;

                releaseLocks(this);

                this.cleaned = true;

                events.push(`destroy:${id}`);
            }
        };

        connections.push(connection);

        return connection;
    }

    const pool = {

        async getConnection() {

            const connection =
                createConnection();

            events.push(
                `acquire:${connection.id}`
            );

            return connection;
        }
    };

    return {
        pool,
        rows,
        locks,
        events,
        connections
    };
}

function execute(
    db,
    operation,
    targetId = TARGET.id,
    req = makeRequest()
) {

    return runStatusTransaction(
        db.pool,
        req,
        targetId,
        operation
    );
}

function assertClean(db) {

    assert.equal(db.locks.size, 0);

    for (const connection of db.connections) {

        assert.equal(connection.cleaned, true);

        assert.equal(connection.started, false);

        assert.equal(connection.held.size, 0);

        assert.equal(connection.staged.size, 0);
    }
}

async function suspend(connection, accounts) {

    const target = accounts.target;

    if (target.status === "suspended") {

        return {
            userId: target.id,
            action: "suspend",
            changed: false
        };
    }

    connection.stage(target.id, {
        status: "suspended",
        session_version:
            target.session_version + 1
    });

    return {
        userId: target.id,
        action: "suspend",
        changed: true
    };
}

// ========================================
// CONCURRENT TRANSACTION TESTS
// ========================================

test("01 - Concurrent operations use separate connections",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await Promise.all([
        execute(db, async () => 1),
        execute(db, async () => 2)
    ]);

    assert.equal(db.connections.length, 2);

    assert.notEqual(
        db.connections[0],
        db.connections[1]
    );

    assertClean(db);
});

test("02 - Concurrent results remain independent",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.all([
        execute(db, async () => "first"),
        execute(db, async () => "second")
    ]);

    assert.deepEqual(results, [
        "first",
        "second"
    ]);

    assertClean(db);
});

test("03 - Shared account lock serializes operations",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const entered = deferred();
    const finish = deferred();

    let secondEntered = false;

    const first = execute(db, async () => {

        entered.resolve();

        await finish.promise;
    });

    await entered.promise;

    const second = execute(db, async () => {

        secondEntered = true;
    });

    try {

        await tick();

        assert.equal(secondEntered, false);

        assert.ok(
            db.events.includes("wait:2:100")
        );

    } finally {

        finish.resolve();

        await Promise.allSettled([
            first,
            second
        ]);
    }

    await Promise.all([first, second]);

    assert.equal(secondEntered, true);

    assertClean(db);
});

test("04 - Both transactions use ascending lock order",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await Promise.all([
        execute(db, async () => {}),
        execute(db, async () => {})
    ]);

    for (const id of [1, 2]) {

        assert.deepEqual(
            db.events.filter(event =>
                event.startsWith(`lock:${id}:`)
            ),
            [
                `lock:${id}:100`,
                `lock:${id}:101`
            ]
        );
    }

    assertClean(db);
});

test("05 - Lower target ID preserves lock ordering",
{ timeout: 5000 }, async () => {

    const db = makeDatabase({
        accounts: [
            ADMIN,
            { ...TARGET, id: 99 }
        ]
    });

    await Promise.all([
        execute(db, async () => {}, 99),
        execute(db, async () => {}, 99)
    ]);

    for (const id of [1, 2]) {

        assert.deepEqual(
            db.events.filter(event =>
                event.startsWith(`lock:${id}:`)
            ),
            [
                `lock:${id}:99`,
                `lock:${id}:100`
            ]
        );
    }

    assertClean(db);
});

test("06 - Second operation sees committed account state",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const entered = deferred();
    const finish = deferred();

    const first = execute(
        db,
        async connection => {

            connection.stage(TARGET.id, {
                status: "suspended"
            });

            entered.resolve();

            await finish.promise;
        }
    );

    await entered.promise;

    const second = execute(
        db,
        async (connection, accounts) =>
            accounts.target.status
    );

    finish.resolve();

    const results = await Promise.all([
        first,
        second
    ]);

    assert.equal(results[1], "suspended");

    assertClean(db);
});

test("07 - Concurrent suspension callback changes state once",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.all([
        execute(db, suspend),
        execute(db, suspend)
    ]);

    assert.equal(
        results.filter(result =>
            result.changed
        ).length,
        1
    );

    assert.equal(
        db.rows.get(TARGET.id).status,
        "suspended"
    );

    assertClean(db);
});

test("08 - Concurrent suspension increments version once",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await Promise.all([
        execute(db, suspend),
        execute(db, suspend),
        execute(db, suspend)
    ]);

    assert.equal(
        db.rows.get(TARGET.id).session_version,
        2
    );

    assertClean(db);
});

test("09 - Uncommitted staged changes remain invisible",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const entered = deferred();
    const finish = deferred();

    const pending = execute(
        db,
        async connection => {

            connection.stage(TARGET.id, {
                status: "suspended"
            });

            entered.resolve();

            await finish.promise;
        }
    );

    await entered.promise;

    try {

        assert.equal(
            db.rows.get(TARGET.id).status,
            "active"
        );

    } finally {

        finish.resolve();

        await pending;
    }

    assert.equal(
        db.rows.get(TARGET.id).status,
        "suspended"
    );

    assertClean(db);
});

test("10 - Rollback releases locks for waiting operation",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const entered = deferred();
    const finish = deferred();

    const first = execute(db, async () => {

        entered.resolve();

        await finish.promise;

        throw new Error("Expected rollback");
    });

    await entered.promise;

    const rejection = assert.rejects(
        first,
        /Expected rollback/
    );

    const second = execute(
        db,
        async () => "completed"
    );

    finish.resolve();

    await rejection;

    assert.equal(
        await second,
        "completed"
    );

    assertClean(db);
});

test("11 - Rolled back account changes are not retained",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await assert.rejects(
        execute(db, async connection => {

            connection.stage(TARGET.id, {
                status: "suspended",
                session_version: 2
            });

            throw new Error("Rollback");
        }),
        /Rollback/
    );

    assert.deepEqual(
        db.rows.get(TARGET.id),
        TARGET
    );

    assertClean(db);
});

test("12 - Waiting operation reads original rolled back state",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const entered = deferred();
    const finish = deferred();

    const first = execute(
        db,
        async connection => {

            connection.stage(TARGET.id, {
                status: "suspended"
            });

            entered.resolve();

            await finish.promise;

            throw new Error("Rollback");
        }
    );

    await entered.promise;

    const rejection = assert.rejects(
        first,
        /Rollback/
    );

    const second = execute(
        db,
        async (connection, accounts) =>
            accounts.target.status
    );

    finish.resolve();

    await rejection;

    assert.equal(await second, "active");

    assertClean(db);
});

test("13 - Failed operation does not prevent later success",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.allSettled([
        execute(db, async () => {

            throw new Error("Operation failed");
        }),

        execute(db, suspend)
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assert.equal(
        db.rows.get(TARGET.id).status,
        "suspended"
    );

    assertClean(db);
});

test("14 - Different target accounts remain consistent",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await Promise.all([
        execute(db, suspend, TARGET.id),
        execute(db, suspend, TARGET_TWO.id)
    ]);

    for (const id of [
        TARGET.id,
        TARGET_TWO.id
    ]) {

        assert.equal(
            db.rows.get(id).status,
            "suspended"
        );

        assert.equal(
            db.rows.get(id).session_version,
            2
        );
    }

    assertClean(db);
});

test("15 - Administrator account remains unchanged",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await Promise.all([
        execute(db, suspend, TARGET.id),
        execute(db, suspend, TARGET_TWO.id)
    ]);

    assert.deepEqual(
        db.rows.get(ADMIN.id),
        ADMIN
    );

    assertClean(db);
});

test("16 - Unauthorized concurrent request gets no connection",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.allSettled([

        execute(db, suspend),

        execute(
            db,
            suspend,
            TARGET.id,
            makeRequest({
                ...ADMIN,
                role: "user"
            })
        )
    ]);

    assert.equal(
        results[0].status,
        "fulfilled"
    );

    assert.equal(
        results[1].status,
        "rejected"
    );

    assert.equal(
        results[1].reason.statusCode,
        403
    );

    assert.equal(db.connections.length, 1);

    assertClean(db);
});

test("17 - Self modification rejected during concurrency",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.allSettled([
        execute(db, suspend),
        execute(db, suspend, ADMIN.id)
    ]);

    assert.equal(
        results[1].status,
        "rejected"
    );

    assert.equal(
        results[1].reason.statusCode,
        403
    );

    assert.deepEqual(
        db.rows.get(ADMIN.id),
        ADMIN
    );

    assertClean(db);
});

test("18 - Concurrent invalid target remains rejected",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.allSettled([
        execute(db, suspend),
        execute(db, suspend, 999)
    ]);

    assert.equal(
        results[1].status,
        "rejected"
    );

    assert.equal(
        results[1].reason.statusCode,
        404
    );

    assertClean(db);
});

test("19 - Concurrent commit failure discards connection",
{ timeout: 5000 }, async () => {

    const db = makeDatabase({
        failCommit: 1
    });

    const results = await Promise.allSettled([
        execute(db, suspend),
        execute(db, suspend)
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assert.ok(
        db.events.includes("destroy:1")
    );

    assert.ok(
        db.events.includes("release:2")
    );

    assert.equal(
        db.rows.get(TARGET.id).session_version,
        2
    );

    assertClean(db);
});

test("20 - Successful connections released exactly once",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    await Promise.all(
        Array.from({ length: 5 }, () =>
            execute(db, async () => true)
        )
    );

    for (const connection of db.connections) {

        assert.equal(
            db.events.filter(event =>
                event ===
                `release:${connection.id}`
            ).length,
            1
        );
    }

    assertClean(db);
});

// ========================================
// RETRYABLE CONCURRENT ERRORS
// ========================================

test("21 - Concurrent deadlock error classified safely",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const error = Object.assign(
        new Error("Simulated deadlock"),
        { code: "ER_LOCK_DEADLOCK" }
    );

    const results = await Promise.allSettled([
        execute(db, async () => {
            throw error;
        }),
        execute(db, async () => true)
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        isRetryableStatusError(
            results[0].reason
        ),
        true
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assertClean(db);
});

test("22 - Concurrent lock timeout classified safely",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const error = Object.assign(
        new Error("Simulated lock timeout"),
        { code: "ER_LOCK_WAIT_TIMEOUT" }
    );

    const results = await Promise.allSettled([
        execute(db, async () => {
            throw error;
        }),
        execute(db, async () => true)
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        isRetryableStatusError(
            results[0].reason
        ),
        true
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assertClean(db);
});

test("23 - Ordinary concurrent failure is not retryable",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const error = Object.assign(
        new Error("Simulated database error"),
        { code: "ER_PARSE_ERROR" }
    );

    const results = await Promise.allSettled([
        execute(db, async () => {
            throw error;
        }),
        execute(db, async () => true)
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        isRetryableStatusError(
            results[0].reason
        ),
        false
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assertClean(db);
});

// ========================================
// CONCURRENT POST-COMMIT INVALIDATION
// ========================================

test("24 - Concurrent suspension invalidates only once",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const invalidations = [];

    function operation() {

        return runWithPostCommitInvalidation(
            () => execute(db, suspend),

            () => db.rows.get(
                TARGET.id
            ).session_version,

            (userId, version) => {

                invalidations.push({
                    userId,
                    version
                });
            }
        );
    }

    await Promise.all([
        operation(),
        operation()
    ]);

    assert.deepEqual(invalidations, [
        {
            userId: TARGET.id,
            version: 2
        }
    ]);

    assertClean(db);
});

test("25 - Pending transaction cannot invalidate sessions",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const entered = deferred();
    const finish = deferred();

    let invalidations = 0;

    const pending =
        runWithPostCommitInvalidation(

            () => execute(
                db,
                async (connection, accounts) => {

                    const result = await suspend(
                        connection,
                        accounts
                    );

                    entered.resolve();

                    await finish.promise;

                    return result;
                }
            ),

            () => 2,

            () => {
                invalidations++;
            }
        );

    await entered.promise;

    try {

        assert.equal(invalidations, 0);

    } finally {

        finish.resolve();

        await pending;
    }

    assert.equal(invalidations, 1);

    assertClean(db);
});

test("26 - Failed concurrent commit never invalidates",
{ timeout: 5000 }, async () => {

    const db = makeDatabase({
        failCommit: 1
    });

    let invalidations = 0;

    function operation() {

        return runWithPostCommitInvalidation(

            () => execute(db, suspend),

            () => 2,

            () => {
                invalidations++;
            }
        );
    }

    const results = await Promise.allSettled([
        operation(),
        operation()
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assert.equal(invalidations, 1);

    assertClean(db);
});

test("27 - Independent targets invalidate correct identities",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const invalidations = [];

    function operation(targetId) {

        return runWithPostCommitInvalidation(

            () => execute(
                db,
                suspend,
                targetId
            ),

            () => 2,

            (userId, version) => {

                invalidations.push({
                    userId,
                    version
                });
            }
        );
    }

    await Promise.all([
        operation(TARGET.id),
        operation(TARGET_TWO.id)
    ]);

    invalidations.sort(
        (a, b) => a.userId - b.userId
    );

    assert.deepEqual(invalidations, [
        { userId: TARGET.id, version: 2 },
        { userId: TARGET_TWO.id, version: 2 }
    ]);

    assertClean(db);
});

// ========================================
// FINAL CONCURRENT CONSISTENCY
// ========================================

test("28 - Ten simultaneous requests preserve results",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
            execute(db, async () => index)
        )
    );

    assert.deepEqual(
        results,
        Array.from(
            { length: 10 },
            (_, index) => index
        )
    );

    assert.equal(db.connections.length, 10);

    assertClean(db);
});

test("29 - Ten concurrent suspensions change state once",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const results = await Promise.all(
        Array.from({ length: 10 }, () =>
            execute(db, suspend)
        )
    );

    assert.equal(
        results.filter(result =>
            result.changed
        ).length,
        1
    );

    assert.equal(
        db.rows.get(TARGET.id).session_version,
        2
    );

    assertClean(db);
});

test("30 - Final concurrent read-only callbacks preserve fixtures",
{ timeout: 5000 }, async () => {

    const db = makeDatabase();

    const before = structuredClone(
        [...db.rows.entries()]
    );

    await Promise.all(
        Array.from({ length: 10 }, (_, index) =>
            execute(
                db,
                async (connection, accounts) => ({
                    adminId: accounts.admin.id,
                    targetId: accounts.target.id
                }),
                index % 2 === 0
                    ? TARGET.id
                    : TARGET_TWO.id
            )
        )
    );

    assert.deepEqual(
        [...db.rows.entries()],
        before
    );

    assertClean(db);
});
