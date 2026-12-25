"use strict";

const {
    test,
    before,
    beforeEach,
    after
} = require("node:test");

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const http = require("node:http");
const express = require("express");
const cookieParser = require("cookie-parser");
const jwt = require("jsonwebtoken");

require("dotenv").config();

// Temporary test-only signing key.

process.env.JWT_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_EXPIRES_IN = "1h";

process.env.NODE_ENV = "development";

const { pool } = require("../config/db");

const {
    COOKIE_NAME,
    generateToken
} = require("../utils/token");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const originalExecute = pool.execute;

let server;
let baseURL;
let account;
let databaseFailure;
let databaseCalls;
let protectedCalls;
let queryError;

const USER_ID = 101;

function resetAccount() {

    account = {

        id: USER_ID,

        name: "Fictional Test User",

        email: "test@example.com",

        role: "user",

        status: "active",

        session_version: 1
    };

    databaseFailure = false;
    databaseCalls = 0;
    protectedCalls = 0;
    queryError = null;
}

// ========================================
// MOCK DATABASE AND REAL HTTP SERVER
// ========================================

before(async () => {

    resetAccount();

    pool.execute = async (sql, params) => {

        databaseCalls++;

        try {

            assert.match(
                sql,
                /^\s*SELECT\b/i
            );

            assert.match(
                sql,
                /session_version/i
            );

            assert.match(
                sql,
                /FROM\s+users\b/i
            );

            assert.deepEqual(
                params,
                [USER_ID]
            );

        } catch (error) {

            queryError = error;

            throw error;
        }

        if (databaseFailure) {

            const error = new Error(
                "PRIVATE_TEST_DATABASE_ERROR"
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
        "/test/protected",
        requireAuth,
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
            });
        }

    } finally {

        pool.execute = originalExecute;

        await pool.end();
    }
});

// ========================================
// HTTP REQUEST HELPERS
// ========================================

async function request(token) {

    const headers = {};

    if (token !== undefined) {

        headers.Cookie =
            COOKIE_NAME + "=" + token;
    }

    const response = await fetch(
        baseURL + "/test/protected",
        {
            headers,

            signal: AbortSignal.timeout(5000)
        }
    );

    const body = await response.json();

    assert.equal(queryError, null);

    return {

        status: response.status,

        body,

        cookie: response.headers.get(
            "set-cookie"
        )
    };
}

function assertRejected(result) {

    assert.equal(result.status, 401);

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
        USER_ID
    );

    assert.equal(
        protectedCalls,
        1
    );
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
        /Expires=/i
    );
}

// ========================================
// TEST 01
// ========================================

test("01 - Active account with current JWT accepted",
async () => {

    const token = generateToken(USER_ID, 1);

    const result = await request(token);

    assertAccepted(result);

    assert.equal(databaseCalls, 1);
});

// ========================================
// TEST 02
// ========================================

test("02 - Missing JWT rejected without database query",
async () => {

    const result = await request();

    assertRejected(result);

    assert.equal(databaseCalls, 0);
});

// ========================================
// TEST 03
// ========================================

test("03 - Malformed JWT rejected and cookie cleared",
async () => {

    const result = await request(
        "invalid-test-token"
    );

    assertRejected(result);

    assertCookieCleared(result);

    assert.equal(databaseCalls, 0);
});

// ========================================
// TEST 04
// ========================================

test("04 - Legacy JWT without session version rejected",
async () => {

    const token = jwt.sign(
        {},
        process.env.JWT_SECRET,
        {
            subject: String(USER_ID),

            issuer: "uprevix",

            audience: "uprevix-web",

            algorithm: "HS256",

            expiresIn: "1h"
        }
    );

    const result = await request(token);

    assertRejected(result);

    assertCookieCleared(result);

    assert.equal(databaseCalls, 0);
});

// ========================================
// TEST 05
// ========================================

test("05 - Suspended account rejected",
async () => {

    account.status = "suspended";

    const result = await request(
        generateToken(USER_ID, 1)
    );

    assertRejected(result);

    assertCookieCleared(result);

    assert.equal(databaseCalls, 1);
});

// ========================================
// TEST 06
// ========================================

test("06 - Deleted account rejected",
async () => {

    account.status = "deleted";

    const result = await request(
        generateToken(USER_ID, 1)
    );

    assertRejected(result);

    assertCookieCleared(result);
});

// ========================================
// TEST 07
// ========================================

test("07 - Missing account rejected",
async () => {

    account = null;

    const result = await request(
        generateToken(USER_ID, 1)
    );

    assertRejected(result);

    assertCookieCleared(result);
});

// ========================================
// TEST 08
// ========================================

test("08 - Outdated session version rejected",
async () => {

    account.session_version = 2;

    const result = await request(
        generateToken(USER_ID, 1)
    );

    assertRejected(result);

    assertCookieCleared(result);
});

// ========================================
// TEST 09
// ========================================

test("09 - Future session version rejected",
async () => {

    const result = await request(
        generateToken(USER_ID, 2)
    );

    assertRejected(result);

    assertCookieCleared(result);
});

// ========================================
// TEST 10
// ========================================

test("10 - Restored account cannot reuse old JWT",
async () => {

    const oldToken = generateToken(USER_ID, 1);

    account.status = "suspended";

    account.session_version = 2;

    assertRejected(
        await request(oldToken)
    );

    account.status = "active";

    assertRejected(
        await request(oldToken)
    );

    assert.equal(databaseCalls, 2);
});

// ========================================
// TEST 11
// ========================================

test("11 - Restored account accepts fresh JWT",
async () => {

    account.status = "active";

    account.session_version = 2;

    const result = await request(
        generateToken(USER_ID, 2)
    );

    assertAccepted(result);
});

// ========================================
// TEST 12
// ========================================

test("12 - Suspended account rejects matching version JWT",
async () => {

    account.status = "suspended";

    account.session_version = 2;

    const result = await request(
        generateToken(USER_ID, 2)
    );

    assertRejected(result);
});

// ========================================
// TEST 13
// ========================================

test("13 - Database failure returns safe HTTP 503",
async () => {

    databaseFailure = true;

    const result = await request(
        generateToken(USER_ID, 1)
    );

    assert.equal(result.status, 503);

    assert.equal(
        result.body.success,
        false
    );

    assert.equal(
        result.body.message,
        "Authentication service unavailable"
    );

    assert.equal(protectedCalls, 0);

    assert.equal(databaseCalls, 1);

    assert.doesNotMatch(
        JSON.stringify(result.body),
        /PRIVATE_TEST_DATABASE_ERROR|TEST_DB_UNAVAILABLE/
    );
});

// ========================================
// TEST 14
// ========================================

test("14 - Authenticated response hides session version",
async () => {

    const result = await request(
        generateToken(USER_ID, 1)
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

// ========================================
// TEST 15
// ========================================

test("15 - Repeated suspension never revives older sessions",
async () => {

    const versionOne = generateToken(USER_ID, 1);

    account.session_version = 2;

    const versionTwo = generateToken(USER_ID, 2);

    account.status = "suspended";

    account.session_version = 3;

    assertRejected(
        await request(versionOne)
    );

    assertRejected(
        await request(versionTwo)
    );

    account.status = "active";

    assertRejected(
        await request(versionOne)
    );

    assertRejected(
        await request(versionTwo)
    );

    const fresh = await request(
        generateToken(USER_ID, 3)
    );

    assertAccepted(fresh);

    assert.equal(databaseCalls, 5);
});