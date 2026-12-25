
"use strict";

const {
    test,
    before,
    after
} = require("node:test");

const assert = require("node:assert/strict");

const http = require("node:http");

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

// ========================================
// ACTUAL EXPRESS APPLICATION
// ========================================

const importedApp = require("../app");

const app = importedApp.app || importedApp;

assert.equal(typeof app, "function");

let server;
let baseUrl;

// ========================================
// TEMPORARY LOCAL HTTP SERVER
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

    baseUrl =
        `http://127.0.0.1:${server.address().port}`;
});

after(async () => {

    if (!server) return;

    await new Promise((resolve, reject) => {

        server.close(error => {

            if (error) {
                reject(error);
            } else {
                resolve();
            }
        });

        server.closeAllConnections?.();
    });
});

// ========================================
// HTTP REQUEST HELPER
// ========================================

async function request(path, options = {}) {

    const response = await fetch(
        `${baseUrl}${path}`,
        {
            redirect: "manual",
            signal: AbortSignal.timeout(5000),
            ...options
        }
    );

    const body = await response.text();

    return {
        status: response.status,
        headers: response.headers,
        body
    };
}

// ========================================
// PRIVATE RESPONSE FIELD DETECTION
// ========================================

const PRIVATE_FIELDS = new Set([

    "password",
    "password_hash",
    "passwordhash",
    "session_version",
    "sessionversion",
    "reset_token",
    "resettoken",
    "access_token",
    "refresh_token",
    "db_password",
    "stack",
    "sql",
    "sqlmessage",
    "sqlstate"
]);

const INTERNAL_PATTERNS = [

    /node_modules[\\/]/i,

    /node:internal[\\/]/i,

    /at\s+\S+\s+\([^\n]+:\d+:\d+\)/i,

    /ER_PARSE_ERROR/i,

    /ER_ACCESS_DENIED_ERROR/i,

    /ER_LOCK_DEADLOCK/i,

    /ER_LOCK_WAIT_TIMEOUT/i,

    /ECONNREFUSED/i,

    /\/Users\/[^/\s]+\//i,

    /\/home\/[^/\s]+\//i,

    /FICTIONAL_PRIVATE_MARKER/i,

    /\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}/
];

function inspectObject(value) {

    if (
        value === null ||
        typeof value !== "object"
    ) {
        return;
    }

    for (const [key, nested] of Object.entries(value)) {

        assert.equal(
            PRIVATE_FIELDS.has(
                key.toLowerCase()
            ),
            false,
            `Private response field: ${key}`
        );

        inspectObject(nested);
    }
}

function assertSafeResponse(result) {

    for (const pattern of INTERNAL_PATTERNS) {

        assert.equal(
            pattern.test(result.body),
            false,
            `Internal information matched ${pattern}`
        );
    }

    const contentType =
        result.headers.get("content-type") || "";

    if (contentType.includes("application/json")) {

        const parsed = JSON.parse(result.body);

        inspectObject(parsed);
    }
}

function assertNoServerError(result) {

    assert.ok(
        result.status < 500,
        `Unexpected server error: ${result.status}`
    );
}

// ========================================
// UNKNOWN ROUTE PRIVACY
// ========================================

test("01 - Unknown route returns 404",
async () => {

    const result = await request(
        "/api/__privacy_test_missing__"
    );

    assert.equal(result.status, 404);
});

test("02 - Unknown route does not expose stack traces",
async () => {

    const result = await request(
        "/api/__privacy_test_missing__"
    );

    assert.equal(result.status, 404);

    assertSafeResponse(result);
});

test("03 - Unknown route does not expose database fields",
async () => {

    const result = await request(
        "/api/__privacy_test_missing__"
    );

    assertSafeResponse(result);
});

// ========================================
// MALFORMED JSON PRIVACY
// ========================================

function malformedRequest(body) {

    return request(
        "/api/__privacy_test_missing__",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body
        }
    );
}

test("04 - Malformed JSON returns controlled 400",
async () => {

    const result = await malformedRequest(
        '{"name":'
    );

    assert.equal(result.status, 400);
});

test("05 - Malformed JSON does not expose parser stack",
async () => {

    const result = await malformedRequest(
        '{"name":'
    );

    assert.equal(result.status, 400);

    assertSafeResponse(result);
});

test("06 - Malformed JSON does not echo private input",
async () => {

    const result = await malformedRequest(
        '{"password":"FICTIONAL_PRIVATE_MARKER",'
    );

    assert.equal(result.status, 400);

    assertSafeResponse(result);
});

test("07 - Incomplete JSON array is safely rejected",
async () => {

    const result = await malformedRequest(
        '[{"value":1}'
    );

    assert.equal(result.status, 400);

    assertSafeResponse(result);
});

test("08 - Invalid JSON syntax remains controlled",
async () => {

    const result = await malformedRequest(
        '{"value":undefined}'
    );

    assert.equal(result.status, 400);

    assertSafeResponse(result);
});

// ========================================
// REQUEST SIZE ERROR PRIVACY
// ========================================

test("09 - Oversized JSON returns controlled 413",
async () => {

    const result = await request(
        "/api/__privacy_test_missing__",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                value: "x".repeat(110 * 1024)
            })
        }
    );

    assert.equal(result.status, 413);
});

test("10 - Oversized JSON does not expose internals",
async () => {

    const result = await request(
        "/api/__privacy_test_missing__",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                value: "x".repeat(110 * 1024)
            })
        }
    );

    assert.equal(result.status, 413);

    assertSafeResponse(result);
});

test("11 - Oversized form returns controlled 413",
async () => {

    const result = await request(
        "/api/__privacy_test_missing__",
        {
            method: "POST",

            headers: {
                "Content-Type":
                    "application/x-www-form-urlencoded"
            },

            body:
                "value=" + "x".repeat(110 * 1024)
        }
    );

    assert.equal(result.status, 413);

    assertSafeResponse(result);
});

// ========================================
// UNAUTHENTICATED RESPONSE PRIVACY
// ========================================

test("12 - Anonymous authentication request rejected",
async () => {

    const result = await request("/api/auth/me");

    assert.equal(result.status, 401);
});

test("13 - Anonymous response excludes private fields",
async () => {

    const result = await request("/api/auth/me");

    assert.equal(result.status, 401);

    assertSafeResponse(result);
});

test("14 - Anonymous response excludes password hashes",
async () => {

    const result = await request("/api/auth/me");

    assert.equal(result.status, 401);

    assert.equal(
        /\$2[aby]\$\d{2}\$/.test(result.body),
        false
    );
});

test("15 - Anonymous response excludes session version",
async () => {

    const result = await request("/api/auth/me");

    assert.equal(result.status, 401);

    assert.equal(
        /session_version|sessionVersion/.test(
            result.body
        ),
        false
    );
});

test("16 - Anonymous response excludes SQL errors",
async () => {

    const result = await request("/api/auth/me");

    assert.equal(result.status, 401);

    assertSafeResponse(result);
});

// ========================================
// CONCURRENT ERROR RESPONSE PRIVACY
// ========================================

test("17 - Concurrent malformed requests remain controlled",
async () => {

    const results = await Promise.all(

        Array.from(
            { length: 5 },
            () => malformedRequest('{"value":')
        )
    );

    for (const result of results) {

        assert.equal(result.status, 400);

        assertSafeResponse(result);
    }
});

test("18 - Concurrent anonymous requests remain private",
async () => {

    const results = await Promise.all(

        Array.from(
            { length: 5 },
            () => request("/api/auth/me")
        )
    );

    for (const result of results) {

        assert.equal(result.status, 401);

        assertSafeResponse(result);
    }
});

test("19 - Mixed concurrent errors preserve response privacy",
async () => {

    const results = await Promise.all([

        request("/api/auth/me"),

        malformedRequest('{"value":'),

        request("/api/__privacy_test_missing__")
    ]);

    assert.deepEqual(
        results.map(result => result.status),
        [401, 400, 404]
    );

    for (const result of results) {

        assertSafeResponse(result);
    }
});

// ========================================
// APPLICATION RECOVERY VERIFICATION
// ========================================

test("20 - Application remains responsive after malformed JSON",
async () => {

    await malformedRequest('{"value":');

    const result = await request("/");

    assertNoServerError(result);
});

test("21 - Valid JSON reaches normal routing after failure",
async () => {

    await malformedRequest('{"value":');

    const result = await request(
        "/api/__privacy_test_missing__",
        {
            method: "POST",

            headers: {
                "Content-Type": "application/json"
            },

            body: JSON.stringify({
                value: "safe"
            })
        }
    );

    assert.equal(result.status, 404);

    assertSafeResponse(result);
});

test("22 - Authentication remains protected after parser failure",
async () => {

    await malformedRequest('{"value":');

    const result = await request("/api/auth/me");

    assert.equal(result.status, 401);

    assertSafeResponse(result);
});

test("23 - Error response does not issue authentication cookie",
async () => {

    const result = await malformedRequest(
        '{"value":'
    );

    assert.equal(result.status, 400);

    assert.equal(
        result.headers.has("set-cookie"),
        false
    );
});

test("24 - Final HTTP privacy regression matrix",
async () => {

    const results = await Promise.all([

        request("/api/auth/me"),

        request("/api/__privacy_test_missing__"),

        malformedRequest('{"value":'),

        malformedRequest(
            '{"password":"FICTIONAL_PRIVATE_MARKER",'
        )
    ]);

    assert.deepEqual(
        results.map(result => result.status),
        [401, 404, 400, 400]
    );

    for (const result of results) {

        assertSafeResponse(result);

        assertNoServerError(result);
    }
});
