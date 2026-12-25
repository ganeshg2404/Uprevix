"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {

    AdminUserStatusValidationError,

    isPlainObject,

    parseStatusUserId,

    validateStatusContentType,

    validateStatusQuery,

    validateStatusBody,

    validateStatusRequest,

    createStatusValidationMiddleware,

    validateSuspendUser,

    validateRestoreUser

} = require(
    "../middleware/adminUserStatusValidation"
);

// ========================================
// TEST FIXTURES
// ========================================

function makeRequest(overrides = {}) {

    return {

        params: {
            id: "1"
        },

        query: {},

        headers: {
            "content-type": "application/json"
        },

        body: {

            reason: "test_moderation",

            confirm: true

        },

        ...overrides

    };

}

function expectInvalid(callback, field) {

    assert.throws(

        callback,

        error =>

            error instanceof
                AdminUserStatusValidationError &&

            error.statusCode === 400 &&

            error.field === field

    );

}

// ========================================
// PLAIN OBJECT TESTS
// ========================================

test("Plain objects accepted", () => {

    assert.equal(isPlainObject({}), true);

    assert.equal(
        isPlainObject(Object.create(null)),
        true
    );

});

test("Non-plain objects rejected", () => {

    for (const value of [

        null,
        undefined,
        [],
        "",
        1,
        true,
        new Date(),
        new Map()

    ]) {

        assert.equal(
            isPlainObject(value),
            false
        );

    }

});

// ========================================
// USER ID TESTS
// ========================================

test("Valid user IDs accepted", () => {

    assert.equal(parseStatusUserId("1"), 1);

    assert.equal(parseStatusUserId("100"), 100);

    assert.equal(
        parseStatusUserId("4294967295"),
        4294967295
    );

});

const invalidIds = [

    "0",
    "-1",
    "01",
    "1.5",
    "1e2",
    "+1",
    " 1",
    "1 ",
    "1\n",
    "1\r",
    "1\t",
    "4294967296",
    "999999999999999999999",
    "",
    "abc",
    "1 OR 1=1",
    "1; DROP TABLE users",
    null,
    undefined,
    1,
    true,
    {},
    [],
    ["1", "2"]

];

invalidIds.forEach((value, index) => {

    test("Invalid user ID " + index, () => {

        expectInvalid(

            () => parseStatusUserId(value),

            "id"

        );

    });

});

// ========================================
// CONTENT TYPE TESTS
// ========================================

test("JSON content type accepted", () => {

    assert.equal(

        validateStatusContentType(
            makeRequest()
        ),

        true

    );

});

test("JSON with charset accepted", () => {

    assert.equal(

        validateStatusContentType({

            headers: {

                "content-type":
                    "application/json; charset=utf-8"

            }

        }),

        true

    );

});

const invalidContentTypes = [

    undefined,
    null,
    "",
    "text/plain",
    "text/html",
    "application/xml",
    "multipart/form-data",
    "application/x-www-form-urlencoded",
    ["application/json"],
    123

];

invalidContentTypes.forEach((value, index) => {

    test("Invalid content type " + index, () => {

        expectInvalid(

            () => validateStatusContentType({

                headers: {

                    "content-type": value

                }

            }),

            "contentType"

        );

    });

});

// ========================================
// QUERY TESTS
// ========================================

test("Empty query accepted", () => {

    assert.equal(
        validateStatusQuery({}),
        true
    );

    assert.equal(

        validateStatusQuery(
            Object.create(null)
        ),

        true

    );

});

const invalidQueries = [

    { action: "restore" },
    { userId: "2" },
    { confirm: "true" },
    { reason: "test_moderation" },
    { role: "admin" },
    { id: ["1", "2"] },
    null,
    undefined,
    []

];

invalidQueries.forEach((value, index) => {

    test("Invalid query " + index, () => {

        expectInvalid(

            () => validateStatusQuery(value),

            "query"

        );

    });

});

// ========================================
// BODY VALIDATION TESTS
// ========================================

test("Valid suspension body", () => {

    assert.deepEqual(

        validateStatusBody("suspend", {

            reason: "harassment",

            confirm: true

        }),

        {

            reason: "harassment",

            confirm: true

        }

    );

});

test("Valid restoration body", () => {

    assert.deepEqual(

        validateStatusBody("restore", {

            reason: "review_completed",

            confirm: true

        }),

        {

            reason: "review_completed",

            confirm: true

        }

    );

});

const invalidBodies = [

    null,
    undefined,
    [],
    "",
    true,
    1,
    {},
    { reason: "test_moderation" },
    { confirm: true },

    {

        reason: "test_moderation",
        confirm: true,
        role: "admin"

    },

    {

        reason: "test_moderation",
        confirm: true,
        status: "deleted"

    },

    {

        reason: "test_moderation",
        confirm: true,
        userId: 2

    },

    {

        reason: "test_moderation",
        confirm: true,
        password_hash: "private"

    },

    {

        reason: "test_moderation",
        confirm: true,
        action: "restore"

    },

    JSON.parse(
        '{"reason":"test_moderation",' +
        '"confirm":true,"__proto__":{}}'
    )

];

invalidBodies.forEach((value, index) => {

    test("Invalid request body " + index, () => {

        expectInvalid(

            () => validateStatusBody(
                "suspend",
                value
            ),

            "body"

        );

    });

});

// ========================================
// REASON VALIDATION TESTS
// ========================================

const invalidReasons = [

    null,
    undefined,
    "",
    "unknown",
    "TEST_MODERATION",
    " test_moderation ",
    "appeal_approved",
    true,
    123,
    {},
    ["test_moderation"]

];

invalidReasons.forEach((value, index) => {

    test("Invalid reason " + index, () => {

        expectInvalid(

            () => validateStatusBody(
                "suspend",
                {

                    reason: value,

                    confirm: true

                }
            ),

            "reason"

        );

    });

});

test("Suspension-only reason rejected for restore", () => {

    expectInvalid(

        () => validateStatusBody("restore", {

            reason: "harassment",

            confirm: true

        }),

        "reason"

    );

});

// ========================================
// CONFIRMATION TESTS
// ========================================

const invalidConfirmations = [

    false,
    null,
    undefined,
    "true",
    "false",
    1,
    0,
    {},
    []

];

invalidConfirmations.forEach((value, index) => {

    test("Invalid confirmation " + index, () => {

        expectInvalid(

            () => validateStatusBody(
                "suspend",
                {

                    reason: "test_moderation",

                    confirm: value

                }
            ),

            "confirm"

        );

    });

});

// ========================================
// COMPLETE REQUEST TESTS
// ========================================

test("Complete suspension request normalized", () => {

    const result = validateStatusRequest(

        makeRequest(),

        "suspend"

    );

    assert.deepEqual(result, {

        userId: 1,

        action: "suspend",

        reason: "test_moderation",

        confirm: true

    });

    assert.ok(Object.isFrozen(result));

});

test("Complete restoration request normalized", () => {

    const result = validateStatusRequest(

        makeRequest({

            body: {

                reason: "review_completed",

                confirm: true

            }

        }),

        "restore"

    );

    assert.equal(result.userId, 1);

    assert.equal(result.action, "restore");

    assert.equal(
        result.reason,
        "review_completed"
    );

});

test("Invalid action rejected", () => {

    expectInvalid(

        () => validateStatusRequest(
            makeRequest(),
            "delete"
        ),

        "action"

    );

});

test("Missing request rejected", () => {

    expectInvalid(

        () => validateStatusRequest(
            null,
            "suspend"
        ),

        "request"

    );

});

test("Missing route ID rejected", () => {

    expectInvalid(

        () => validateStatusRequest(

            makeRequest({
                params: {}
            }),

            "suspend"

        ),

        "id"

    );

});

test("Original request body preserved", () => {

    const req = makeRequest();

    const before = JSON.stringify(req);

    validateStatusRequest(req, "suspend");

    assert.equal(
        JSON.stringify(req),
        before
    );

});

// ========================================
// MOCK HTTP MIDDLEWARE
// ========================================

function runMiddleware(middleware, req) {

    const result = {

        status: 200,

        body: null,

        nextCalls: 0,

        nextError: null

    };

    const res = {

        status(code) {

            result.status = code;

            return this;

        },

        json(body) {

            result.body = body;

            return this;

        }

    };

    middleware(req, res, error => {

        result.nextCalls++;

        result.nextError = error || null;

    });

    return result;

}

test("Valid suspension reaches next middleware", () => {

    const req = makeRequest();

    const result = runMiddleware(
        validateSuspendUser,
        req
    );

    assert.equal(result.nextCalls, 1);

    assert.equal(result.nextError, null);

    assert.equal(
        req.validatedUserStatus.action,
        "suspend"
    );

});

test("Valid restoration reaches next middleware", () => {

    const req = makeRequest();

    const result = runMiddleware(
        validateRestoreUser,
        req
    );

    assert.equal(result.nextCalls, 1);

    assert.equal(
        req.validatedUserStatus.action,
        "restore"
    );

});

test("Invalid request returns safe HTTP 400", () => {

    const req = makeRequest({

        params: {
            id: "invalid"
        }

    });

    const result = runMiddleware(
        validateSuspendUser,
        req
    );

    assert.equal(result.status, 400);

    assert.equal(result.nextCalls, 0);

    assert.deepEqual(result.body, {

        success: false,

        message:
            "Invalid account status request",

        field: "id"

    });

    assert.equal(

        Object.hasOwn(
            req,
            "validatedUserStatus"
        ),

        false

    );

});

test("Unconfirmed request returns HTTP 400", () => {

    const result = runMiddleware(

        validateSuspendUser,

        makeRequest({

            body: {

                reason: "test_moderation",

                confirm: false

            }

        })

    );

    assert.equal(result.status, 400);

    assert.equal(result.body.field, "confirm");

    assert.equal(result.nextCalls, 0);

});

test("Private input not echoed in error response", () => {

    const result = runMiddleware(

        validateSuspendUser,

        makeRequest({

            body: {

                reason: "private-test-value",

                confirm: true

            }

        })

    );

    assert.equal(result.status, 400);

    assert.equal(

        JSON.stringify(result.body).includes(
            "private-test-value"
        ),

        false

    );

});

test("Invalid middleware action rejected", () => {

    assert.throws(

        () => createStatusValidationMiddleware(
            "delete"
        ),

        TypeError

    );

});

test("Unexpected errors passed to error handler", () => {

    const req = makeRequest();

    Object.defineProperty(req, "body", {

        get() {

            throw new Error("Simulated failure");

        }

    });

    const result = runMiddleware(
        validateSuspendUser,
        req
    );

    assert.equal(result.nextCalls, 1);

    assert.ok(result.nextError instanceof Error);

    assert.equal(result.body, null);

});