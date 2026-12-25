"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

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
    validateSuspendUser,
    validateRestoreUser
} = require("../middleware/adminUserStatusValidation");

const {
    suspendUserController,
    restoreUserController
} = require("../controllers/adminUserStatusController");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const routes = [
    {
        path: "/users/:id/suspend",
        validation: validateSuspendUser,
        controller: suspendUserController
    },
    {
        path: "/users/:id/restore",
        validation: validateRestoreUser,
        controller: restoreUserController
    }
];

test("Local development environment", () => {

    assert.ok(isLocalAdminEnvironment());
});

test("Admin router exported", () => {

    assert.equal(typeof router, "function");

    assert.ok(Array.isArray(router.stack));
});

// ========================================
// MIDDLEWARE ORDER
// ========================================

test("Admin security middleware order", () => {

    const handlers = router.stack
        .slice(0, 3)
        .map(layer => layer.handle);

    assert.deepEqual(
        handlers,
        [
            adminSecurity,
            requireAuth,
            requireAdmin
        ]
    );
});

// ========================================
// ROUTE REGISTRATION
// ========================================

for (const item of routes) {

    test(
        item.path + " registered exactly once",
        () => {

            const matches = router.stack.filter(
                layer =>
                    layer.route?.path === item.path
            );

            assert.equal(matches.length, 1);
        }
    );

    test(
        item.path + " PATCH only",
        () => {

            const layer = router.stack.find(
                layer =>
                    layer.route?.path === item.path
            );

            assert.deepEqual(
                Object.keys(layer.route.methods),
                ["patch"]
            );
        }
    );

    test(
        item.path + " correct handler order",
        () => {

            const layer = router.stack.find(
                layer =>
                    layer.route?.path === item.path
            );

            assert.deepEqual(
                layer.route.stack.map(
                    entry => entry.handle
                ),
                [
                    item.validation,
                    item.controller
                ]
            );
        }
    );

    test(
        item.path + " protected by middleware",
        () => {

            const index = router.stack.findIndex(
                layer =>
                    layer.route?.path === item.path
            );

            assert.ok(index >= 3);

            assert.ok(
                index < router.stack.length - 1
            );
        }
    );
}

// ========================================
// ACTUAL LOCAL HTTP TESTS
// ========================================

async function request(path, options = {}) {

    const response = await fetch(
        "http://127.0.0.1:5000/api/admin" + path,
        {
            method: "PATCH",

            headers: {
                "Content-Type": "application/json",
                ...options.headers
            },

            body: JSON.stringify(
                options.body || {
                    reason: "test_moderation",
                    confirm: true
                }
            ),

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

for (const action of ["suspend", "restore"]) {

    const path = "/users/1/" + action;

    test(
        action + " anonymous request denied",
        async () => {

            const result = await request(path);

            assert.equal(result.status, 401);

            assert.equal(
                result.body.success,
                false
            );

            assert.match(
                result.headers.get("cache-control"),
                /no-store/
            );

            assert.match(
                result.headers.get("cache-control"),
                /private/
            );
        }
    );

    test(
        action + " cross-site request denied",
        async () => {

            const result = await request(
                path,
                {
                    headers: {
                        Origin: "https://untrusted.example",
                        "Sec-Fetch-Site": "cross-site"
                    }
                }
            );

            assert.equal(result.status, 403);

            assert.equal(
                result.body.success,
                false
            );
        }
    );

    test(
        action + " invalid ID requires authentication first",
        async () => {

            const result = await request(
                "/users/invalid/" + action
            );

            assert.equal(result.status, 401);
        }
    );

    test(
        action + " invalid confirmation requires authentication",
        async () => {

            const result = await request(
                path,
                {
                    body: {
                        reason: "test_moderation",
                        confirm: false
                    }
                }
            );

            assert.equal(result.status, 401);
        }
    );

    test(
        action + " unexpected query denied",
        async () => {

            const result = await request(
                path + "?unexpected=true"
            );

            assert.equal(result.status, 401);
        }
    );
}

// ========================================
// DATABASE SAFETY
// ========================================

test("Actual admin remains suspended", async () => {

    const [rows] = await pool.execute(

        "SELECT role, status FROM users " +
        "WHERE email = ?",

        ["admin-demo@example.com"]
    );

    assert.equal(rows.length, 1);

    assert.equal(rows[0].role, "admin");

    assert.equal(rows[0].status, "suspended");
});

test("Zero committed moderation records", async () => {

    const [rows] = await pool.query(
        "SELECT COUNT(*) AS total " +
        "FROM moderation_actions"
    );

    assert.equal(Number(rows[0].total), 0);
});

test.after(async () => {

    await pool.end();
});