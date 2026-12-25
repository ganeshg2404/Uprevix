"use strict";

const {
    test,
    before,
    after
} = require("node:test");

const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    validateSuspendUser,
    validateRestoreUser
} = require("../middleware/adminUserStatusValidation");

// Controlled test-only request limit.

const BODY_LIMIT = 16 * 1024;

let server;
let baseURL;
let handlerCalls = 0;

const VALID_BODY = JSON.stringify({
    reason: "test_moderation",
    confirm: true
});

// ========================================
// TEMPORARY LOCAL TEST SERVER
// ========================================

before(async () => {

    const app = express();

    app.disable("x-powered-by");

    app.use(adminSecurity);

    app.use(express.json({
        limit: BODY_LIMIT,
        strict: true
    }));

    function testHandler(req, res) {

        handlerCalls++;

        res.status(200).json({
            success: true,
            data: req.validatedUserStatus
        });
    }

    app.patch(
        "/test/users/:id/suspend",
        validateSuspendUser,
        testHandler
    );

    app.patch(
        "/test/users/:id/restore",
        validateRestoreUser,
        testHandler
    );

    // Test-only safe parser error handler.

    app.use((error, req, res, next) => {

        if (error.type === "entity.too.large") {

            return res.status(413).json({
                success: false,
                message: "Request body too large"
            });
        }

        if (error.type === "entity.parse.failed") {

            return res.status(400).json({
                success: false,
                message: "Invalid JSON request"
            });
        }

        return res.status(500).json({
            success: false,
            message: "Request unavailable"
        });
    });

    server = http.createServer(app);

    await new Promise((resolve, reject) => {

        server.once("error", reject);

        server.listen(
            0,
            "127.0.0.1",
            resolve
        );
    });

    baseURL =
        "http://127.0.0.1:" +
        server.address().port;
});

after(async () => {

    if (server?.listening) {

        await new Promise(resolve => {

            server.close(resolve);

            server.closeAllConnections?.();
        });
    }
});

// ========================================
// HTTP REQUEST HELPERS
// ========================================

async function sendRequest(options = {}) {

    const {
        body = VALID_BODY,
        contentType = "application/json",
        path = "/test/users/102/suspend",
        extraHeaders = {}
    } = options;

    const headers = {
        ...extraHeaders
    };

    if (contentType !== null) {

        headers["Content-Type"] = contentType;
    }

    const previousCalls = handlerCalls;

    const response = await fetch(
        baseURL + path,
        {
            method: "PATCH",
            headers,
            body,
            signal: AbortSignal.timeout(5000)
        }
    );

    return {
        status: response.status,
        body: await response.json(),
        calls: handlerCalls - previousCalls,
        cacheControl: response.headers.get(
            "cache-control"
        )
    };
}

function assertAccepted(result) {

    assert.equal(result.status, 200);

    assert.equal(result.body.success, true);

    assert.equal(result.calls, 1);

    assert.equal(result.body.data.userId, 102);
}

function assertRejected(result, status = 400) {

    assert.equal(result.status, status);

    assert.equal(result.body.success, false);

    assert.equal(result.calls, 0);

    assert.equal(
        Object.hasOwn(result.body, "data"),
        false
    );
}

// ========================================
// VALID REQUESTS
// ========================================

test("01 - Valid suspension JSON accepted",
async () => {

    const result = await sendRequest();

    assertAccepted(result);

    assert.equal(
        result.body.data.action,
        "suspend"
    );
});

test("02 - Valid restoration JSON accepted",
async () => {

    const result = await sendRequest({
        path: "/test/users/102/restore"
    });

    assertAccepted(result);

    assert.equal(
        result.body.data.action,
        "restore"
    );
});

test("03 - JSON charset parameter accepted",
async () => {

    const result = await sendRequest({
        contentType:
            "application/json; charset=utf-8"
    });

    assertAccepted(result);
});

// ========================================
// MALFORMED JSON
// ========================================

test("04 - Incomplete JSON rejected",
async () => {

    const result = await sendRequest({
        body: '{"reason":'
    });

    assertRejected(result);
});

test("05 - Missing closing brace rejected",
async () => {

    const result = await sendRequest({
        body: '{"reason":"test_moderation","confirm":true'
    });

    assertRejected(result);
});

test("06 - Invalid JSON syntax rejected",
async () => {

    const result = await sendRequest({
        body: "{reason:test}"
    });

    assertRejected(result);
});

test("07 - Trailing comma rejected",
async () => {

    const result = await sendRequest({
        body: '{"reason":"test_moderation","confirm":true,}'
    });

    assertRejected(result);
});

test("08 - Multiple JSON documents rejected",
async () => {

    const result = await sendRequest({
        body: VALID_BODY + "{}"
    });

    assertRejected(result);
});

test("09 - Empty body rejected",
async () => {

    const result = await sendRequest({
        body: ""
    });

    assertRejected(result);
});

test("10 - Whitespace-only body rejected",
async () => {

    const result = await sendRequest({
        body: "   "
    });

    assertRejected(result);
});

// ========================================
// INVALID JSON BODY STRUCTURES
// ========================================

test("11 - JSON null rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: "null"
        })
    );
});

test("12 - JSON string rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: JSON.stringify("test")
        })
    );
});

test("13 - JSON number rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: "123"
        })
    );
});

test("14 - JSON boolean rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: "true"
        })
    );
});

test("15 - Empty JSON array rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: "[]"
        })
    );
});

test("16 - JSON array containing object rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: "[" + VALID_BODY + "]"
        })
    );
});

test("17 - Empty JSON object rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: "{}"
        })
    );
});

// ========================================
// INVALID REQUEST FIELDS
// ========================================

test("18 - Missing confirmation rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: JSON.stringify({
                reason: "test_moderation"
            })
        })
    );
});

test("19 - String confirmation rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: JSON.stringify({
                reason: "test_moderation",
                confirm: "true"
            })
        })
    );
});

test("20 - Nested reason object rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: JSON.stringify({
                reason: {
                    value: "test_moderation"
                },
                confirm: true
            })
        })
    );
});

test("21 - Unexpected field rejected",
async () => {

    assertRejected(
        await sendRequest({
            body: JSON.stringify({
                reason: "test_moderation",
                confirm: true,
                extra: "unexpected"
            })
        })
    );
});

// ========================================
// CONTENT TYPE VALIDATION
// ========================================

test("22 - Plain text content type rejected",
async () => {

    assertRejected(
        await sendRequest({
            contentType: "text/plain"
        })
    );
});

test("23 - Form content type rejected",
async () => {

    assertRejected(
        await sendRequest({
            contentType:
                "application/x-www-form-urlencoded",

            body:
                "reason=test_moderation&confirm=true"
        })
    );
});

test("24 - Unsupported binary content type rejected",
async () => {

    assertRejected(
        await sendRequest({
            contentType:
                "application/octet-stream"
        })
    );
});

// ========================================
// CONTROLLED REQUEST SIZE BOUNDARIES
// ========================================

function paddedBody(size) {

    const remaining =
        size - Buffer.byteLength(VALID_BODY);

    assert.ok(remaining >= 0);

    return VALID_BODY + " ".repeat(remaining);
}

test("25 - Request below configured limit accepted",
async () => {

    const result = await sendRequest({
        body: paddedBody(BODY_LIMIT - 1)
    });

    assertAccepted(result);
});

test("26 - Request at configured limit accepted",
async () => {

    const result = await sendRequest({
        body: paddedBody(BODY_LIMIT)
    });

    assertAccepted(result);
});

test("27 - Request above configured limit rejected",
async () => {

    const result = await sendRequest({
        body: paddedBody(BODY_LIMIT + 1)
    });

    assertRejected(result, 413);

    assert.equal(
        result.body.message,
        "Request body too large"
    );
});

// ========================================
// SAFE ERROR RESPONSES AND RECOVERY
// ========================================

test("28 - Parser error does not expose request content",
async () => {

    const result = await sendRequest({
        body: '{"reason":"PRIVATE_TEST_MARKER"'
    });

    assertRejected(result);

    assert.deepEqual(result.body, {
        success: false,
        message: "Invalid JSON request"
    });
});

test("29 - Oversized response does not expose internals",
async () => {

    const result = await sendRequest({
        body: paddedBody(BODY_LIMIT + 1)
    });

    assertRejected(result, 413);

    assert.deepEqual(result.body, {
        success: false,
        message: "Request body too large"
    });
});

test("30 - Rejected request response prevents caching",
async () => {

    const result = await sendRequest({
        body: "{"
    });

    assertRejected(result);

    assert.match(
        result.cacheControl,
        /no-store/i
    );
});

test("31 - Valid request succeeds after malformed request",
async () => {

    assertRejected(
        await sendRequest({
            body: "{"
        })
    );

    assertAccepted(
        await sendRequest()
    );
});

test("32 - Valid request succeeds after oversized request",
async () => {

    assertRejected(
        await sendRequest({
            body: paddedBody(BODY_LIMIT + 1)
        }),
        413
    );

    assertAccepted(
        await sendRequest()
    );
});

test("33 - Invalid restoration body rejected",
async () => {

    const result = await sendRequest({
        path: "/test/users/102/restore",
        body: "{"
    });

    assertRejected(result);
});

test("34 - Cross-site malformed request rejected before parsing",
async () => {

    const result = await sendRequest({
        body: "{",

        extraHeaders: {
            Origin: "https://example.com"
        }
    });

    assertRejected(result, 403);
});