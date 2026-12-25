"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const express = require("express");
const cookieParser = require("cookie-parser");

const adminRouter = require("../routes/adminRoutes");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

// ========================================
// ISOLATED LOOPBACK SERVER
// ========================================

async function withServer(callback) {

    assert.equal(
        isLocalAdminEnvironment(),
        true
    );

    const app = express();

    app.use(express.json());
    app.use(cookieParser());

    app.use("/api/admin", adminRouter);

    const server = await new Promise(
        (resolve, reject) => {

            const instance = app.listen(
                0,
                "127.0.0.1",
                () => resolve(instance)
            );

            instance.once("error", reject);

        }
    );

    try {

        const base =
            "http://127.0.0.1:" +
            server.address().port;

        await callback(base);

    } finally {

        await new Promise(
            (resolve, reject) => {

                server.close(error => {

                    if (error) {
                        reject(error);
                    } else {
                        resolve();
                    }

                });

                server.closeAllConnections?.();

            }
        );

    }

}

// ========================================
// SAFE HTTP REQUEST
// ========================================

async function request(base, path, options = {}) {

    const response = await fetch(
        base + path,
        {
            ...options,
            redirect: "manual",
            signal: AbortSignal.timeout(10000)
        }
    );

    return {

        status: response.status,

        headers: response.headers,

        body: await response.json()

    };

}

// ========================================
// SECURITY RESPONSE ASSERTIONS
// ========================================

function assertDenied(result, expectedStatus) {

    assert.equal(
        result.status,
        expectedStatus
    );

    assert.equal(
        result.body.success,
        false
    );

    assert.deepEqual(
        Object.keys(result.body).sort(),
        ["message", "success"]
    );

    assert.equal(
        typeof result.body.message,
        "string"
    );

    assert.match(
        result.headers.get("cache-control"),
        /no-store/
    );

    assert.match(
        result.headers.get("cache-control"),
        /private/
    );

    assert.equal(
        result.headers.get("pragma"),
        "no-cache"
    );

    assert.equal(
        result.headers.get("expires"),
        "0"
    );

    assert.doesNotMatch(
        JSON.stringify(result.body),
        /password_hash|stackTrace|admin-demo@example.com/
    );

}

// ========================================
// LOCAL ENVIRONMENT
// ========================================

test("Security tests restricted to local environment", () => {

    assert.equal(
        isLocalAdminEnvironment(),
        true
    );

});

// ========================================
// PROTECTED ENDPOINTS
// ========================================

const protectedPaths = [

    "/api/admin/me",

    "/api/admin/stats",

    "/api/admin/users",

    "/api/admin/users/1"

];

for (const path of protectedPaths) {

    test("Anonymous access denied: " + path, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                path
            );

            assertDenied(result, 401);

        });

    });

    test("Malformed cookie denied: " + path, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                path,
                {
                    headers: {

                        Cookie:
                            "uprevix_token=invalid.demo.token"

                    }
                }
            );

            assertDenied(result, 401);

        });

    });

    test("Cross-site request denied: " + path, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                path,
                {
                    headers: {

                        Origin:
                            "https://untrusted.example",

                        "Sec-Fetch-Site":
                            "cross-site"

                    }
                }
            );

            assertDenied(result, 403);

        });

    });

    test("Trusted origin cannot replace login: " + path, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                path,
                {
                    headers: {

                        Origin:
                            "http://localhost:5500"

                    }
                }
            );

            assertDenied(result, 401);

        });

    });

}

// ========================================
// AUTHORIZATION BEFORE VALIDATION
// ========================================

const invalidPaths = [

    "/api/admin/users?page=0",

    "/api/admin/users?limit=101",

    "/api/admin/users?page=1&page=2",

    "/api/admin/users?status=unknown",

    "/api/admin/users?sort=unknown",

    "/api/admin/users?role=admin",

    "/api/admin/users/0",

    "/api/admin/users/-1",

    "/api/admin/users/01",

    "/api/admin/users/invalid",

    "/api/admin/users/4294967296",

    "/api/admin/users/1?extra=true"

];

for (const path of invalidPaths) {

    test("Authentication precedes validation: " + path, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                path
            );

            assertDenied(result, 401);

        });

    });

}

// ========================================
// ORIGIN AND FETCH METADATA
// ========================================

const deniedHeaders = [

    {
        Origin: "https://untrusted.example"
    },

    {
        Origin: "null"
    },

    {
        Origin: "http://localhost:9999"
    },

    {
        Origin: "http://localhost:5500",
        "Sec-Fetch-Site": "cross-site"
    },

    {
        "Sec-Fetch-Site": "cross-site"
    },

    {
        "Sec-Fetch-Site": "same-site"
    },

    {
        "Sec-Fetch-Site": "invalid"
    }

];

for (const [index, headers] of deniedHeaders.entries()) {

    test("Unsafe origin metadata rejected: " + index, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                "/api/admin/users",
                { headers }
            );

            assertDenied(result, 403);

        });

    });

}

// ========================================
// UNKNOWN ADMIN ROUTES
// ========================================

for (const path of [

    "/api/admin/unknown-endpoint",

    "/api/admin/users/1/unknown"

]) {

    test("Unknown route remains protected: " + path, async () => {

        await withServer(async base => {

            const result = await request(
                base,
                path
            );

            assertDenied(result, 401);

        });

    });

}

// ========================================
// WRITE METHOD PROTECTION
// ========================================

for (const method of [

    "POST",
    "PATCH",
    "PUT",
    "DELETE"

]) {

    for (const path of [

        "/api/admin/users",

        "/api/admin/users/1"

    ]) {

        test(method + " remains protected: " + path, async () => {

            await withServer(async base => {

                const result = await request(
                    base,
                    path,
                    { method }
                );

                assertDenied(result, 401);

            });

        });

    }

}