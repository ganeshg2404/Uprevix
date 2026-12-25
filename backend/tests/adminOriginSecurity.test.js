"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const http = require("node:http");

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

const {
    isAllowedAdminOrigin
} = require("../utils/adminHelpers");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    assertStatusRequestAccess
} = require("../utils/adminUserStatusTransaction");

const ALLOWED_ORIGINS = [
    "http://localhost:5000",
    "http://localhost:5500",
    "http://127.0.0.1:5000",
    "http://127.0.0.1:5500"
];

// ========================================
// FICTIONAL REQUEST HELPERS
// ========================================

function request(headers = {}, address = "127.0.0.1") {

    return {
        user: {
            id: 101,
            name: "Fictional Administrator",
            email: "admin-demo@example.com",
            role: "admin",
            status: "active"
        },

        headers,

        socket: {
            remoteAddress: address
        }
    };
}

function assertAllowed(headers, address) {

    assert.equal(
        isAllowedAdminOrigin(
            request(headers, address)
        ),
        true
    );
}

function assertRejected(headers, address) {

    assert.equal(
        isAllowedAdminOrigin(
            request(headers, address)
        ),
        false
    );
}

// ========================================
// APPROVED ORIGINS
// ========================================

test("01 - Approved localhost backend origin", () => {

    assertAllowed({
        origin: ALLOWED_ORIGINS[0]
    });
});

test("02 - Approved localhost frontend origin", () => {

    assertAllowed({
        origin: ALLOWED_ORIGINS[1]
    });
});

test("03 - Approved loopback backend origin", () => {

    assertAllowed({
        origin: ALLOWED_ORIGINS[2]
    });
});

test("04 - Approved loopback frontend origin", () => {

    assertAllowed({
        origin: ALLOWED_ORIGINS[3]
    });
});

test("05 - IPv6 loopback connection accepted", () => {

    assertAllowed(
        { origin: ALLOWED_ORIGINS[0] },
        "::1"
    );
});

test("06 - IPv4 mapped loopback accepted", () => {

    assertAllowed(
        { origin: ALLOWED_ORIGINS[0] },
        "::ffff:127.0.0.1"
    );
});

// ========================================
// UNAPPROVED ORIGINS
// ========================================

test("07 - External website origin rejected", () => {

    assertRejected({
        origin: "https://example.com"
    });
});

test("08 - Unapproved local port rejected", () => {

    assertRejected({
        origin: "http://localhost:3000"
    });
});

test("09 - Unapproved protocol rejected", () => {

    assertRejected({
        origin: "https://localhost:5000"
    });
});

test("10 - Empty origin rejected", () => {

    assertRejected({
        origin: ""
    });
});

test("11 - Opaque null origin rejected", () => {

    assertRejected({
        origin: "null"
    });
});

test("12 - Invalid origin value types rejected", () => {

    for (const origin of [
        null,
        true,
        123,
        {},
        []
    ]) {

        assertRejected({ origin });
    }
});

test("13 - Origin containing unexpected path rejected", () => {

    assertRejected({
        origin: "http://localhost:5000/test"
    });
});

// ========================================
// FETCH METADATA POLICY
// ========================================

test("14 - Same-origin request accepted", () => {

    assertAllowed({
        "sec-fetch-site": "same-origin"
    });
});

test("15 - Cross-site request rejected", () => {

    assertRejected({
        "sec-fetch-site": "cross-site"
    });
});

test("16 - Cross-site metadata overrides approved origin", () => {

    assertRejected({
        origin: ALLOWED_ORIGINS[0],
        "sec-fetch-site": "cross-site"
    });
});

test("17 - Same-site request with approved origin accepted", () => {

    assertAllowed({
        origin: ALLOWED_ORIGINS[0],
        "sec-fetch-site": "same-site"
    });
});

test("18 - Same-site request without origin rejected", () => {

    assertRejected({
        "sec-fetch-site": "same-site"
    });
});

test("19 - Unsupported fetch metadata rejected", () => {

    assertRejected({
        "sec-fetch-site": "unknown"
    });
});

test("20 - Invalid fetch metadata types rejected", () => {

    for (const value of [
        null,
        true,
        123,
        {},
        []
    ]) {

        assertRejected({
            "sec-fetch-site": value
        });
    }
});

test("21 - Local non-browser request policy preserved", () => {

    assertAllowed({});
});

// ========================================
// CONNECTION RESTRICTIONS
// ========================================

test("22 - Non-local connection rejected", () => {

    assertRejected(
        { origin: ALLOWED_ORIGINS[0] },
        "192.0.2.10"
    );
});

test("23 - Missing socket information rejected", () => {

    const req = request();

    delete req.socket;

    assert.equal(
        isAllowedAdminOrigin(req),
        false
    );
});

test("24 - Missing headers rejected", () => {

    const req = request();

    delete req.headers;

    assert.equal(
        isAllowedAdminOrigin(req),
        false
    );
});

// ========================================
// TRANSACTION ENTRY PROTECTION
// ========================================

test("25 - Approved origin passes transaction access check", () => {

    assert.doesNotThrow(() => {

        assertStatusRequestAccess(
            request({
                origin: ALLOWED_ORIGINS[0]
            }),
            102
        );
    });
});

test("26 - External origin fails transaction access check", () => {

    assert.throws(
        () => assertStatusRequestAccess(
            request({
                origin: "https://example.com"
            }),
            102
        ),

        error => error.statusCode === 403
    );
});

test("27 - Cross-site transaction request rejected", () => {

    assert.throws(
        () => assertStatusRequestAccess(
            request({
                "sec-fetch-site": "cross-site"
            }),
            102
        ),

        error => error.statusCode === 403
    );
});

test("28 - Non-local transaction request rejected", () => {

    assert.throws(
        () => assertStatusRequestAccess(
            request(
                {},
                "192.0.2.10"
            ),
            102
        ),

        error => error.statusCode === 403
    );
});

// ========================================
// ACTUAL LOCAL HTTP MIDDLEWARE TESTS
// ========================================

async function verifyHttpRequest(headers) {

    const app = express();

    let protectedCalls = 0;

    app.post(
        "/test/origin",

        adminSecurity,

        (req, res) => {

            protectedCalls++;

            res.status(200).json({
                success: true
            });
        }
    );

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

        const result = await new Promise(
            (resolve, reject) => {

                const req = http.request(
                    {
                        hostname: "127.0.0.1",

                        port: server.address().port,

                        path: "/test/origin",

                        method: "POST",

                        headers,

                        timeout: 5000
                    },

                    res => {

                        let body = "";

                        res.setEncoding("utf8");

                        res.on("data", chunk => {
                            body += chunk;
                        });

                        res.on("end", () => {

                            try {

                                resolve({
                                    status: res.statusCode,

                                    body: JSON.parse(body),

                                    headers: res.headers
                                });

                            } catch (error) {

                                reject(error);
                            }
                        });

                        res.on("error", reject);
                    }
                );

                req.on("error", reject);

                req.on("timeout", () => {

                    req.destroy(
                        new Error("Test request timed out")
                    );
                });

                req.end();
            }
        );

        return {
            ...result,
            protectedCalls
        };

    } finally {

        if (server.listening) {

            await new Promise(resolve => {

                server.close(resolve);

                server.closeAllConnections?.();
            });
        }
    }
}

function assertHttpDenied(result) {

    assert.equal(result.status, 403);

    assert.equal(
        result.body.success,
        false
    );

    assert.equal(
        result.protectedCalls,
        0
    );
}

test("29 - Approved origin reaches local HTTP handler",
async () => {

    const result = await verifyHttpRequest({
        Origin: ALLOWED_ORIGINS[0]
    });

    assert.equal(result.status, 200);

    assert.equal(result.body.success, true);

    assert.equal(result.protectedCalls, 1);
});

test("30 - External origin cannot reach HTTP handler",
async () => {

    const result = await verifyHttpRequest({
        Origin: "https://example.com"
    });

    assertHttpDenied(result);
});

test("31 - Cross-site request cannot reach HTTP handler",
async () => {

    const result = await verifyHttpRequest({
        "Sec-Fetch-Site": "cross-site"
    });

    assertHttpDenied(result);
});

test("32 - Same-origin HTTP request accepted",
async () => {

    const result = await verifyHttpRequest({
        "Sec-Fetch-Site": "same-origin"
    });

    assert.equal(result.status, 200);

    assert.equal(result.protectedCalls, 1);
});

test("33 - Rejected HTTP request exposes no protected data",
async () => {

    const result = await verifyHttpRequest({
        Origin: "https://example.com"
    });

    assertHttpDenied(result);

    assert.equal(
        Object.hasOwn(result.body, "data"),
        false
    );
});

test("34 - Approved HTTP response prevents caching",
async () => {

    const result = await verifyHttpRequest({
        Origin: ALLOWED_ORIGINS[0]
    });

    assert.equal(result.status, 200);

    assert.match(
        result.headers["cache-control"],
        /no-store/i
    );

    assert.match(
        result.headers["cache-control"],
        /private/i
    );
});