"use strict";

const {
    test,
    before,
    beforeEach,
    after
} = require("node:test");

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const cookieParser = require("cookie-parser");
const http = require("node:http");

require("dotenv").config();

// Temporary test-process configuration.

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

process.env.JWT_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_EXPIRES_IN = "1h";

const { pool } = require("../config/db");

const {
    COOKIE_NAME,
    generateToken
} = require("../utils/token");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const {
    requireAdmin
} = require("../middleware/requireAdmin");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

assert.equal(typeof requireAuth, "function");
assert.equal(typeof requireAdmin, "function");
assert.equal(typeof adminSecurity, "function");

const originalExecute = pool.execute;
const originalGetConnection = pool.getConnection;
const originalQuery = pool.query;

const ADMIN_ID = 101;

let server;
let baseURL;
let account;
let databaseFailure;
let databaseCalls;
let protectedCalls;
let unexpectedDatabaseOperation;

// ========================================
// RESET FICTIONAL TEST ACCOUNT
// ========================================

function resetAccount() {

    account = {

        id: ADMIN_ID,

        name: "Fictional Test Administrator",

        email: "admin-demo@example.com",

        role: "admin",

        status: "active",

        session_version: 1
    };

    databaseFailure = false;
    databaseCalls = 0;
    protectedCalls = 0;
    unexpectedDatabaseOperation = null;
}

function rejectUnexpectedDatabaseOperation() {

    unexpectedDatabaseOperation =
        "Unexpected database operation";

    throw new Error(
        unexpectedDatabaseOperation
    );
}

// ========================================
// LOCAL HTTP TEST SERVER
// ========================================

before(async () => {

    resetAccount();

    // Prevent real database operations.

    pool.getConnection =
        rejectUnexpectedDatabaseOperation;

    pool.query =
        rejectUnexpectedDatabaseOperation;

    pool.execute = async (sql, params) => {

        databaseCalls++;

        try {

            assert.match(sql, /^\s*SELECT\b/i);

            assert.match(sql, /FROM\s+users\b/i);

            assert.match(sql, /session_version/i);

            assert.deepEqual(params, [ADMIN_ID]);

        } catch (error) {

            unexpectedDatabaseOperation =
                error.message;

            throw error;
        }

        if (databaseFailure) {

            const error = new Error(
                "PRIVATE_TEST_DATABASE_FAILURE"
            );

            error.code = "TEST_DB_UNAVAILABLE";

            throw error;
        }

        return [
            account ? [{ ...account }] : []
        ];
    };

    const app = express();

    app.use(cookieParser());

    app.get(
        "/test/admin",

        adminSecurity,

        requireAuth,

        requireAdmin,

        (req, res) => {

            protectedCalls++;

            res.status(200).json({

                success: true,

                data: req.user
            });
        }
    );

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

beforeEach(() => {

    resetAccount();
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

        pool.execute = originalExecute;

        pool.getConnection =
            originalGetConnection;

        pool.query = originalQuery;

        await pool.end();
    }
});

// ========================================
// HTTP REQUEST HELPERS
// ========================================

async function request(token, extraHeaders = {}) {

    const headers = {
        ...extraHeaders
    };

    if (token !== undefined) {

        headers.Cookie =
            COOKIE_NAME + "=" + token;
    }

    const response = await fetch(
        baseURL + "/test/admin",
        {
            headers,

            signal: AbortSignal.timeout(5000)
        }
    );

    const body = await response.json();

    assert.equal(
        unexpectedDatabaseOperation,
        null
    );

    return {

        status: response.status,

        body,

        cookie: response.headers.get(
            "set-cookie"
        ),

        cacheControl: response.headers.get(
            "cache-control"
        )
    };
}

function currentToken() {

    return generateToken(
        ADMIN_ID,
        account.session_version
    );
}

function assertDenied(result, expectedStatus) {

    assert.equal(
        result.status,
        expectedStatus
    );

    assert.equal(
        result.body.success,
        false
    );

    assert.equal(
        protectedCalls,
        0
    );

    assert.equal(
        Object.hasOwn(result.body, "data"),
        false
    );
}

function assertAccepted(result) {

    assert.equal(result.status, 200);

    assert.equal(
        result.body.success,
        true
    );

    assert.equal(
        result.body.data.id,
        ADMIN_ID
    );

    assert.equal(
        result.body.data.role,
        "admin"
    );

    assert.equal(protectedCalls, 1);
}

function assertCookieCleared(result) {

    assert.ok(result.cookie);

    assert.ok(
        result.cookie.startsWith(
            COOKIE_NAME + "=;"
        )
    );

    assert.match(
        result.cookie,
        /HttpOnly/i
    );

    assert.match(
        result.cookie,
        /SameSite=Strict/i
    );

    const expiration = result.cookie.match(
        /Expires=([^;]+)/i
    );

    assert.ok(expiration);

    assert.ok(
        Date.parse(expiration[1]) < Date.now()
    );
}

// ========================================
// AUTHENTICATION AND AUTHORIZATION
// ========================================

test("01 - Active demo administrator accepted",
async () => {

    const result = await request(
        currentToken()
    );

    assertAccepted(result);

    assert.equal(databaseCalls, 1);
});

test("02 - Missing authentication cookie denied",
async () => {

    const result = await request();

    assertDenied(result, 401);

    assert.equal(databaseCalls, 0);
});

test("03 - Invalid authentication cookie denied",
async () => {

    const result = await request(
        "invalid-fictional-token"
    );

    assertDenied(result, 401);

    assertCookieCleared(result);

    assert.equal(databaseCalls, 0);
});

test("04 - Regular user cannot access admin route",
async () => {

    account.role = "user";

    const result = await request(
        currentToken()
    );

    assertDenied(result, 403);
});

test("05 - Suspended administrator denied",
async () => {

    account.status = "suspended";

    const result = await request(
        currentToken()
    );

    assertDenied(result, 401);

    assertCookieCleared(result);
});

test("06 - Deleted administrator denied",
async () => {

    account.status = "deleted";

    const result = await request(
        currentToken()
    );

    assertDenied(result, 401);

    assertCookieCleared(result);
});

test("07 - Unrecognized administrator denied",
async () => {

    account.email = "unknown@example.com";

    const result = await request(
        currentToken()
    );

    assertDenied(result, 403);
});

test("08 - Missing database account denied",
async () => {

    const token = currentToken();

    account = null;

    const result = await request(token);

    assertDenied(result, 401);

    assertCookieCleared(result);
});

// ========================================
// SESSION INVALIDATION
// ========================================

test("09 - Outdated administrator session denied",
async () => {

    const token = currentToken();

    account.session_version = 2;

    const result = await request(token);

    assertDenied(result, 401);

    assertCookieCleared(result);
});

test("10 - Restored administrator cannot reuse old JWT",
async () => {

    const oldToken = currentToken();

    account.status = "suspended";

    account.session_version = 2;

    assertDenied(
        await request(oldToken),
        401
    );

    account.status = "active";

    assertDenied(
        await request(oldToken),
        401
    );

    assert.equal(databaseCalls, 2);
});

test("11 - Restored administrator accepts fresh JWT",
async () => {

    account.session_version = 2;

    const result = await request(
        currentToken()
    );

    assertAccepted(result);
});

test("12 - Removed administrator role takes effect",
async () => {

    const token = currentToken();

    account.role = "user";

    const result = await request(token);

    assertDenied(result, 403);
});

// ========================================
// REQUEST ORIGIN SECURITY
// ========================================

test("13 - Allowed local origin accepted",
async () => {

    const result = await request(
        currentToken(),
        {
            Origin: "http://localhost:5000"
        }
    );

    assertAccepted(result);
});

test("14 - Unapproved origin denied",
async () => {

    const result = await request(
        currentToken(),
        {
            Origin: "https://example.com"
        }
    );

    assertDenied(result, 403);
});

test("15 - Cross-site request denied",
async () => {

    const result = await request(
        currentToken(),
        {
            "Sec-Fetch-Site": "cross-site"
        }
    );

    assertDenied(result, 403);
});

// ========================================
// DATABASE FAILURE AND RESPONSE PRIVACY
// ========================================

test("16 - Database failure returns safe HTTP 503",
async () => {

    databaseFailure = true;

    const result = await request(
        currentToken()
    );

    assertDenied(result, 503);

    assert.doesNotMatch(
        JSON.stringify(result.body),
        /PRIVATE_TEST_DATABASE_FAILURE|TEST_DB_UNAVAILABLE/
    );
});

test("17 - Admin response excludes internal session version",
async () => {

    const result = await request(
        currentToken()
    );

    assertAccepted(result);

    assert.deepEqual(
        Object.keys(result.body.data).sort(),
        [
            "id",
            "name",
            "email",
            "role",
            "status"
        ].sort()
    );
});

test("18 - Protected response prevents caching",
async () => {

    const result = await request(
        currentToken()
    );

    assertAccepted(result);

    assert.ok(result.cacheControl);

    assert.match(
        result.cacheControl,
        /no-store/i
    );

    assert.match(
        result.cacheControl,
        /private/i
    );
});

test("19 - Authentication failure response prevents caching",
async () => {

    const result = await request();

    assertDenied(result, 401);

    assert.ok(result.cacheControl);

    assert.match(
        result.cacheControl,
        /no-store/i
    );
});

test("20 - Authorization failure response prevents caching",
async () => {

    account.role = "user";

    const result = await request(
        currentToken()
    );

    assertDenied(result, 403);

    assert.ok(result.cacheControl);

    assert.match(
        result.cacheControl,
        /no-store/i
    );
});