"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {

    USER_STATUS_ACTIONS,
    MANAGEABLE_USER_STATUSES,
    SUSPENSION_REASONS,
    RESTORATION_REASONS,

    isValidStatusUserId,
    isValidStatusAction,
    isValidStatusReason,
    isEligibleStatusTarget,
    getStatusTransition,
    canManageUserStatus,
    buildStatusResult

} = require("../utils/adminUserStatusHelpers");

// ========================================
// FICTIONAL TEST FIXTURES
// ========================================

const target = {

    id: 1,

    email: DEMO_USER_EMAILS[0],

    role: "user",

    status: "active"

};

const admin = {

    id: 100,

    email: "admin-demo@example.com",

    role: "admin",

    status: "active"

};

function makeRequest(user = admin) {

    return {

        user,

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {}

    };

}

// ========================================
// CONSTANT TESTS
// ========================================

test("Action constants are immutable", () => {

    assert.ok(Object.isFrozen(USER_STATUS_ACTIONS));

    assert.deepEqual(
        USER_STATUS_ACTIONS,
        ["suspend", "restore"]
    );

});

test("Manageable status constants are immutable", () => {

    assert.ok(
        Object.isFrozen(MANAGEABLE_USER_STATUSES)
    );

    assert.deepEqual(
        MANAGEABLE_USER_STATUSES,
        ["active", "suspended"]
    );

});

test("Reason constants are immutable", () => {

    assert.ok(Object.isFrozen(SUSPENSION_REASONS));

    assert.ok(Object.isFrozen(RESTORATION_REASONS));

});

// ========================================
// USER ID TESTS
// ========================================

test("Valid numeric user IDs accepted", () => {

    for (const value of [

        1, 2, 100, 4294967295

    ]) {

        assert.equal(
            isValidStatusUserId(value),
            true
        );

    }

});

const invalidIds = [

    0,
    -1,
    1.5,
    4294967296,
    Number.MAX_SAFE_INTEGER,
    NaN,
    Infinity,
    "1",
    "",
    null,
    undefined,
    true,
    false,
    {},
    [],
    1n

];

invalidIds.forEach((value, index) => {

    test("Invalid user ID " + index, () => {

        assert.equal(
            isValidStatusUserId(value),
            false
        );

    });

});

// ========================================
// ACTION TESTS
// ========================================

test("Suspend action accepted", () => {

    assert.equal(
        isValidStatusAction("suspend"),
        true
    );

});

test("Restore action accepted", () => {

    assert.equal(
        isValidStatusAction("restore"),
        true
    );

});

test("Invalid actions rejected", () => {

    for (const value of [

        "delete",
        "activate",
        "SUSPEND",
        " suspend ",
        "",
        null,
        undefined,
        {},
        true

    ]) {

        assert.equal(
            isValidStatusAction(value),
            false
        );

    }

});

// ========================================
// REASON TESTS
// ========================================

test("All suspension reasons accepted", () => {

    for (const reason of SUSPENSION_REASONS) {

        assert.equal(
            isValidStatusReason("suspend", reason),
            true
        );

    }

});

test("All restoration reasons accepted", () => {

    for (const reason of RESTORATION_REASONS) {

        assert.equal(
            isValidStatusReason("restore", reason),
            true
        );

    }

});

test("Cross-action reasons rejected", () => {

    assert.equal(

        isValidStatusReason(
            "restore",
            "harassment"
        ),

        false

    );

    assert.equal(

        isValidStatusReason(
            "suspend",
            "appeal_approved"
        ),

        false

    );

});

test("Malformed reasons rejected", () => {

    for (const reason of [

        "",
        null,
        undefined,
        true,
        123,
        {},
        [],
        "unknown",
        " test_moderation ",
        "TEST_MODERATION"

    ]) {

        assert.equal(

            isValidStatusReason(
                "suspend",
                reason
            ),

            false

        );

    }

});

test("Invalid action cannot accept reason", () => {

    assert.equal(

        isValidStatusReason(
            "delete",
            "test_moderation"
        ),

        false

    );

});

// ========================================
// TARGET ELIGIBILITY TESTS
// ========================================

test("Active demo user eligible", () => {

    assert.equal(
        isEligibleStatusTarget(target),
        true
    );

});

test("Suspended demo user eligible", () => {

    assert.equal(

        isEligibleStatusTarget({

            ...target,

            status: "suspended"

        }),

        true

    );

});

test("All five fictional accounts eligible", () => {

    assert.equal(DEMO_USER_EMAILS.length, 5);

    for (const email of DEMO_USER_EMAILS) {

        assert.equal(

            isEligibleStatusTarget({

                ...target,

                email

            }),

            true

        );

    }

});

const invalidTargets = [

    null,

    undefined,

    [],

    {},

    { ...target, id: "1" },

    { ...target, id: 0 },

    { ...target, role: "admin" },

    { ...target, role: null },

    { ...target, role: "unknown" },

    { ...target, status: "deleted" },

    { ...target, status: null },

    { ...target, status: undefined },

    { ...target, status: "" },

    { ...target, status: "unknown" },

    { ...target, email: null },

    { ...target, email: "unknown@example.com" }

];

invalidTargets.forEach((value, index) => {

    test("Invalid target " + index, () => {

        assert.equal(
            isEligibleStatusTarget(value),
            false
        );

    });

});

// ========================================
// TRANSITION TESTS
// ========================================

test("Active account suspension", () => {

    assert.deepEqual(

        getStatusTransition("active", "suspend"),

        {

            previousStatus: "active",

            newStatus: "suspended",

            changed: true

        }

    );

});

test("Suspended account restoration", () => {

    assert.deepEqual(

        getStatusTransition("suspended", "restore"),

        {

            previousStatus: "suspended",

            newStatus: "active",

            changed: true

        }

    );

});

test("Duplicate suspension is idempotent", () => {

    assert.deepEqual(

        getStatusTransition("suspended", "suspend"),

        {

            previousStatus: "suspended",

            newStatus: "suspended",

            changed: false

        }

    );

});

test("Duplicate restoration is idempotent", () => {

    assert.deepEqual(

        getStatusTransition("active", "restore"),

        {

            previousStatus: "active",

            newStatus: "active",

            changed: false

        }

    );

});

test("Invalid status transitions rejected", () => {

    for (const status of [

        "deleted",
        null,
        undefined,
        "",
        "unknown",
        true

    ]) {

        for (const action of USER_STATUS_ACTIONS) {

            assert.throws(

                () => getStatusTransition(
                    status,
                    action
                ),

                TypeError

            );

        }

    }

});

test("Invalid transition action rejected", () => {

    assert.throws(

        () => getStatusTransition(
            "active",
            "delete"
        ),

        TypeError

    );

});

// ========================================
// AUTHORIZATION TESTS
// ========================================

test("Authorized mock admin accepted", () => {

    assert.equal(

        canManageUserStatus(
            makeRequest(),
            target
        ),

        true

    );

});

test("Anonymous request rejected", () => {

    assert.equal(

        canManageUserStatus(
            makeRequest(null),
            target
        ),

        false

    );

});

test("Normal user rejected", () => {

    assert.equal(

        canManageUserStatus(
            makeRequest(target),
            target
        ),

        false

    );

});

test("Suspended admin rejected", () => {

    assert.equal(

        canManageUserStatus(

            makeRequest({

                ...admin,

                status: "suspended"

            }),

            target

        ),

        false

    );

});

test("Non-designated admin rejected", () => {

    assert.equal(

        canManageUserStatus(

            makeRequest({

                ...admin,

                email: "other@example.com"

            }),

            target

        ),

        false

    );

});

test("Admin target rejected", () => {

    assert.equal(

        canManageUserStatus(
            makeRequest(),
            admin
        ),

        false

    );

});

test("Self modification rejected", () => {

    assert.equal(

        canManageUserStatus(

            makeRequest(),

            {

                ...target,

                id: admin.id

            }

        ),

        false

    );

});

test("Remote request rejected", () => {

    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.1";

    assert.equal(

        canManageUserStatus(req, target),

        false

    );

});

test("Cross-site request rejected", () => {

    const req = makeRequest();

    req.headers["sec-fetch-site"] = "cross-site";

    assert.equal(

        canManageUserStatus(req, target),

        false

    );

});

test("Untrusted origin rejected", () => {

    const req = makeRequest();

    req.headers.origin = "https://untrusted.example";

    assert.equal(

        canManageUserStatus(req, target),

        false

    );

});

test("Deleted target rejected", () => {

    assert.equal(

        canManageUserStatus(

            makeRequest(),

            {

                ...target,

                status: "deleted"

            }

        ),

        false

    );

});

test("Production environment rejected", () => {

    const previous = process.env.NODE_ENV;

    try {

        process.env.NODE_ENV = "production";

        assert.equal(

            canManageUserStatus(
                makeRequest(),
                target
            ),

            false

        );

    } finally {

        if (previous === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = previous;

        }

    }

});

// ========================================
// SAFE RESPONSE TESTS
// ========================================

test("Safe suspension response", () => {

    const result = buildStatusResult(

        1,

        "suspend",

        "test_moderation",

        getStatusTransition(
            "active",
            "suspend"
        )

    );

    assert.deepEqual(result, {

        userId: 1,

        action: "suspend",

        reason: "test_moderation",

        previousStatus: "active",

        newStatus: "suspended",

        changed: true

    });

});

test("Safe restoration response", () => {

    const result = buildStatusResult(

        1,

        "restore",

        "review_completed",

        getStatusTransition(
            "suspended",
            "restore"
        )

    );

    assert.equal(result.newStatus, "active");

    assert.equal(result.changed, true);

});

test("Private fields excluded from response", () => {

    const result = buildStatusResult(

        1,

        "suspend",

        "test_moderation",

        {

            ...getStatusTransition(
                "active",
                "suspend"
            ),

            email: "private@example.com",

            password_hash: "private",

            token: "private",

            internalNotes: "private"

        }

    );

    assert.equal(Object.keys(result).length, 6);

    for (const field of [

        "email",

        "password_hash",

        "token",

        "internalNotes"

    ]) {

        assert.equal(
            Object.hasOwn(result, field),
            false
        );

    }

});

test("Inconsistent new status rejected", () => {

    assert.throws(

        () => buildStatusResult(

            1,

            "suspend",

            "test_moderation",

            {

                previousStatus: "active",

                newStatus: "active",

                changed: true

            }

        ),

        TypeError

    );

});

test("Inconsistent changed flag rejected", () => {

    assert.throws(

        () => buildStatusResult(

            1,

            "suspend",

            "test_moderation",

            {

                previousStatus: "active",

                newStatus: "suspended",

                changed: false

            }

        ),

        TypeError

    );

});

test("Invalid response inputs rejected", () => {

    const transition = getStatusTransition(
        "active",
        "suspend"
    );

    assert.throws(

        () => buildStatusResult(
            0,
            "suspend",
            "test_moderation",
            transition
        ),

        TypeError

    );

    assert.throws(

        () => buildStatusResult(
            1,
            "suspend",
            "unknown",
            transition
        ),

        TypeError

    );

    assert.throws(

        () => buildStatusResult(
            1,
            "suspend",
            "test_moderation",
            null
        ),

        TypeError

    );

});

test("Duplicate action response reports no change", () => {

    const result = buildStatusResult(

        1,

        "suspend",

        "test_moderation",

        getStatusTransition(
            "suspended",
            "suspend"
        )

    );

    assert.equal(result.changed, false);

});