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
// ISOLATED MOCK TRANSACTION DATABASE
// ========================================

function makeDatabase(options = {}) {

    const events = [];

    const failure = new Error(
        "Simulated transaction failure"
    );

    const rows = new Map(
        (options.accounts || [ADMIN, TARGET])
            .map(row => [row.id, { ...row }])
    );

    let started = false;

    function record(event) {

        events.push(event);

        if (options.failAt === event) {

            throw failure;
        }
    }

    const connection = {

        async query(sql) {

            assert.equal(
                sql,
                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
            );

            assert.equal(started, false);

            record("isolation");

            return [[]];
        },

        async beginTransaction() {

            record("begin");

            started = true;
        },

        async execute(sql, params) {

            assert.equal(started, true);

            assert.match(sql, /FOR UPDATE/i);

            assert.match(sql, /WHERE id = \?/i);

            assert.equal(params.length, 1);

            const id = params[0];

            record("lock:" + id);

            if (options.invalidRows) {

                return [null];
            }

            if (options.duplicateRows) {

                return [
                    [{ ...ADMIN }, { ...ADMIN }]
                ];
            }

            if (options.wrongId) {

                return [
                    [{ ...ADMIN, id: 999 }]
                ];
            }

            const row = rows.get(id);

            return [
                row ? [{ ...row }] : []
            ];
        },

        async commit() {

            assert.equal(started, true);

            record("commit");

            started = false;
        },

        async rollback() {

            record("rollback");

            started = false;
        },

        release() {

            record("release");
        },

        destroy() {

            record("destroy");
        }
    };

    const pool = {

        async getConnection() {

            record("acquire");

            return connection;
        }
    };

    async function operation(conn, accounts) {

        assert.equal(conn, connection);

        assert.equal(started, true);

        record("operation");

        return {
            adminId: accounts.admin.id,
            targetId: accounts.target.id
        };
    }

    return {
        pool,
        connection,
        events,
        failure,
        operation
    };
}

function execute(db, req = makeRequest(),
    targetId = TARGET.id,
    operation = db.operation) {

    return runStatusTransaction(
        db.pool,
        req,
        targetId,
        operation
    );
}

function assertNoOperation(db) {

    assert.equal(
        db.events.includes("operation"),
        false
    );

    assert.equal(
        db.events.includes("commit"),
        false
    );
}

function assertCleanup(db, expected) {

    const cleanup = db.events.filter(
        event =>
            event === "release" ||
            event === "destroy"
    );

    assert.deepEqual(cleanup, [expected]);
}

// ========================================
// SUCCESSFUL TRANSACTION LIFECYCLE
// ========================================

test("01 - Complete successful transaction ordering",
async () => {

    const db = makeDatabase();

    await execute(db);

    assert.deepEqual(db.events, [
        "acquire",
        "isolation",
        "begin",
        "lock:100",
        "lock:101",
        "operation",
        "commit",
        "release"
    ]);
});

test("02 - Successful result returned after commit",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    assert.deepEqual(result, {
        adminId: 100,
        targetId: 101
    });

    assert.ok(
        db.events.indexOf("commit") <
        db.events.indexOf("release")
    );
});

test("03 - Successful transaction never rolls back",
async () => {

    const db = makeDatabase();

    await execute(db);

    assert.equal(
        db.events.includes("rollback"),
        false
    );
});

test("04 - Successful connection released exactly once",
async () => {

    const db = makeDatabase();

    await execute(db);

    assertCleanup(db, "release");
});

test("05 - Target with lower ID is locked first",
async () => {

    const lowerTarget = {
        ...TARGET,
        id: 99
    };

    const db = makeDatabase({
        accounts: [ADMIN, lowerTarget]
    });

    await execute(
        db,
        makeRequest(),
        99
    );

    assert.deepEqual(
        db.events.filter(
            event => event.startsWith("lock:")
        ),
        ["lock:99", "lock:100"]
    );
});

test("06 - Suspended target remains eligible for restoration",
async () => {

    const db = makeDatabase({
        accounts: [
            ADMIN,
            { ...TARGET, status: "suspended" }
        ]
    });

    await execute(db);

    assert.ok(db.events.includes("commit"));
});

// ========================================
// PRE-TRANSACTION AUTHORIZATION
// ========================================

test("07 - Missing authentication prevents acquisition",
async () => {

    const db = makeDatabase();

    const req = makeRequest();

    delete req.user;

    await assert.rejects(
        execute(db, req),

        error => error.statusCode === 401
    );

    assert.deepEqual(db.events, []);
});

test("08 - Unauthorized role prevents acquisition",
async () => {

    const db = makeDatabase();

    await assert.rejects(
        execute(
            db,
            makeRequest({
                ...ADMIN,
                role: "user"
            })
        ),

        error => error.statusCode === 403
    );

    assert.deepEqual(db.events, []);
});

test("09 - Self modification prevents acquisition",
async () => {

    const db = makeDatabase();

    await assert.rejects(
        execute(
            db,
            makeRequest(),
            ADMIN.id
        ),

        error => error.statusCode === 403
    );

    assert.deepEqual(db.events, []);
});

test("10 - Invalid target ID prevents acquisition",
async () => {

    const db = makeDatabase();

    await assert.rejects(
        execute(
            db,
            makeRequest(),
            0
        ),

        error => error.statusCode === 400
    );

    assert.deepEqual(db.events, []);
});

test("11 - Invalid operation prevents acquisition",
async () => {

    const db = makeDatabase();

    await assert.rejects(
        execute(
            db,
            makeRequest(),
            TARGET.id,
            null
        ),

        TypeError
    );

    assert.deepEqual(db.events, []);
});

// ========================================
// LOCKED ACCOUNT AUTHORIZATION
// ========================================

const lockedAccountCases = [

    {
        name: "12 - Missing locked administrator",
        accounts: [TARGET],
        status: 401
    },

    {
        name: "13 - Administrator suspended before operation",
        accounts: [
            { ...ADMIN, status: "suspended" },
            TARGET
        ],
        status: 403
    },

    {
        name: "14 - Administrator role changed before operation",
        accounts: [
            { ...ADMIN, role: "user" },
            TARGET
        ],
        status: 403
    },

    {
        name: "15 - Administrator identity changed",
        accounts: [
            { ...ADMIN, email: "other@example.com" },
            TARGET
        ],
        status: 403
    },

    {
        name: "16 - Missing locked target",
        accounts: [ADMIN],
        status: 404
    },

    {
        name: "17 - Deleted target rejected",
        accounts: [
            ADMIN,
            { ...TARGET, status: "deleted" }
        ],
        status: 404
    },

    {
        name: "18 - Non-demo target rejected",
        accounts: [
            ADMIN,
            { ...TARGET, email: "other@example.com" }
        ],
        status: 404
    },

    {
        name: "19 - Administrator target rejected",
        accounts: [
            ADMIN,
            { ...TARGET, role: "admin" }
        ],
        status: 404
    }
];

for (const scenario of lockedAccountCases) {

    test(scenario.name, async () => {

        const db = makeDatabase({
            accounts: scenario.accounts
        });

        await assert.rejects(
            execute(db),

            error =>
                error.statusCode === scenario.status
        );

        assertNoOperation(db);

        assert.ok(
            db.events.includes("rollback")
        );

        assertCleanup(db, "release");
    });
}

// ========================================
// INVALID LOCKED DATABASE RESULTS
// ========================================

const invalidResultCases = [

    {
        name: "20 - Invalid row collection rejected",
        options: { invalidRows: true }
    },

    {
        name: "21 - Duplicate locked rows rejected",
        options: { duplicateRows: true }
    },

    {
        name: "22 - Incorrect locked account ID rejected",
        options: { wrongId: true }
    }
];

for (const scenario of invalidResultCases) {

    test(scenario.name, async () => {

        const db = makeDatabase(
            scenario.options
        );

        await assert.rejects(
            execute(db)
        );

        assertNoOperation(db);

        assert.ok(
            db.events.includes("rollback")
        );

        assertCleanup(db, "release");
    });
}

// ========================================
// TRANSACTION FAILURE INTEGRITY
// ========================================

test("23 - Operation failure rolls back without commit",
async () => {

    const db = makeDatabase({
        failAt: "operation"
    });

    await assert.rejects(
        execute(db),

        error => error === db.failure
    );

    assert.deepEqual(
        db.events.slice(-3),

        ["operation", "rollback", "release"]
    );

    assert.equal(
        db.events.includes("commit"),
        false
    );
});

test("24 - Failed account lock triggers rollback",
async () => {

    const db = makeDatabase({
        failAt: "lock:101"
    });

    await assert.rejects(
        execute(db),

        error => error === db.failure
    );

    assertNoOperation(db);

    assert.deepEqual(
        db.events.slice(-2),

        ["rollback", "release"]
    );
});

test("25 - Failed transaction initialization discards connection",
async () => {

    const db = makeDatabase({
        failAt: "begin"
    });

    await assert.rejects(
        execute(db),

        error => error === db.failure
    );

    assertNoOperation(db);

    assertCleanup(db, "destroy");
});

test("26 - Failed commit discards uncertain connection",
async () => {

    const db = makeDatabase({
        failAt: "commit"
    });

    await assert.rejects(
        execute(db),

        error => error === db.failure
    );

    assert.deepEqual(
        db.events.slice(-3),

        ["commit", "rollback", "destroy"]
    );
});

// ========================================
// RETRYABLE ERROR CLASSIFICATION
// ========================================

test("27 - Deadlock classified as retryable", () => {

    assert.equal(
        isRetryableStatusError({
            code: "ER_LOCK_DEADLOCK"
        }),

        true
    );
});

test("28 - Lock timeout classified as retryable", () => {

    assert.equal(
        isRetryableStatusError({
            code: "ER_LOCK_WAIT_TIMEOUT"
        }),

        true
    );
});

test("29 - Ordinary database error is not retryable", () => {

    assert.equal(
        isRetryableStatusError({
            code: "ER_PARSE_ERROR"
        }),

        false
    );
});

// ========================================
// POST-COMMIT SESSION INTEGRITY
// ========================================

test("30 - Session invalidation happens after commit",
async () => {

    const db = makeDatabase();

    const result = await runWithPostCommitInvalidation(

        () => execute(
            db,
            makeRequest(),
            TARGET.id,

            async () => {

                db.events.push("operation");

                return {
                    userId: TARGET.id,
                    action: "suspend",
                    changed: true
                };
            }
        ),

        () => 2,

        (userId, version) => {

            assert.equal(userId, TARGET.id);

            assert.equal(version, 2);

            db.events.push("invalidate");
        }
    );

    assert.equal(result.changed, true);

    assert.deepEqual(
        db.events.slice(-4),

        [
            "operation",
            "commit",
            "release",
            "invalidate"
        ]
    );
});

test("31 - Failed commit never invalidates sessions",
async () => {

    const db = makeDatabase({
        failAt: "commit"
    });

    let invalidations = 0;

    await assert.rejects(

        runWithPostCommitInvalidation(

            () => execute(
                db,
                makeRequest(),
                TARGET.id,

                async () => ({
                    userId: TARGET.id,
                    action: "suspend",
                    changed: true
                })
            ),

            () => 2,

            () => {
                invalidations++;
            }
        ),

        error => error === db.failure
    );

    assert.equal(invalidations, 0);
});

test("32 - No-op suspension does not invalidate sessions",
async () => {

    let invalidations = 0;

    const result = await runWithPostCommitInvalidation(

        async () => ({
            userId: TARGET.id,
            action: "suspend",
            changed: false
        }),

        () => 2,

        () => {
            invalidations++;
        }
    );

    assert.equal(result.changed, false);

    assert.equal(invalidations, 0);
});