"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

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
    getCurrentAdmin,
    getAdminDashboardStatistics
} = require("../controllers/adminController");

// ========================================
// ROUTER STRUCTURE
// ========================================

test("Admin router exported", () => {

    assert.equal(
        typeof router,
        "function"
    );

    assert.ok(
        Array.isArray(router.stack)
    );

});

const middleware = router.stack.filter(
    layer => !layer.route
);

const routes = router.stack.filter(
    layer => layer.route
);

// ========================================
// SECURITY MIDDLEWARE ORDER
// ========================================

test("Admin security middleware registered first", () => {

    assert.equal(
        router.stack[0].handle,
        adminSecurity
    );

});

test("Authentication middleware registered second", () => {

    assert.equal(
        router.stack[1].handle,
        requireAuth
    );

});

test("Admin authorization registered third", () => {

    assert.equal(
        router.stack[2].handle,
        requireAdmin
    );

});

test("Security middleware registered only once", () => {

    for (const handler of [

        adminSecurity,

        requireAuth,

        requireAdmin

    ]) {

        assert.equal(

            middleware.filter(
                layer => layer.handle === handler
            ).length,

            1

        );

    }

});

// ========================================
// STATISTICS ROUTE
// ========================================

test("Statistics route registered exactly once", () => {

    assert.equal(

        routes.filter(
            layer => layer.route.path === "/stats"
        ).length,

        1

    );

});

test("Statistics route uses GET only", () => {

    const layer = routes.find(
        item => item.route.path === "/stats"
    );

    assert.deepEqual(

        Object.keys(layer.route.methods),

        ["get"]

    );

});

test("Statistics route uses correct controller", () => {

    const layer = routes.find(
        item => item.route.path === "/stats"
    );

    assert.equal(

        layer.route.stack[0].handle,

        getAdminDashboardStatistics

    );

});

test("Statistics route follows all security middleware", () => {

    const index = router.stack.findIndex(

        layer =>
            layer.route?.path === "/stats"

    );

    assert.ok(index > 2);

});

// ========================================
// EXISTING ADMIN ROUTE REGRESSION
// ========================================

test("Existing admin identity route preserved", () => {

    const layer = routes.find(
        item => item.route.path === "/me"
    );

    assert.ok(layer);

    assert.equal(
        layer.route.methods.get,
        true
    );

    assert.equal(
        layer.route.stack[0].handle,
        getCurrentAdmin
    );

});

test("Unknown endpoint handler remains last", () => {

    const last = router.stack.at(-1);

    assert.equal(last.route, undefined);

    assert.equal(
        typeof last.handle,
        "function"
    );

});

// ========================================
// LIVE HTTP REQUEST HELPER
// ========================================

const BASE = "http://127.0.0.1:5000";

async function request(path, options = {}) {

    const response = await fetch(

        BASE + path,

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

    assert.equal(
        result.body.success,
        false
    );

    assert.equal(
        result.body.data,
        undefined
    );

    assert.equal(
        result.body.user,
        undefined
    );

    assert.match(

        result.headers.get("cache-control") || "",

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
// LIVE AUTHENTICATION TESTS
// ========================================

test("Anonymous statistics request rejected", async () => {

    assertDenied(

        await request("/api/admin/stats"),

        401

    );

});

test("Invalid authentication cookie rejected", async () => {

    assertDenied(

        await request(

            "/api/admin/stats",

            {

                headers: {

                    Cookie:
                        "uprevix_token=invalid-demo-token"

                }

            }

        ),

        401

    );

});

// ========================================
// TRUSTED LOCAL ORIGINS
// ========================================

for (const origin of [

    "http://localhost:5000",

    "http://127.0.0.1:5000",

    "http://localhost:5500",

    "http://127.0.0.1:5500"

]) {

    test(
        "Local origin still requires authentication: " + origin,
        async () => {

            assertDenied(

                await request(

                    "/api/admin/stats",

                    {

                        headers: {

                            Origin: origin

                        }

                    }

                ),

                401

            );

        }
    );

}

// ========================================
// ORIGIN SECURITY
// ========================================

test("Untrusted origin rejected", async () => {

    assertDenied(

        await request(

            "/api/admin/stats",

            {

                headers: {

                    Origin:
                        "https://untrusted.example"

                }

            }

        ),

        403

    );

});

test("Cross-site request rejected", async () => {

    assertDenied(

        await request(

            "/api/admin/stats",

            {

                headers: {

                    "Sec-Fetch-Site":
                        "cross-site"

                }

            }

        ),

        403

    );

});

test("Cross-site request with trusted origin rejected", async () => {

    assertDenied(

        await request(

            "/api/admin/stats",

            {

                headers: {

                    Origin:
                        "http://localhost:5500",

                    "Sec-Fetch-Site":
                        "cross-site"

                }

            }

        ),

        403

    );

});

// ========================================
// UNSUPPORTED HTTP METHODS
// ========================================

for (const method of [

    "POST",

    "PUT",

    "PATCH",

    "DELETE"

]) {

    test(
        "Anonymous " + method + " request rejected",
        async () => {

            assertDenied(

                await request(

                    "/api/admin/stats",

                    { method }

                ),

                401

            );

        }
    );

}

// ========================================
// EXISTING API REGRESSION
// ========================================

test("Existing admin identity endpoint protected", async () => {

    assertDenied(

        await request("/api/admin/me"),

        401

    );

});

test("Unknown admin endpoint protected", async () => {

    assertDenied(

        await request(
            "/api/admin/unknown-demo-endpoint"
        ),

        401

    );

});

test("Existing user dashboard remains protected", async () => {

    const result = await request(
        "/api/dashboard/stats"
    );

    assert.equal(result.status, 401);

    assert.equal(
        result.body.success,
        false
    );

});

test("Backend health endpoint working", async () => {

    const result = await request(
        "/api/health"
    );

    assert.equal(result.status, 200);

    assert.equal(
        result.body.success,
        true
    );

});

test("Database health endpoint working", async () => {

    const result = await request(
        "/api/health/database"
    );

    assert.equal(result.status, 200);

    assert.equal(
        result.body.success,
        true
    );

});
