"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const cookieParser = require("cookie-parser");

const router = require("../routes/adminRoutes");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const {
    requireAdmin
} = require("../middleware/requireAdmin");

const {
    getUsers,
    getUserDetails
} = require("../controllers/adminUserController");

// ========================================
// ROUTE INSPECTION HELPERS
// ========================================

function findRoute(path) {

    return router.stack.find(

        layer =>
            layer.route &&
            layer.route.path === path

    );

}

function findRouteIndex(path) {

    return router.stack.findIndex(

        layer =>
            layer.route &&
            layer.route.path === path

    );

}

function findMiddlewareIndex(handler) {

    return router.stack.findIndex(

        layer =>
            !layer.route &&
            layer.handle === handler

    );

}

// ========================================
// ROUTER EXPORT
// ========================================

test("Admin router exported correctly", () => {

    assert.equal(typeof router, "function");

    assert.ok(Array.isArray(router.stack));

});

// ========================================
// EXISTING ROUTES PRESERVED
// ========================================

for (const path of ["/me", "/stats"]) {

    test("Existing route preserved: " + path, () => {

        const layer = findRoute(path);

        assert.ok(layer);

        assert.equal(layer.route.methods.get, true);

    });

}

// ========================================
// NEW ROUTES
// ========================================

for (const item of [

    {
        path: "/users",
        handler: getUsers
    },

    {
        path: "/users/:id",
        handler: getUserDetails
    }

]) {

    test("GET route exists: " + item.path, () => {

        const layer = findRoute(item.path);

        assert.ok(layer);

        assert.equal(layer.route.methods.get, true);

    });

    test("Correct controller: " + item.path, () => {

        const layer = findRoute(item.path);

        assert.ok(layer);

        assert.ok(

            layer.route.stack.some(

                entry =>
                    entry.handle === item.handler

            )

        );

    });

    test("Route registered only once: " + item.path, () => {

        const matches = router.stack.filter(

            layer =>
                layer.route &&
                layer.route.path === item.path

        );

        assert.equal(matches.length, 1);

    });

    test("Read-only HTTP method: " + item.path, () => {

        const layer = findRoute(item.path);

        assert.deepEqual(

            Object.keys(layer.route.methods),

            ["get"]

        );

    });

}

// ========================================
// SECURITY MIDDLEWARE ORDER
// ========================================

test("Admin security middleware exists", () => {

    assert.ok(

        findMiddlewareIndex(adminSecurity) >= 0

    );

});

test("Authentication middleware exists", () => {

    assert.ok(

        findMiddlewareIndex(requireAuth) >= 0

    );

});

test("Admin authorization middleware exists", () => {

    assert.ok(

        findMiddlewareIndex(requireAdmin) >= 0

    );

});

test("Security middleware order correct", () => {

    const security =
        findMiddlewareIndex(adminSecurity);

    const auth =
        findMiddlewareIndex(requireAuth);

    const admin =
        findMiddlewareIndex(requireAdmin);

    assert.ok(security >= 0);

    assert.ok(security < auth);

    assert.ok(auth < admin);

});

for (const path of [

    "/me",
    "/stats",
    "/users",
    "/users/:id"

]) {

    test("All security middleware precedes " + path, () => {

        const index = findRouteIndex(path);

        assert.ok(index >= 0);

        for (const handler of [

            adminSecurity,
            requireAuth,
            requireAdmin

        ]) {

            const middlewareIndex =
                findMiddlewareIndex(handler);

            assert.ok(middlewareIndex >= 0);

            assert.ok(middlewareIndex < index);

        }

    });

}

test("Listing precedes individual details", () => {

    assert.ok(

        findRouteIndex("/users") <
        findRouteIndex("/users/:id")

    );

});

test("Final fallback follows new routes", () => {

    const last =
        router.stack[router.stack.length - 1];

    assert.equal(Boolean(last.route), false);

    assert.equal(typeof last.handle, "function");

    assert.ok(

        findRouteIndex("/users/:id") <
        router.stack.length - 1

    );

});

// ========================================
// ISOLATED LOCAL HTTP SERVER
// ========================================

async function withServer(callback) {

    const app = express();

    app.use(express.json());

    app.use(cookieParser());

    app.use("/api/admin", router);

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

        const address = server.address();

        const base =
            "http://127.0.0.1:" + address.port;

        return await callback(base);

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

async function request(base, path, options = {}) {

    const response = await fetch(

        base + path,

        {

            ...options,

            signal: AbortSignal.timeout(10000)

        }

    );

    return {

        status: response.status,

        headers: response.headers,

        body: await response.json()

    };

}

function assertDenied(result, status) {

    assert.equal(result.status, status);

    assert.equal(result.body.success, false);

    assert.equal(result.body.data, undefined);

    assert.match(

        result.headers.get("cache-control"),

        /no-store/

    );

    assert.equal(

        result.headers.get("pragma"),

        "no-cache"

    );

    assert.equal(

        result.headers.get("expires"),

        "0"

    );

}

// ========================================
// ANONYMOUS HTTP REQUESTS
// ========================================

for (const path of [

    "/api/admin/me",

    "/api/admin/stats",

    "/api/admin/users",

    "/api/admin/users?search=Demo",

    "/api/admin/users?status=active",

    "/api/admin/users?page=2&limit=2",

    "/api/admin/users?sort=name_asc",

    "/api/admin/users?page=0",

    "/api/admin/users/1",

    "/api/admin/users/invalid",

    "/api/admin/users/0",

    "/api/admin/unknown-endpoint"

]) {

    test("Anonymous request denied: " + path, async () => {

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
// ORIGIN PROTECTION
// ========================================

for (const path of [

    "/api/admin/users",

    "/api/admin/users/1"

]) {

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

    test("Untrusted origin denied: " + path, async () => {

        await withServer(async base => {

            const result = await request(

                base,

                path,

                {

                    headers: {

                        Origin:
                            "https://untrusted.example"

                    }

                }

            );

            assertDenied(result, 403);

        });

    });

    test("Trusted origin still requires login: " + path, async () => {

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
// UNSUPPORTED WRITE METHODS
// ========================================

for (const method of [

    "POST",
    "PATCH",
    "PUT",
    "DELETE"

]) {

    test("No user write route: " + method, async () => {

        const layers = router.stack.filter(

            layer =>
                layer.route &&
                [

                    "/users",
                    "/users/:id"

                ].includes(layer.route.path)

        );

        for (const layer of layers) {

            assert.equal(

                Boolean(

                    layer.route.methods[
                        method.toLowerCase()
                    ]

                ),

                false

            );

        }

        await withServer(async base => {

            const result = await request(

                base,

                "/api/admin/users/1",

                { method }

            );

            assertDenied(result, 401);

        });

    });

}