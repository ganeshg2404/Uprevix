"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

const {
    AdminUserStatusValidationError,
    parseStatusUserId,
    validateStatusBody,
    validateStatusRequest,
    createStatusValidationMiddleware,
    validateSuspendUser,
    validateRestoreUser
} = require("../middleware/adminUserStatusValidation");

const {
    validateSuspensionInput,
    validateRestorationInput
} = require("../services/adminUserStatusService");

const MAX_ID = 4294967295;

// ========================================
// FICTIONAL REQUEST HELPERS
// ========================================

function validBody() {

    return {
        reason: "test_moderation",
        confirm: true
    };
}

function validRequest(overrides = {}) {

    return {
        headers: {
            "content-type": "application/json"
        },

        params: {
            id: "102"
        },

        query: {},

        body: validBody(),

        ...overrides
    };
}

function validInput(action = "suspend") {

    return {
        userId: 102,
        action,
        reason: "test_moderation",
        confirm: true
    };
}

function assertValidationError(callback) {

    assert.throws(
        callback,
        AdminUserStatusValidationError
    );
}

function assertServiceError(callback) {

    assert.throws(
        callback,
        error => error.statusCode === 400
    );
}

// ========================================
// USER ID VALIDATION
// ========================================

test("01 - Valid user ID accepted", () => {

    assert.equal(
        parseStatusUserId("102"),
        102
    );
});

test("02 - Minimum user ID accepted", () => {

    assert.equal(
        parseStatusUserId("1"),
        1
    );
});

test("03 - Maximum user ID accepted", () => {

    assert.equal(
        parseStatusUserId(String(MAX_ID)),
        MAX_ID
    );
});

test("04 - Zero and negative IDs rejected", () => {

    for (const id of ["0", "-1", "-102"]) {

        assertValidationError(
            () => parseStatusUserId(id)
        );
    }
});

test("05 - Decimal IDs rejected", () => {

    for (const id of ["1.5", "102.0"]) {

        assertValidationError(
            () => parseStatusUserId(id)
        );
    }
});

test("06 - Noncanonical IDs rejected", () => {

    for (const id of [
        "001",
        " 102",
        "102 ",
        "+102",
        "1e2"
    ]) {

        assertValidationError(
            () => parseStatusUserId(id)
        );
    }
});

test("07 - Out of range IDs rejected", () => {

    for (const id of [
        "4294967296",
        "9007199254740992"
    ]) {

        assertValidationError(
            () => parseStatusUserId(id)
        );
    }
});

test("08 - Invalid ID types rejected", () => {

    for (const id of [
        undefined,
        null,
        true,
        {},
        [],
        ""
    ]) {

        assertValidationError(
            () => parseStatusUserId(id)
        );
    }
});

// ========================================
// REQUEST BODY VALIDATION
// ========================================

test("09 - Valid suspension body accepted", () => {

    assert.deepEqual(
        validateStatusBody(
            "suspend",
            validBody()
        ),
        validBody()
    );
});

test("10 - Valid restoration body accepted", () => {

    assert.deepEqual(
        validateStatusBody(
            "restore",
            validBody()
        ),
        validBody()
    );
});

test("11 - Unsupported action rejected", () => {

    for (const action of [
        "",
        "delete",
        "SUSPEND",
        null,
        undefined
    ]) {

        assertValidationError(
            () => validateStatusBody(
                action,
                validBody()
            )
        );
    }
});

test("12 - Missing body rejected", () => {

    for (const body of [
        undefined,
        null,
        "",
        true,
        123
    ]) {

        assertValidationError(
            () => validateStatusBody(
                "suspend",
                body
            )
        );
    }
});

test("13 - Array body rejected", () => {

    assertValidationError(
        () => validateStatusBody(
            "suspend",
            [validBody()]
        )
    );
});

test("14 - Empty body rejected", () => {

    assertValidationError(
        () => validateStatusBody(
            "suspend",
            {}
        )
    );
});

test("15 - Missing reason rejected", () => {

    assertValidationError(
        () => validateStatusBody(
            "suspend",
            { confirm: true }
        )
    );
});

test("16 - Missing confirmation rejected", () => {

    assertValidationError(
        () => validateStatusBody(
            "suspend",
            { reason: "test_moderation" }
        )
    );
});

test("17 - Nonboolean confirmation rejected", () => {

    for (const confirm of [
        false,
        "true",
        1,
        null,
        {},
        []
    ]) {

        assertValidationError(
            () => validateStatusBody(
                "suspend",
                {
                    reason: "test_moderation",
                    confirm
                }
            )
        );
    }
});

test("18 - Unknown moderation reason rejected", () => {

    assertValidationError(
        () => validateStatusBody(
            "suspend",
            {
                reason: "unknown_reason",
                confirm: true
            }
        )
    );
});

test("19 - Invalid reason types rejected", () => {

    for (const reason of [
        null,
        123,
        true,
        {},
        [],
        ""
    ]) {

        assertValidationError(
            () => validateStatusBody(
                "restore",
                {
                    reason,
                    confirm: true
                }
            )
        );
    }
});

test("20 - Restoration-specific reason accepted", () => {

    const body = {
        reason: "review_completed",
        confirm: true
    };

    assert.deepEqual(
        validateStatusBody("restore", body),
        body
    );
});

test("21 - Restoration reason rejected for suspension", () => {

    assertValidationError(
        () => validateStatusBody(
            "suspend",
            {
                reason: "review_completed",
                confirm: true
            }
        )
    );
});

test("22 - Unexpected body fields rejected", () => {

    for (const field of [
        "role",
        "status",
        "userId",
        "action",
        "session_version"
    ]) {

        const body = {
            ...validBody(),
            [field]: "unexpected"
        };

        assertValidationError(
            () => validateStatusBody(
                "suspend",
                body
            )
        );
    }
});

// ========================================
// COMPLETE REQUEST VALIDATION
// ========================================

test("23 - Valid request produces expected input", () => {

    const result = validateStatusRequest(
        validRequest(),
        "suspend"
    );

    assert.deepEqual(
        result,
        validInput("suspend")
    );
});

test("24 - Validated request is immutable", () => {

    const result = validateStatusRequest(
        validRequest(),
        "suspend"
    );

    assert.equal(
        Object.isFrozen(result),
        true
    );

    assert.throws(() => {

        result.userId = 103;

    }, TypeError);
});

test("25 - Validated input is independent of request body", () => {

    const req = validRequest();

    const result = validateStatusRequest(
        req,
        "suspend"
    );

    req.body.reason = "changed";
    req.params.id = "103";

    assert.equal(
        result.reason,
        "test_moderation"
    );

    assert.equal(result.userId, 102);
});

test("26 - Unexpected query parameters rejected", () => {

    const req = validRequest({
        query: {
            page: "1"
        }
    });

    assertValidationError(
        () => validateStatusRequest(
            req,
            "suspend"
        )
    );
});

test("27 - Missing content type rejected", () => {

    const req = validRequest({
        headers: {}
    });

    assertValidationError(
        () => validateStatusRequest(
            req,
            "suspend"
        )
    );
});

test("28 - Unsupported content type rejected", () => {

    const req = validRequest({
        headers: {
            "content-type": "text/plain"
        }
    });

    assertValidationError(
        () => validateStatusRequest(
            req,
            "suspend"
        )
    );
});

test("29 - JSON charset parameter accepted", () => {

    const req = validRequest({
        headers: {
            "content-type":
                "application/json; charset=utf-8"
        }
    });

    assert.deepEqual(
        validateStatusRequest(req, "restore"),
        validInput("restore")
    );
});

// ========================================
// SERVICE VALIDATION
// ========================================

test("30 - Valid suspension service input accepted", () => {

    assert.deepEqual(
        validateSuspensionInput(
            validInput("suspend")
        ),
        validInput("suspend")
    );
});

test("31 - Valid restoration service input accepted", () => {

    assert.deepEqual(
        validateRestorationInput(
            validInput("restore")
        ),
        validInput("restore")
    );
});

test("32 - Service validation rejects invalid IDs", () => {

    for (const id of [
        null,
        0,
        -1,
        "102",
        1.5,
        MAX_ID + 1
    ]) {

        assertServiceError(
            () => validateSuspensionInput({
                ...validInput(),
                userId: id
            })
        );

        assertServiceError(
            () => validateRestorationInput({
                ...validInput("restore"),
                userId: id
            })
        );
    }
});

test("33 - Service rejects unexpected fields", () => {

    assertServiceError(
        () => validateSuspensionInput({
            ...validInput(),
            extra: true
        })
    );

    assertServiceError(
        () => validateRestorationInput({
            ...validInput("restore"),
            extra: true
        })
    );
});

test("34 - Service rejects mismatched actions", () => {

    assertServiceError(
        () => validateSuspensionInput(
            validInput("restore")
        )
    );

    assertServiceError(
        () => validateRestorationInput(
            validInput("suspend")
        )
    );
});

test("35 - Service requires explicit confirmation", () => {

    assertServiceError(
        () => validateSuspensionInput({
            ...validInput(),
            confirm: false
        })
    );

    assertServiceError(
        () => validateRestorationInput({
            ...validInput("restore"),
            confirm: "true"
        })
    );
});

test("36 - Service validated inputs are immutable", () => {

    const suspension = validateSuspensionInput(
        validInput()
    );

    const restoration = validateRestorationInput(
        validInput("restore")
    );

    assert.ok(Object.isFrozen(suspension));

    assert.ok(Object.isFrozen(restoration));
});

// ========================================
// MIDDLEWARE RESPONSE VERIFICATION
// ========================================

function executeMiddleware(middleware, req) {

    const result = {
        status: null,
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

test("37 - Valid suspension middleware calls next", () => {

    const req = validRequest();

    const result = executeMiddleware(
        validateSuspendUser,
        req
    );

    assert.equal(result.nextCalls, 1);

    assert.equal(result.nextError, null);

    assert.equal(result.status, null);

    assert.deepEqual(
        req.validatedUserStatus,
        validInput("suspend")
    );
});

test("38 - Valid restoration middleware calls next", () => {

    const req = validRequest();

    const result = executeMiddleware(
        validateRestoreUser,
        req
    );

    assert.equal(result.nextCalls, 1);

    assert.equal(result.nextError, null);

    assert.deepEqual(
        req.validatedUserStatus,
        validInput("restore")
    );
});

test("39 - Invalid middleware request stops processing", () => {

    const req = validRequest({
        body: {
            reason: "test_moderation",
            confirm: false
        }
    });

    const result = executeMiddleware(
        validateSuspendUser,
        req
    );

    assert.equal(result.status, 400);

    assert.equal(result.nextCalls, 0);

    assert.equal(
        req.validatedUserStatus,
        undefined
    );

    assert.deepEqual(result.body, {
        success: false,
        message: "Invalid account status request",
        field: "confirm"
    });
});

test("40 - Invalid middleware action rejected", () => {

    assert.throws(
        () => createStatusValidationMiddleware(
            "unsupported"
        ),
        TypeError
    );
});