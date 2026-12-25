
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
    runStatusTransaction
} = require("../utils/adminUserStatusTransaction");

const {
    runWithPostCommitInvalidation
} = require("../utils/socketSessionRegistry");

// ========================================
// FICTIONAL PRIVACY FIXTURES
// ========================================

const PRIVATE_FIELDS = Object.freeze([
    "password",
    "password_hash",
    "passwordHash",
    "session_version",
    "sessionVersion",
    "access_token",
    "refresh_token",
    "reset_token",
    "db_password",
    "stack",
    "sql"
]);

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
    session_version: 1,
    password_hash: "FICTIONAL_TEST_HASH",
    reset_token: "FICTIONAL_RESET_TOKEN"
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
// ISOLATED TRANSACTION DATABASE
// ========================================

function makeDatabase(accounts = [ADMIN, TARGET]) {

    const events = [];

    const rows = new Map(
        accounts.map(row => [
            row.id,
            { ...row }
        ])
    );

    let active = false;

    const connection = {

        async query(sql) {

            assert.equal(
                sql,
                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
            );

            events.push("isolation");

            return [[]];
        },

        async beginTransaction() {

            active = true;

            events.push("begin");
        },

        async execute(sql, params) {

            assert.equal(active, true);

            assert.match(sql, /FOR UPDATE/i);

            events.push("lock");

            const row = rows.get(params[0]);

            return [
                row ? [{ ...row }] : []
            ];
        },

        async commit() {

            active = false;

            events.push("commit");
        },

        async rollback() {

            active = false;

            events.push("rollback");
        },

        release() {

            assert.equal(active, false);

            events.push("release");
        },

        destroy() {

            active = false;

            events.push("destroy");
        }
    };

    const pool = {

        async getConnection() {

            events.push("acquire");

            return connection;
        }
    };

    return {
        pool,
        events
    };
}

// ========================================
// PRIVACY ASSERTION HELPERS
// ========================================

function assertNoPrivateFields(value) {

    if (
        value === null ||
        typeof value !== "object"
    ) {
        return;
    }

    for (const [key, nested] of Object.entries(value)) {

        assert.equal(
            PRIVATE_FIELDS.includes(key),
            false,
            `Unexpected private field: ${key}`
        );

        assertNoPrivateFields(nested);
    }
}

function publicResult(changed = true) {

    return {
        userId: TARGET.id,
        action: "suspend",
        status: "suspended",
        changed
    };
}

function execute(
    db,
    req = makeRequest(),
    targetId = TARGET.id,
    operation = async () => publicResult()
) {

    return runStatusTransaction(
        db.pool,
        req,
        targetId,
        operation
    );
}

// ========================================
// PUBLIC RESULT CONTRACT
// ========================================

test("01 - Transaction returns explicit public result",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    assert.deepEqual(
        result,
        publicResult()
    );
});

test("02 - Transaction does not append private account fields",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    assertNoPrivateFields(result);
});

test("03 - Transaction does not append account email",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    assert.equal(
        Object.hasOwn(result, "email"),
        false
    );
});

test("04 - Transaction does not append administrator identity",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    assert.equal(
        Object.hasOwn(result, "admin"),
        false
    );

    assert.equal(
        Object.hasOwn(result, "adminId"),
        false
    );
});

test("05 - Serialized result excludes fictional credentials",
async () => {

    const db = makeDatabase();

    const result = await execute(db);

    const serialized = JSON.stringify(result);

    assert.equal(
        serialized.includes("FICTIONAL_TEST_HASH"),
        false
    );

    assert.equal(
        serialized.includes("FICTIONAL_RESET_TOKEN"),
        false
    );
});

// ========================================
// AUTHORIZATION AND PRIVACY
// ========================================

test("06 - Anonymous request cannot acquire account data",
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

test("07 - Normal user cannot acquire administrator data",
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

test("08 - Administrator self modification is rejected",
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

const inaccessibleTargets = [

    [
        "09 - Missing account does not reach operation",
        [ADMIN]
    ],

    [
        "10 - Deleted account does not reach operation",
        [
            ADMIN,
            {
                ...TARGET,
                status: "deleted"
            }
        ]
    ],

    [
        "11 - Non-demo account does not reach operation",
        [
            ADMIN,
            {
                ...TARGET,
                email: "private@example.com"
            }
        ]
    ],

    [
        "12 - Administrator target does not reach operation",
        [
            ADMIN,
            {
                ...TARGET,
                role: "admin"
            }
        ]
    ]
];

for (const [name, accounts] of inaccessibleTargets) {

    test(name, async () => {

        const db = makeDatabase(accounts);

        let called = false;

        await assert.rejects(
            execute(
                db,
                makeRequest(),
                TARGET.id,

                async () => {

                    called = true;

                    return publicResult();
                }
            ),

            error => error.statusCode === 404
        );

        assert.equal(called, false);

        assert.equal(
            db.events.includes("commit"),
            false
        );

        assert.ok(
            db.events.includes("rollback")
        );
    });
}

// ========================================
// SESSION INVALIDATION PRIVACY
// ========================================

test("13 - Session version remains internal",
async () => {

    const result =
        await runWithPostCommitInvalidation(

            async () => publicResult(),

            () => 2,

            () => {}
        );

    assertNoPrivateFields(result);
});

test("14 - Invalidation receives expected identity and version",
async () => {

    const calls = [];

    const result =
        await runWithPostCommitInvalidation(

            async () => publicResult(),

            () => 2,

            (...args) => calls.push(args)
        );

    assert.deepEqual(calls, [
        [TARGET.id, 2]
    ]);

    assert.deepEqual(
        result,
        publicResult()
    );
});

test("15 - Invalidation hook error is not returned",
async () => {

    const result =
        await runWithPostCommitInvalidation(

            async () => publicResult(),

            () => 2,

            () => {

                throw new Error(
                    "FICTIONAL_INTERNAL_ERROR"
                );
            }
        );

    assert.equal(
        JSON.stringify(result).includes(
            "FICTIONAL_INTERNAL_ERROR"
        ),
        false
    );

    assert.deepEqual(
        result,
        publicResult()
    );
});

test("16 - No-op result does not expose session version",
async () => {

    let calls = 0;

    const result =
        await runWithPostCommitInvalidation(

            async () => publicResult(false),

            () => 2,

            () => {
                calls++;
            }
        );

    assert.equal(calls, 0);

    assertNoPrivateFields(result);
});

test("17 - Failed transaction never calls invalidation",
async () => {

    let calls = 0;

    await assert.rejects(
        runWithPostCommitInvalidation(

            async () => {

                throw new Error(
                    "Simulated transaction failure"
                );
            },

            () => 2,

            () => {
                calls++;
            }
        )
    );

    assert.equal(calls, 0);
});

test("18 - Concurrent public results remain independent",
async () => {

    const results = await Promise.all(

        Array.from({ length: 10 }, () =>

            runWithPostCommitInvalidation(

                async () => publicResult(),

                () => 2,

                () => {}
            )
        )
    );

    for (const result of results) {

        assertNoPrivateFields(result);

        assert.deepEqual(
            result,
            publicResult()
        );
    }

    assert.equal(
        new Set(results).size,
        10
    );
});

// ========================================
// FINAL FIXTURE VERIFICATION
// ========================================

test("19 - Successful operation preserves request identity",
async () => {

    const db = makeDatabase();

    const req = makeRequest();

    const before = structuredClone(req);

    await execute(db, req);

    assert.deepEqual(req, before);
});

test("20 - Rejected operation preserves request identity",
async () => {

    const db = makeDatabase();

    const req = makeRequest({
        ...ADMIN,
        role: "user"
    });

    const before = structuredClone(req);

    await assert.rejects(
        execute(db, req)
    );

    assert.deepEqual(req, before);
});
