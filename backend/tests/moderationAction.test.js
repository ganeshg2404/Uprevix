"use strict";

require("dotenv").config();

const test = require("node:test");

const assert = require("node:assert/strict");

const {

    MODERATION_TRANSITIONS,

    validateModerationAction,

    recordModerationAction

} = require("../services/moderationActionService");

const {

    DEMO_USER_EMAILS

} = require("../utils/adminUserHelpers");

// ========================================
// FICTIONAL TEST ACCOUNTS
// ========================================

const admin = Object.freeze({

    id: 100,

    name: "Demo Admin",

    email: "admin-demo@example.com",

    role: "admin",

    status: "active",

    password_hash: "private-test-value"

});

const target = Object.freeze({

    id: 1,

    name: "Demo User",

    email: DEMO_USER_EMAILS[0],

    role: "user",

    status: "active",

    password_hash: "private-test-value"

});

function makeInput(overrides = {}) {

    return {

        admin,

        target,

        action: "suspend",

        reason: "test_moderation",

        previousStatus: "active",

        newStatus: "suspended",

        ...overrides

    };

}

function makeRestoreInput(overrides = {}) {

    return makeInput({

        target: {

            ...target,

            status: "suspended"

        },

        action: "restore",

        reason: "review_completed",

        previousStatus: "suspended",

        newStatus: "active",

        ...overrides

    });

}

// ========================================
// MOCK DATABASE CONNECTION
// ========================================

function makeConnection(

    result = { affectedRows: 1 }

) {

    const calls = [];

    return {

        calls,

        async execute(sql, params) {

            calls.push({ sql, params });

            return [result];

        }

    };

}

// ========================================
// EXPORTS AND TRANSITIONS
// ========================================

test("Service exports verified", () => {

    assert.equal(

        typeof validateModerationAction,

        "function"

    );

    assert.equal(

        typeof recordModerationAction,

        "function"

    );

});

test("Transitions are immutable", () => {

    assert.ok(

        Object.isFrozen(MODERATION_TRANSITIONS)

    );

    assert.ok(

        Object.isFrozen(

            MODERATION_TRANSITIONS.suspend

        )

    );

    assert.ok(

        Object.isFrozen(

            MODERATION_TRANSITIONS.restore

        )

    );

});

test("Valid suspension transition", () => {

    const result = validateModerationAction(

        makeInput()

    );

    assert.equal(result.changed, true);

    assert.equal(result.previousStatus, "active");

    assert.equal(result.newStatus, "suspended");

});

test("Valid restoration transition", () => {

    const result = validateModerationAction(

        makeRestoreInput()

    );

    assert.equal(result.changed, true);

    assert.equal(result.previousStatus, "suspended");

    assert.equal(result.newStatus, "active");

});

test("Validated result is immutable", () => {

    assert.ok(

        Object.isFrozen(

            validateModerationAction(makeInput())

        )

    );

});

// ========================================
// INVALID INPUT TESTS
// ========================================

for (const value of [

    null,

    undefined,

    [],

    "invalid",

    123,

    true

]) {

    test(

        "Reject invalid input: " + String(value),

        () => {

            assert.throws(

                () => validateModerationAction(value),

                {

                    code: "INVALID_MODERATION_INPUT"

                }

            );

        }

    );

}

// ========================================
// ADMIN AUTHORIZATION TESTS
// ========================================

const invalidAdmins = [

    null,

    { ...admin, role: "user" },

    { ...admin, status: "suspended" },

    { ...admin, status: "deleted" },

    { ...admin, email: "other@example.com" },

    { ...admin, id: 0 },

    { ...admin, id: "100" }

];

invalidAdmins.forEach((value, index) => {

    test(

        "Reject invalid admin " + (index + 1),

        () => {

            assert.throws(

                () => validateModerationAction(

                    makeInput({ admin: value })

                ),

                {

                    code: "INVALID_MODERATION_ADMIN"

                }

            );

        }

    );

});

// ========================================
// TARGET ELIGIBILITY TESTS
// ========================================

const invalidTargets = [

    null,

    { ...target, role: "admin" },

    { ...target, email: "other@example.com" },

    { ...target, id: 0 },

    { ...target, id: -1 },

    { ...target, id: "1" },

    { ...target, id: admin.id }

];

invalidTargets.forEach((value, index) => {

    test(

        "Reject invalid target " + (index + 1),

        () => {

            assert.throws(

                () => validateModerationAction(

                    makeInput({ target: value })

                ),

                {

                    code: "INVALID_MODERATION_TARGET"

                }

            );

        }

    );

});

// ========================================
// ACTION VALIDATION TESTS
// ========================================

for (const action of [

    "",

    "delete",

    "SUSPEND",

    "constructor",

    "__proto__",

    null,

    1

]) {

    test(

        "Reject invalid action: " + String(action),

        () => {

            assert.throws(

                () => validateModerationAction(

                    makeInput({ action })

                ),

                {

                    code: "INVALID_MODERATION_ACTION"

                }

            );

        }

    );

}

// ========================================
// REASON VALIDATION TESTS
// ========================================

for (const reason of [

    "",

    "unknown",

    "review_completed",

    null,

    123,

    "x".repeat(101)

]) {

    test(

        "Reject invalid suspension reason: " +

        String(reason),

        () => {

            assert.throws(

                () => validateModerationAction(

                    makeInput({ reason })

                ),

                {

                    code: "INVALID_MODERATION_REASON"

                }

            );

        }

    );

}

test("Shared test reason accepted for restoration", () => {

    const result = validateModerationAction(

        makeRestoreInput({

            reason: "test_moderation"

        })

    );

    assert.equal(result.changed, true);

});

// ========================================
// STATUS VALIDATION TESTS
// ========================================

test("Reject deleted account transition", () => {

    assert.throws(

        () => validateModerationAction(

            makeInput({

                target: {

                    ...target,

                    status: "deleted"

                },

                previousStatus: "deleted"

            })

        ),

        {

            code: "INVALID_MODERATION_TRANSITION"

        }

    );

});

test("Reject NULL status", () => {

    assert.throws(

        () => validateModerationAction(

            makeInput({

                previousStatus: null

            })

        ),

        {

            code: "INVALID_MODERATION_TRANSITION"

        }

    );

});

test("Reject mismatched locked status", () => {

    assert.throws(

        () => validateModerationAction(

            makeInput({

                target: {

                    ...target,

                    status: "suspended"

                }

            })

        ),

        {

            code: "MODERATION_STATUS_MISMATCH"

        }

    );

});

test("Reject incorrect suspension transition", () => {

    assert.throws(

        () => validateModerationAction(

            makeInput({

                newStatus: "active"

            })

        ),

        {

            code: "INVALID_MODERATION_TRANSITION"

        }

    );

});

// ========================================
// RECORD INSERTION TESTS
// ========================================

test("Suspension inserts exactly one record", async () => {

    const db = makeConnection();

    const result = await recordModerationAction(

        db,

        makeInput()

    );

    assert.equal(result.recorded, true);

    assert.equal(db.calls.length, 1);

    assert.deepEqual(

        db.calls[0].params,

        [

            100,

            1,

            "suspend",

            "active",

            "suspended",

            "test_moderation"

        ]

    );

});

test("Restoration inserts exactly one record", async () => {

    const db = makeConnection();

    const result = await recordModerationAction(

        db,

        makeRestoreInput()

    );

    assert.equal(result.recorded, true);

    assert.equal(db.calls.length, 1);

    assert.deepEqual(

        db.calls[0].params,

        [

            100,

            1,

            "restore",

            "suspended",

            "active",

            "review_completed"

        ]

    );

});

test("Parameterized SQL verified", async () => {

    const db = makeConnection();

    await recordModerationAction(

        db,

        makeInput()

    );

    const sql = db.calls[0].sql;

    assert.match(

        sql,

        /^INSERT INTO moderation_actions/

    );

    assert.equal(

        (sql.match(/\?/g) || []).length,

        6

    );

    assert.ok(

        !sql.includes("test_moderation")

    );

});

// ========================================
// IDEMPOTENCY TESTS
// ========================================

test("Already suspended skips record insertion", async () => {

    const db = makeConnection();

    const result = await recordModerationAction(

        db,

        makeInput({

            target: {

                ...target,

                status: "suspended"

            },

            previousStatus: "suspended",

            newStatus: "suspended"

        })

    );

    assert.equal(result.recorded, false);

    assert.equal(db.calls.length, 0);

});

test("Already active skips restoration record", async () => {

    const db = makeConnection();

    const result = await recordModerationAction(

        db,

        makeRestoreInput({

            target,

            previousStatus: "active",

            newStatus: "active"

        })

    );

    assert.equal(result.recorded, false);

    assert.equal(db.calls.length, 0);

});

// ========================================
// DATABASE FAILURE TESTS
// ========================================

test("Reject missing connection", async () => {

    await assert.rejects(

        recordModerationAction(null, makeInput()),

        {

            code: "INVALID_MODERATION_CONNECTION"

        }

    );

});

for (const affectedRows of [0, 2, undefined]) {

    test(

        "Reject affectedRows: " +

        String(affectedRows),

        async () => {

            const db = makeConnection({

                affectedRows

            });

            await assert.rejects(

                recordModerationAction(

                    db,

                    makeInput()

                ),

                {

                    code: "MODERATION_RECORD_FAILED"

                }

            );

        }

    );

}

test("Database error propagates to transaction", async () => {

    const error = new Error("Mock database failure");

    error.code = "ER_LOCK_DEADLOCK";

    const db = {

        async execute() {

            throw error;

        }

    };

    await assert.rejects(

        recordModerationAction(db, makeInput()),

        received => received === error

    );

});

test("Invalid input performs zero SQL calls", async () => {

    const db = makeConnection();

    await assert.rejects(

        recordModerationAction(

            db,

            makeInput({ reason: "unknown" })

        )

    );

    assert.equal(db.calls.length, 0);

});

// ========================================
// PRIVACY TESTS
// ========================================

test("Private fields excluded from validated data", () => {

    const result = validateModerationAction(

        makeInput()

    );

    assert.deepEqual(

        Object.keys(result).sort(),

        [

            "adminId",

            "targetUserId",

            "action",

            "reason",

            "previousStatus",

            "newStatus",

            "changed"

        ].sort()

    );

});

test("Private fields excluded from response and SQL", async () => {

    const db = makeConnection();

    const result = await recordModerationAction(

        db,

        makeInput()

    );

    const serialized = JSON.stringify({

        result,

        calls: db.calls

    });

    for (const privateValue of [

        admin.email,

        target.email,

        admin.password_hash,

        "password_hash"

    ]) {

        assert.ok(

            !serialized.includes(privateValue)

        );

    }

});

test("Service result is immutable", async () => {

    const result = await recordModerationAction(

        makeConnection(),

        makeInput()

    );

    assert.ok(Object.isFrozen(result));

});

// ========================================
// ENVIRONMENT RESTRICTION
// ========================================

test("Production environment rejected", async () => {

    const previous = process.env.NODE_ENV;

    const db = makeConnection();

    try {

        process.env.NODE_ENV = "production";

        await assert.rejects(

            recordModerationAction(

                db,

                makeInput()

            ),

            {

                code: "MODERATION_ENVIRONMENT_RESTRICTED"

            }

        );

        assert.equal(db.calls.length, 0);

    } finally {

        if (previous === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = previous;

        }

    }

});