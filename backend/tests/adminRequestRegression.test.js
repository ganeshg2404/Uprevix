"use strict";

const {
    test,
    before,
    after,
    afterEach
} = require("node:test");

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");

require("dotenv").config();

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

process.env.JWT_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_EXPIRES_IN = "1h";

const { pool } = require("../config/db");

const originalMethods = {
    execute: pool.execute,
    query: pool.query,
    getConnection: pool.getConnection
};

let databaseCalls = 0;
let server;
let baseURL;

// ========================================
// BLOCK DATABASE ACCESS IN TEST PROCESS
// ========================================

function rejectDatabaseAccess() {

    databaseCalls++;

    throw new Error(
        "Database access is disabled in this test"
    );
}

pool.execute = rejectDatabaseAccess;

pool.query = rejectDatabaseAccess;

pool.getConnection = rejectDatabaseAccess;

// Import actual Uprevix application.

const app = require("../app");

assert.equal(typeof app, "function");

const BODY_LIMIT = 100 * 1024;

const VALID_BODY = JSON.stringify({
    reason: "test_moderation",
    confirm: true
});

const TEST_PATH =
    "/api/admin/users/102/suspend";

// ========================================
// ACTUAL APPLICATION HTTP SERVER
// ========================================

before(async () => {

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

afterEach(() => {

    assert.equal(
        databaseCalls,
        0,
        "Unexpected database access"
    );
});

after(async () => {

    try {

        if (server?.listening) {

            await new Promise(resolve => {

                server.close(resolve);

                server.closeAllConnections?.();
            });
        }

    } finally {

        pool.execute = originalMethods.execute;

        pool.query = originalMethods.query;

        pool.getConnection =
            originalMethods.getConnection;

        await pool.end();
    }
});

// ========================================
// HTTP REQUEST HELPER
// ========================================

async function request(options = {}) {

    const {
        path = TEST_PATH,
        method = "PATCH",
        body,
        contentType = "application/json",
        extraHeaders = {}
    } = options;

    const headers = {
        ...extraHeaders
    };

    if (contentType !== null) {

        headers["Content-Type"] = contentType;
    }

    const response = await fetch(
        baseURL + path,
        {
            method,
            headers,
            body,

            signal: AbortSignal.timeout(5000)
        }
    );

    const rawBody = await response.text();

    assert.match(
        response.headers.get("content-type") || "",
        /application\/json/i
    );

    return {

        status: response.status,

        body: JSON.parse(rawBody),

        rawBody,

        headers: response.headers
    };
}

function assertError(result, status, message) {

    assert.equal(result.status, status);

    assert.deepEqual(result.body, {
        success: false,
        message
    });
}

function assertUnauthenticated(result) {

    assert.equal(result.status, 401);

    assert.equal(
        result.body.success,
        false
    );

    assert.equal(
        Object.hasOwn(result.body, "data"),
        false
    );
}

function paddedJSON(size) {

    const remaining =
        size - Buffer.byteLength(VALID_BODY);

    assert.ok(remaining >= 0);

    return VALID_BODY + " ".repeat(remaining);
}

function paddedForm(size) {

    const prefix = "value=";

    return prefix + "a".repeat(
        size - Buffer.byteLength(prefix)
    );
}

// ========================================
// APPLICATION BASELINE
// ========================================

test("01 - Actual application imported successfully", () => {

    assert.equal(typeof app, "function");
});

test("02 - Actual home API responds successfully",
async () => {

    const result = await request({
        path: "/",
        method: "GET"
    });

    assert.equal(result.status, 200);
});

test("03 - Application technology header disabled",
async () => {

    const result = await request({
        path: "/",
        method: "GET"
    });

    assert.equal(
        result.headers.get("x-powered-by"),
        null
    );
});

test("04 - Unknown application route returns safe 404",
async () => {

    const result = await request({
        path: "/api/test-route-not-found",
        method: "GET"
    });

    assertError(
        result,
        404,
        "API route not found"
    );
});

// ========================================
// ACTUAL JSON PARSER VERIFICATION
// ========================================

test("05 - Incomplete JSON returns actual 400 response",
async () => {

    const result = await request({
        body: '{"reason":'
    });

    assertError(
        result,
        400,
        "Invalid request"
    );
});

test("06 - Invalid JSON syntax returns 400",
async () => {

    const result = await request({
        body: "{reason:test}"
    });

    assertError(
        result,
        400,
        "Invalid request"
    );
});

test("07 - JSON trailing comma returns 400",
async () => {

    const result = await request({
        body: '{"reason":"test_moderation","confirm":true,}'
    });

    assertError(
        result,
        400,
        "Invalid request"
    );
});

test("08 - Multiple JSON documents rejected",
async () => {

    const result = await request({
        body: VALID_BODY + "{}"
    });

    assertError(
        result,
        400,
        "Invalid request"
    );
});

test("09 - JSON primitive rejected by strict parser",
async () => {

    const result = await request({
        body: "123"
    });

    assertError(
        result,
        400,
        "Invalid request"
    );
});

test("10 - Malformed restoration request rejected",
async () => {

    const result = await request({
        path: "/api/admin/users/102/restore",
        body: "{"
    });

    assertError(
        result,
        400,
        "Invalid request"
    );
});

// ========================================
// ACTUAL 100 KB JSON LIMIT
// ========================================

test("11 - JSON below limit reaches authentication",
async () => {

    const result = await request({
        body: paddedJSON(BODY_LIMIT - 1)
    });

    assertUnauthenticated(result);
});

test("12 - JSON at limit reaches authentication",
async () => {

    const result = await request({
        body: paddedJSON(BODY_LIMIT)
    });

    assertUnauthenticated(result);
});

test("13 - JSON above limit returns actual 413",
async () => {

    const result = await request({
        body: paddedJSON(BODY_LIMIT + 1)
    });

    assertError(
        result,
        413,
        "Request too large"
    );
});

// ========================================
// ACTUAL FORM BODY LIMIT
// ========================================

test("14 - Form below limit reaches authentication",
async () => {

    const result = await request({
        contentType:
            "application/x-www-form-urlencoded",

        body: paddedForm(BODY_LIMIT - 1)
    });

    assertUnauthenticated(result);
});

test("15 - Form at limit reaches authentication",
async () => {

    const result = await request({
        contentType:
            "application/x-www-form-urlencoded",

        body: paddedForm(BODY_LIMIT)
    });

    assertUnauthenticated(result);
});

test("16 - Form above limit returns actual 413",
async () => {

    const result = await request({
        contentType:
            "application/x-www-form-urlencoded",

        body: paddedForm(BODY_LIMIT + 1)
    });

    assertError(
        result,
        413,
        "Request too large"
    );
});

// ========================================
// ACTUAL ADMIN SECURITY
// ========================================

test("17 - Valid unauthenticated admin request denied",
async () => {

    const result = await request({
        body: VALID_BODY
    });

    assertUnauthenticated(result);
});

test("18 - Unapproved origin denied",
async () => {

    const result = await request({

        body: VALID_BODY,

        extraHeaders: {
            Origin: "https://example.com"
        }
    });

    assert.equal(result.status, 403);

    assert.equal(result.body.success, false);
});

test("19 - Cross-site request denied",
async () => {

    const result = await request({

        body: VALID_BODY,

        extraHeaders: {
            "Sec-Fetch-Site": "cross-site"
        }
    });

    assert.equal(result.status, 403);

    assert.equal(result.body.success, false);
});

test("20 - Authentication failure prevents caching",
async () => {

    const result = await request({
        body: VALID_BODY
    });

    assertUnauthenticated(result);

    assert.match(
        result.headers.get("cache-control") || "",
        /no-store/i
    );
});

// ========================================
// SAFE ERRORS AND SERVER RECOVERY
// ========================================

test("21 - Parser error does not expose request content",
async () => {

    const result = await request({
        body: '{"reason":"PRIVATE_TEST_MARKER"'
    });

    assertError(
        result,
        400,
        "Invalid request"
    );

    assert.doesNotMatch(
        result.rawBody,
        /PRIVATE_TEST_MARKER|SyntaxError|stack/
    );
});

test("22 - Oversized error exposes no internal details",
async () => {

    const result = await request({
        body: paddedJSON(BODY_LIMIT + 1)
    });

    assertError(
        result,
        413,
        "Request too large"
    );
});

test("23 - Application recovers after malformed JSON",
async () => {

    const rejected = await request({
        body: "{"
    });

    assert.equal(rejected.status, 400);

    const recovered = await request({
        path: "/",
        method: "GET"
    });

    assert.equal(recovered.status, 200);
});

test("24 - Application recovers after oversized request",
async () => {

    const rejected = await request({
        body: paddedJSON(BODY_LIMIT + 1)
    });

    assert.equal(rejected.status, 413);

    const recovered = await request({
        body: VALID_BODY
    });

    assertUnauthenticated(recovered);
});

test("25 - Actual parser ordering is recorded",
async () => {

    const result = await request({

        body: "{",

        extraHeaders: {
            Origin: "https://example.com"
        }
    });

    // Current app.js parses JSON before
    // entering the administrator router.

    assertError(
        result,
        400,
        "Invalid request"
    );
});

test("26 - No database operations executed", () => {

    assert.equal(databaseCalls, 0);
});