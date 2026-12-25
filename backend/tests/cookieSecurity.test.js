"use strict";

const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const express = require("express");
const http = require("node:http");

// Temporary test-only configuration.

const originalEnvironment = {
    NODE_ENV: process.env.NODE_ENV,
    JWT_SECRET: process.env.JWT_SECRET,
    JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN
};

process.env.JWT_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_EXPIRES_IN = "1h";

const TOKEN_PATH = require.resolve("../utils/token");

function loadTokenModule(environment) {

    process.env.NODE_ENV = environment;

    delete require.cache[TOKEN_PATH];

    return require(TOKEN_PATH);
}

const development = loadTokenModule("development");
const production = loadTokenModule("production");

after(() => {

    delete require.cache[TOKEN_PATH];

    for (const [key, value] of
        Object.entries(originalEnvironment)) {

        if (value === undefined) {

            delete process.env[key];

        } else {

            process.env[key] = value;
        }
    }
});

// ========================================
// COOKIE CAPTURE HELPERS
// ========================================

function captureSet(module) {

    const token = module.generateToken(101, 1);

    const calls = [];

    const response = {

        cookie(name, value, options) {

            calls.push({
                name,
                value,
                options
            });

            return this;
        }
    };

    module.setAuthCookie(response, token);

    assert.equal(calls.length, 1);

    return {
        token,
        ...calls[0]
    };
}

function captureClear(module) {

    const calls = [];

    const response = {

        clearCookie(name, options) {

            calls.push({
                name,
                options
            });

            return this;
        }
    };

    module.clearAuthCookie(response);

    assert.equal(calls.length, 1);

    return calls[0];
}

// ========================================
// DEVELOPMENT COOKIE SECURITY
// ========================================

test("01 - Authentication cookie name is correct", () => {

    assert.equal(
        development.COOKIE_NAME,
        "uprevix_token"
    );
});

test("02 - Cookie contains generated JWT", () => {

    const result = captureSet(development);

    assert.equal(result.value, result.token);

    assert.equal(
        development.verifyToken(result.value).sub,
        "101"
    );
});

test("03 - HttpOnly enabled in development", () => {

    const result = captureSet(development);

    assert.equal(
        result.options.httpOnly,
        true
    );
});

test("04 - SameSite Strict enabled in development", () => {

    const result = captureSet(development);

    assert.equal(
        result.options.sameSite,
        "strict"
    );
});

test("05 - Secure disabled for local HTTP", () => {

    const result = captureSet(development);

    assert.equal(
        result.options.secure,
        false
    );
});

test("06 - Cookie path is root", () => {

    const result = captureSet(development);

    assert.equal(
        result.options.path,
        "/"
    );
});

test("07 - Cookie lifetime is one hour", () => {

    const result = captureSet(development);

    assert.equal(
        result.options.maxAge,
        3600000
    );
});

test("08 - Cookie does not specify a shared domain", () => {

    const result = captureSet(development);

    assert.equal(
        Object.hasOwn(result.options, "domain"),
        false
    );
});

test("09 - Default JWT and cookie lifetimes match", () => {

    const result = captureSet(development);

    const decoded = development.verifyToken(
        result.value
    );

    assert.equal(
        (decoded.exp - decoded.iat) * 1000,
        result.options.maxAge
    );
});

// ========================================
// PRODUCTION COOKIE SECURITY
// ========================================

test("10 - Secure enabled in production", () => {

    const result = captureSet(production);

    assert.equal(
        result.options.secure,
        true
    );
});

test("11 - HttpOnly enabled in production", () => {

    const result = captureSet(production);

    assert.equal(
        result.options.httpOnly,
        true
    );
});

test("12 - SameSite Strict enabled in production", () => {

    const result = captureSet(production);

    assert.equal(
        result.options.sameSite,
        "strict"
    );
});

test("13 - Production cookie remains host-only", () => {

    const result = captureSet(production);

    assert.equal(
        Object.hasOwn(result.options, "domain"),
        false
    );
});

test("14 - Production cookie lifetime remains one hour", () => {

    const result = captureSet(production);

    assert.equal(
        result.options.maxAge,
        3600000
    );
});

test("15 - Production cookie path remains root", () => {

    const result = captureSet(production);

    assert.equal(
        result.options.path,
        "/"
    );
});

// ========================================
// COOKIE CLEARING SECURITY
// ========================================

test("16 - Correct authentication cookie cleared", () => {

    const result = captureClear(development);

    assert.equal(
        result.name,
        development.COOKIE_NAME
    );
});

test("17 - Development clearing preserves cookie scope", () => {

    const created = captureSet(development);
    const cleared = captureClear(development);

    for (const key of [
        "path",
        "domain",
        "httpOnly",
        "secure",
        "sameSite"
    ]) {

        assert.equal(
            cleared.options[key],
            created.options[key]
        );
    }
});

test("18 - Production clearing preserves cookie scope", () => {

    const created = captureSet(production);
    const cleared = captureClear(production);

    for (const key of [
        "path",
        "domain",
        "httpOnly",
        "secure",
        "sameSite"
    ]) {

        assert.equal(
            cleared.options[key],
            created.options[key]
        );
    }
});

test("19 - Clearing does not reuse positive maxAge", () => {

    for (const module of [
        development,
        production
    ]) {

        const result = captureClear(module);

        assert.equal(
            Object.hasOwn(result.options, "maxAge"),
            false
        );
    }
});

test("20 - Production clearing retains Secure", () => {

    const result = captureClear(production);

    assert.equal(
        result.options.secure,
        true
    );
});

// ========================================
// ACTUAL EXPRESS HTTP HEADER TESTING
// ========================================

async function readCookieHeader(module, action) {

    const app = express();

    app.post("/test/cookie", (req, res) => {

        if (action === "set") {

            const token = module.generateToken(101, 1);

            module.setAuthCookie(res, token);

        } else {

            module.clearAuthCookie(res);
        }

        res.status(200).json({
            success: true
        });
    });

    const server = http.createServer(app);

    try {

        await new Promise((resolve, reject) => {

            server.once("error", reject);

            server.listen(
                0,
                "127.0.0.1",
                resolve
            );
        });

        const response = await fetch(

            "http://127.0.0.1:" +
            server.address().port +
            "/test/cookie",

            {
                method: "POST",

                signal: AbortSignal.timeout(5000)
            }
        );

        assert.equal(response.status, 200);

        const header = response.headers.get(
            "set-cookie"
        );

        assert.ok(header);

        const body = await response.json();

        assert.deepEqual(body, {
            success: true
        });

        return header;

    } finally {

        if (server.listening) {

            await new Promise(resolve => {

                server.close(resolve);

                server.closeAllConnections?.();
            });
        }
    }
}

function assertCommonAttributes(header) {

    assert.match(
        header,
        /(?:^|;\s*)HttpOnly(?:;|$)/i
    );

    assert.match(
        header,
        /(?:^|;\s*)SameSite=Strict(?:;|$)/i
    );

    assert.match(
        header,
        /(?:^|;\s*)Path=\/(?:;|$)/i
    );

    assert.doesNotMatch(
        header,
        /(?:^|;\s*)Domain=/i
    );
}

test("21 - Development HTTP cookie header is correct",
async () => {

    const header = await readCookieHeader(
        development,
        "set"
    );

    assert.ok(
        header.startsWith("uprevix_token=")
    );

    assertCommonAttributes(header);

    assert.match(
        header,
        /(?:^|;\s*)Max-Age=3600(?:;|$)/i
    );

    assert.doesNotMatch(
        header,
        /(?:^|;\s*)Secure(?:;|$)/i
    );
});

test("22 - Production HTTP header includes Secure",
async () => {

    const header = await readCookieHeader(
        production,
        "set"
    );

    assertCommonAttributes(header);

    assert.match(
        header,
        /(?:^|;\s*)Secure(?:;|$)/i
    );

    assert.match(
        header,
        /(?:^|;\s*)Max-Age=3600(?:;|$)/i
    );
});

test("23 - Development clearing emits expired cookie",
async () => {

    const header = await readCookieHeader(
        development,
        "clear"
    );

    assert.ok(
        header.startsWith("uprevix_token=;")
    );

    assertCommonAttributes(header);

    const expiration = header.match(
        /Expires=([^;]+)/i
    );

    assert.ok(expiration);

    const timestamp = Date.parse(expiration[1]);

    assert.ok(Number.isFinite(timestamp));

    assert.ok(timestamp < Date.now());

    assert.doesNotMatch(
        header,
        /(?:^|;\s*)Secure(?:;|$)/i
    );
});

test("24 - Production clearing emits expired Secure cookie",
async () => {

    const header = await readCookieHeader(
        production,
        "clear"
    );

    assert.ok(
        header.startsWith("uprevix_token=;")
    );

    assertCommonAttributes(header);

    assert.match(
        header,
        /(?:^|;\s*)Secure(?:;|$)/i
    );

    const expiration = header.match(
        /Expires=([^;]+)/i
    );

    assert.ok(expiration);

    const timestamp = Date.parse(expiration[1]);

    assert.ok(Number.isFinite(timestamp));

    assert.ok(timestamp < Date.now());
});

test("25 - HTTP cookie carries a valid session token",
async () => {

    const header = await readCookieHeader(
        development,
        "set"
    );

    const firstPart = header.split(";")[0];

    const token = decodeURIComponent(
        firstPart.slice(
            "uprevix_token=".length
        )
    );

    const decoded = development.verifyToken(token);

    assert.equal(decoded.sub, "101");

    assert.equal(decoded.sv, 1);
});