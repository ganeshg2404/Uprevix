"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

// Temporary fictional test environment.
// No original credentials are loaded.

const TEST_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_SECRET = TEST_SECRET;
process.env.JWT_EXPIRES_IN = "1h";
process.env.NODE_ENV = "development";

const {
    generateToken,
    verifyToken
} = require("../utils/token");

const USER_ID = 101;
const MAX_VERSION = 4294967295;

// ========================================
// VALID TOKEN GENERATION
// ========================================

test("01 - Valid JWT is generated", () => {

    const token = generateToken(USER_ID, 1);

    assert.equal(typeof token, "string");

    assert.equal(token.split(".").length, 3);
});

test("02 - Valid JWT verification succeeds", () => {

    const token = generateToken(USER_ID, 1);

    const decoded = verifyToken(token);

    assert.equal(decoded.sub, String(USER_ID));

    assert.equal(decoded.sv, 1);
});

test("03 - Generated JWT uses HS256", () => {

    const token = generateToken(USER_ID, 1);

    const decoded = jwt.decode(token, {
        complete: true
    });

    assert.equal(decoded.header.alg, "HS256");
});

test("04 - Generated JWT has correct issuer", () => {

    const decoded = verifyToken(
        generateToken(USER_ID, 1)
    );

    assert.equal(decoded.iss, "uprevix");
});

test("05 - Generated JWT has correct audience", () => {

    const decoded = verifyToken(
        generateToken(USER_ID, 1)
    );

    assert.equal(decoded.aud, "uprevix-web");
});

test("06 - JWT expiration is one hour", () => {

    const decoded = verifyToken(
        generateToken(USER_ID, 1)
    );

    assert.ok(Number.isSafeInteger(decoded.iat));

    assert.ok(Number.isSafeInteger(decoded.exp));

    assert.equal(
        decoded.exp - decoded.iat,
        3600
    );
});

// ========================================
// TOKEN REJECTION
// ========================================

test("07 - Empty token rejected", () => {

    assert.throws(() => verifyToken(""));
});

test("08 - Malformed token rejected", () => {

    assert.throws(() =>
        verifyToken("invalid-test-token")
    );
});

test("09 - Incorrect signature rejected", () => {

    const unrelatedSecret =
        crypto.randomBytes(64).toString("hex");

    const token = jwt.sign(
        { sv: 1 },
        unrelatedSecret,
        {
            subject: String(USER_ID),
            issuer: "uprevix",
            audience: "uprevix-web",
            algorithm: "HS256",
            expiresIn: "1h"
        }
    );

    assert.throws(() => verifyToken(token));
});

test("10 - Expired JWT rejected", () => {

    const token = jwt.sign(
        { sv: 1 },
        TEST_SECRET,
        {
            subject: String(USER_ID),
            issuer: "uprevix",
            audience: "uprevix-web",
            algorithm: "HS256",
            expiresIn: -60
        }
    );

    assert.throws(
        () => verifyToken(token),
        { name: "TokenExpiredError" }
    );
});

test("11 - Incorrect issuer rejected", () => {

    const token = jwt.sign(
        { sv: 1 },
        TEST_SECRET,
        {
            subject: String(USER_ID),
            issuer: "fictional-test-issuer",
            audience: "uprevix-web",
            algorithm: "HS256",
            expiresIn: "1h"
        }
    );

    assert.throws(() => verifyToken(token));
});

test("12 - Incorrect audience rejected", () => {

    const token = jwt.sign(
        { sv: 1 },
        TEST_SECRET,
        {
            subject: String(USER_ID),
            issuer: "uprevix",
            audience: "fictional-test-audience",
            algorithm: "HS256",
            expiresIn: "1h"
        }
    );

    assert.throws(() => verifyToken(token));
});

test("13 - Unsupported signing algorithm rejected", () => {

    const token = jwt.sign(
        { sv: 1 },
        TEST_SECRET,
        {
            subject: String(USER_ID),
            issuer: "uprevix",
            audience: "uprevix-web",
            algorithm: "HS384",
            expiresIn: "1h"
        }
    );

    assert.throws(() => verifyToken(token));
});

test("14 - Missing expiration rejected", () => {

    const token = jwt.sign(
        { sv: 1 },
        TEST_SECRET,
        {
            subject: String(USER_ID),
            issuer: "uprevix",
            audience: "uprevix-web",
            algorithm: "HS256"
        }
    );

    assert.throws(() => verifyToken(token));
});

test("15 - Missing session version rejected", () => {

    const token = jwt.sign(
        {},
        TEST_SECRET,
        {
            subject: String(USER_ID),
            issuer: "uprevix",
            audience: "uprevix-web",
            algorithm: "HS256",
            expiresIn: "1h"
        }
    );

    assert.throws(() => verifyToken(token));
});

// ========================================
// SESSION VERSION BOUNDARIES
// ========================================

test("16 - Minimum valid session version accepted", () => {

    const decoded = verifyToken(
        generateToken(USER_ID, 1)
    );

    assert.equal(decoded.sv, 1);
});

test("17 - Maximum valid session version accepted", () => {

    const decoded = verifyToken(
        generateToken(USER_ID, MAX_VERSION)
    );

    assert.equal(decoded.sv, MAX_VERSION);
});

test("18 - Invalid generation versions rejected", () => {

    const invalidVersions = [
        undefined,
        null,
        0,
        -1,
        1.5,
        "1",
        true,
        {},
        [],
        NaN,
        Infinity,
        MAX_VERSION + 1
    ];

    for (const version of invalidVersions) {

        assert.throws(
            () => generateToken(USER_ID, version),
            TypeError
        );
    }
});

test("19 - Invalid signed session claims rejected", () => {

    const invalidVersions = [
        null,
        0,
        -1,
        1.5,
        "1",
        true,
        {},
        [],
        MAX_VERSION + 1
    ];

    for (const version of invalidVersions) {

        const token = jwt.sign(
            { sv: version },
            TEST_SECRET,
            {
                subject: String(USER_ID),
                issuer: "uprevix",
                audience: "uprevix-web",
                algorithm: "HS256",
                expiresIn: "1h"
            }
        );

        assert.throws(() => verifyToken(token));
    }
});

// ========================================
// USER ID VALIDATION
// ========================================

test("20 - Invalid generation user IDs rejected", () => {

    const invalidIds = [
        undefined,
        null,
        0,
        -1,
        1.5,
        "101",
        true,
        {},
        [],
        NaN,
        Infinity,
        4294967296
    ];

    for (const id of invalidIds) {

        assert.throws(
            () => generateToken(id, 1),
            TypeError
        );
    }
});

test("21 - Invalid signed subject claims rejected", () => {

    const invalidSubjects = [
        "",
        "0",
        "-1",
        "1.5",
        "001",
        " 101",
        "101 ",
        "abc",
        "4294967296"
    ];

    for (const subject of invalidSubjects) {

        const token = jwt.sign(
            { sv: 1 },
            TEST_SECRET,
            {
                subject,
                issuer: "uprevix",
                audience: "uprevix-web",
                algorithm: "HS256",
                expiresIn: "1h"
            }
        );

        assert.throws(() => verifyToken(token));
    }
});

test("22 - Maximum valid user ID accepted", () => {

    const decoded = verifyToken(
        generateToken(4294967295, 1)
    );

    assert.equal(decoded.sub, "4294967295");
});

// ========================================
// TOKEN PRIVACY
// ========================================

test("23 - JWT contains only expected claims", () => {

    const decoded = verifyToken(
        generateToken(USER_ID, 1)
    );

    assert.deepEqual(
        Object.keys(decoded).sort(),
        [
            "sv",
            "sub",
            "iat",
            "exp",
            "iss",
            "aud"
        ].sort()
    );
});

test("24 - JWT does not expose signing secret", () => {

    const token = generateToken(USER_ID, 1);

    const decoded = jwt.decode(token);

    assert.ok(
        !JSON.stringify(decoded).includes(TEST_SECRET)
    );
});

test("25 - Different session versions remain distinct", () => {

    const first = generateToken(USER_ID, 1);
    const second = generateToken(USER_ID, 2);

    assert.notEqual(first, second);

    assert.equal(verifyToken(first).sv, 1);

    assert.equal(verifyToken(second).sv, 2);
});