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
// FICTIONAL FIXTURES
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

function makeRequest() {
    return {
        user: { ...ADMIN },
        socket: {
            remoteAddress: "127.0.0.1"
        },
        headers: {}
    };
}

// ========================================
// CONTROLLED FAILURE DATABASE
// ========================================

function makeDatabase(failures = []) {

    const events = [];

    const errors = new Map(
        failures.map(name => [
            name,
            new Error(`Failure: ${name}`)
        ])
    );

    let active = false;
    let staged = null;
    let committed = { ...TARGET };

    function record(name) {

        events.push(name);

        if (errors.has(name)) {
            throw errors.get(name);
        }
    }

    const connection = {

        async query(sql) {

            assert.equal(
                sql,
                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
            );

            record("isolation");

            return [[]];
        },

        async beginTransaction() {

            record("begin");

            active = true;
        },

        async execute(sql, params) {

            assert.equal(active, true);

            assert.match(sql, /FOR UPDATE/i);

            const id = params[0];

            record(`lock:${id}`);

            if (id === ADMIN.id) {
                return [[{ ...ADMIN }]];
            }

            if (id === TARGET.id) {
                return [[{ ...committed }]];
            }

            return [[]];
        },

        async commit() {

            assert.equal(active, true);

            record("commit");

            if (staged) {
                committed = { ...staged };
            }

            staged = null;
            active = false;
        },

        async rollback() {

            record("rollback");

            staged = null;
            active = false;
        },

        release() {

            assert.equal(active, false);

            record("release");
        },

        destroy() {

            record("destroy");

            staged = null;
            active = false;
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
        assert.equal(active, true);

        record("operation");

        staged = {
            ...accounts.target,
            status: "suspended",
            session_version: 2
        };

        record("afterWrite");

        return {
            userId: TARGET.id,
            action: "suspend",
            changed: true
        };
    }

    return {
        pool,
        events,
        errors,
        operation,

        getState() {
            return {
                active,
                staged,
                committed: { ...committed }
            };
        }
    };
}

function execute(db, operation = db.operation) {

    return runStatusTransaction(
        db.pool,
        makeRequest(),
        TARGET.id,
        operation
    );
}

function assertUnchanged(db) {

    assert.deepEqual(
        db.getState().committed,
        TARGET
    );
}

function assertCleanup(db, expected) {

    assert.deepEqual(
        db.events.filter(event =>
            event === "release" ||
            event === "destroy"
        ),
        expected
    );
}

// ========================================
// FAILURE INJECTION TESTS
// ========================================

const failureCases = [

    {
        name: "01 - Connection acquisition failure",
        failures: ["acquire"],
        cleanup: [],
        rollback: false
    },

    {
        name: "02 - Isolation initialization failure",
        failures: ["isolation"],
        cleanup: ["destroy"],
        rollback: false
    },

    {
        name: "03 - Transaction initialization failure",
        failures: ["begin"],
        cleanup: ["destroy"],
        rollback: false
    },

    {
        name: "04 - Administrator lock failure",
        failures: ["lock:100"],
        cleanup: ["release"],
        rollback: true
    },

    {
        name: "05 - Target lock failure",
        failures: ["lock:101"],
        cleanup: ["release"],
        rollback: true
    },

    {
        name: "06 - Operation failure",
        failures: ["operation"],
        cleanup: ["release"],
        rollback: true
    },

    {
        name: "07 - Failure after staged write",
        failures: ["afterWrite"],
        cleanup: ["release"],
        rollback: true
    },

    {
        name: "08 - Commit failure",
        failures: ["commit"],
        cleanup: ["destroy"],
        rollback: true
    }
];

for (const scenario of failureCases) {

    test(scenario.name, async () => {

        const db = makeDatabase(
            scenario.failures
        );

        await assert.rejects(
            execute(db),
            error =>
                error === db.errors.get(
                    scenario.failures[0]
                )
        );

        assert.equal(
            db.events.includes("rollback"),
            scenario.rollback
        );

        assertCleanup(db, scenario.cleanup);

        assertUnchanged(db);
    });
}

// ========================================
// ROLLBACK FAILURE VERIFICATION
// ========================================

test("09 - Failed rollback destroys connection",
async () => {

    const db = makeDatabase([
        "operation",
        "rollback"
    ]);

    await assert.rejects(execute(db));

    assertCleanup(db, ["destroy"]);

    assertUnchanged(db);
});

test("10 - Failed rollback never releases connection",
async () => {

    const db = makeDatabase([
        "afterWrite",
        "rollback"
    ]);

    await assert.rejects(execute(db));

    assert.equal(
        db.events.includes("release"),
        false
    );

    assertCleanup(db, ["destroy"]);
});

test("11 - Commit and rollback failure destroys connection",
async () => {

    const db = makeDatabase([
        "commit",
        "rollback"
    ]);

    await assert.rejects(execute(db));

    assertCleanup(db, ["destroy"]);
});

test("12 - Failed operation never commits",
async () => {

    const db = makeDatabase(["operation"]);

    await assert.rejects(execute(db));

    assert.equal(
        db.events.includes("commit"),
        false
    );
});

test("13 - Failed lock never executes operation",
async () => {

    const db = makeDatabase(["lock:101"]);

    await assert.rejects(execute(db));

    assert.equal(
        db.events.includes("operation"),
        false
    );
});

test("14 - Successful rollback clears staged changes",
async () => {

    const db = makeDatabase(["afterWrite"]);

    await assert.rejects(execute(db));

    assert.equal(
        db.getState().staged,
        null
    );

    assert.equal(
        db.getState().active,
        false
    );

    assertUnchanged(db);
});

test("15 - Successful transaction commits expected state",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    assert.equal(result.changed, true);

    assert.equal(
        db.getState().committed.status,
        "suspended"
    );

    assert.equal(
        db.getState().committed.session_version,
        2
    );

    assertCleanup(db, ["release"]);
});

test("16 - Successful transaction does not roll back",
async () => {

    const db = makeDatabase();

    await execute(db);

    assert.equal(
        db.events.includes("rollback"),
        false
    );
});

// ========================================
// RETRYABLE FAILURE CLASSIFICATION
// ========================================

const errorCases = [

    ["17 - Deadlock is retryable",
        "ER_LOCK_DEADLOCK", true],

    ["18 - Lock timeout is retryable",
        "ER_LOCK_WAIT_TIMEOUT", true],

    ["19 - SQL parse error is not retryable",
        "ER_PARSE_ERROR", false],

    ["20 - Duplicate entry is not retryable",
        "ER_DUP_ENTRY", false],

    ["21 - Access denied is not retryable",
        "ER_ACCESS_DENIED_ERROR", false],

    ["22 - Connection refused is not retryable",
        "ECONNREFUSED", false]
];

for (const [name, code, expected] of errorCases) {

    test(name, () => {

        assert.equal(
            isRetryableStatusError({ code }),
            expected
        );
    });
}

// ========================================
// POST-COMMIT FAILURE VERIFICATION
// ========================================

const invalidationFailures = [

    ["23 - Acquisition failure never invalidates",
        "acquire"],

    ["24 - Lock failure never invalidates",
        "lock:101"],

    ["25 - Operation failure never invalidates",
        "operation"],

    ["26 - Staged write failure never invalidates",
        "afterWrite"],

    ["27 - Commit failure never invalidates",
        "commit"]
];

for (const [name, failure] of invalidationFailures) {

    test(name, async () => {

        const db = makeDatabase([failure]);

        let invalidations = 0;

        await assert.rejects(
            runWithPostCommitInvalidation(

                () => execute(db),

                () => 2,

                () => {
                    invalidations++;
                }
            )
        );

        assert.equal(invalidations, 0);
    });
}

test("28 - Invalidation hook failure preserves committed result",
async () => {

    const db = makeDatabase();

    const result =
        await runWithPostCommitInvalidation(

            () => execute(db),

            () => 2,

            () => {
                throw new Error("Hook failure");
            }
        );

    assert.equal(result.changed, true);

    assert.equal(
        db.getState().committed.status,
        "suspended"
    );

    assertCleanup(db, ["release"]);
});

test("29 - Failed transaction does not affect independent transaction",
async () => {

    const failed = makeDatabase(["afterWrite"]);

    const successful = makeDatabase();

    const results = await Promise.allSettled([
        execute(failed),
        execute(successful)
    ]);

    assert.equal(
        results[0].status,
        "rejected"
    );

    assert.equal(
        results[1].status,
        "fulfilled"
    );

    assertUnchanged(failed);

    assert.equal(
        successful.getState().committed.status,
        "suspended"
    );
});

test("30 - Final failure matrix preserves committed fixtures",
async () => {

    for (const scenario of failureCases) {

        const db = makeDatabase(
            scenario.failures
        );

        await assert.rejects(execute(db));

        assertUnchanged(db);
    }
});