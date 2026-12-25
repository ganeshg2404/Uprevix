"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");

const {
    generateToken,
    verifyToken,
    COOKIE_NAME
} = require("../utils/token");

const { pool } = require("../config/db");

const {
    requireAuth
} = require("../middleware/authMiddleware");

test("JWT includes session version", () => {
    const decoded = verifyToken(
        generateToken(1, 1)
    );

    assert.equal(decoded.sub, "1");
    assert.equal(decoded.sv, 1);
});

test("Updated session version supported", () => {
    const decoded = verifyToken(
        generateToken(1, 2)
    );

    assert.equal(decoded.sv, 2);
});

for (const version of [
    undefined,
    null,
    0,
    -1,
    1.5,
    "1",
    true,
    4294967296
]) {
    test(
        "Invalid version rejected: " + String(version),
        () => {
            assert.throws(
                () => generateToken(1, version)
            );
        }
    );
}

test("Legacy token rejected", () => {
    const token = jwt.sign(
        {},
        process.env.JWT_SECRET,
        {
            subject: "1",
            expiresIn: "5m",
            algorithm: "HS256",
            issuer: "uprevix",
            audience: "uprevix-web"
        }
    );

    assert.throws(() => verifyToken(token));
});

test("Tampered token rejected", () => {
    const token = generateToken(1, 1);

    assert.throws(
        () => verifyToken(token + "invalid")
    );
});

function makeResponse() {
    return {
        statusCode: null,
        body: null,
        cleared: false,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(body) {
            this.body = body;
            return this;
        },

        clearCookie() {
            this.cleared = true;
        }
    };
}

async function authenticate(token) {
    const req = {
        cookies: {
            [COOKIE_NAME]: token
        }
    };

    const res = makeResponse();

    let accepted = false;

    await requireAuth(req, res, () => {
        accepted = true;
    });

    return { req, res, accepted };
}

test("Matching version accepted", async () => {
    const result = await authenticate(
        generateToken(1, 1)
    );

    assert.equal(result.accepted, true);
    assert.equal(result.req.user.id, 1);

    assert.equal(
        Object.hasOwn(
            result.req.user,
            "session_version"
        ),
        false
    );
});

test("Mismatched version rejected", async () => {
    const result = await authenticate(
        generateToken(1, 2)
    );

    assert.equal(result.accepted, false);
    assert.equal(result.res.statusCode, 401);
    assert.equal(result.res.cleared, true);
});

test("Suspended admin rejected", async () => {
    const result = await authenticate(
        generateToken(6, 1)
    );

    assert.equal(result.accepted, false);
    assert.equal(result.res.statusCode, 401);
});

test.after(async () => {
    await pool.end();
});