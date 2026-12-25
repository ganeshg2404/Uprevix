"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    isLocalAdminEnvironment,
    hasAdminAccess,
    isAllowedAdminOrigin
} = require("../utils/adminHelpers");

const {
    requireAdmin
} = require("../middleware/requireAdmin");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    SAFE_USER_FIELDS
} = require("../utils/adminUserHelpers");

const {
    ADMIN_STATISTICS_FIELDS,
    validateAdminStatistics
} = require("../utils/adminStatisticsHelpers");

assert.equal(
    isLocalAdminEnvironment(),
    true,
    "Local demo environment required"
);

// ========================================
// FICTIONAL ADMIN FIXTURE
// ========================================

const admin = Object.freeze({

    id: 100,
    name: "Demo Admin",
    email: "admin-demo@example.com",
    role: "admin",
    status: "active"

});

function makeRequest(overrides = {}) {

    return {

        user: { ...admin },

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {},

        ...overrides

    };

}

// ========================================
// MIDDLEWARE TEST RUNNER
// ========================================

function runMiddleware(middleware, req) {

    const result = {

        status: 200,
        body: null,
        headers: {},
        nextCalls: 0

    };

    const res = {

        status(code) {

            result.status = code;

            return this;

        },

        json(body) {

            result.body = body;

            return this;

        },

        setHeader(name, value) {

            result.headers[
                name.toLowerCase()
            ] = String(value);

            return this;

        }

    };

    middleware(req, res, () => {

        result.nextCalls++;

    });

    return result;

}

function assertDenied(result, status) {

    assert.equal(result.status, status);

    assert.equal(result.nextCalls, 0);

    assert.equal(result.body.success, false);

    assert.deepEqual(

        Object.keys(result.body).sort(),

        ["message", "success"]

    );

}

function assertCacheProtection(result) {

    assert.match(

        result.headers["cache-control"],

        /no-store/

    );

    assert.match(

        result.headers["cache-control"],

        /private/

    );

    assert.equal(

        result.headers["pragma"],

        "no-cache"

    );

    assert.equal(

        result.headers["expires"],

        "0"

    );

}

// ========================================
// AUTHORIZED FICTIONAL ADMIN
// ========================================

test("Authorized local admin accepted", () => {

    const req = makeRequest();

    assert.equal(hasAdminAccess(req), true);

    const result =
        runMiddleware(requireAdmin, req);

    assert.equal(result.nextCalls, 1);

});

// ========================================
// INVALID ACCOUNT REGRESSION
// ========================================

const invalidAccounts = [

    {
        ...admin,
        role: "user"
    },

    {
        ...admin,
        status: "suspended"
    },

    {
        ...admin,
        status: "deleted"
    },

    {
        ...admin,
        email: "other@example.com"
    },

    {
        ...admin,
        id: 0
    },

    {
        ...admin,
        id: -1
    },

    {
        ...admin,
        id: "100"
    },

    {
        ...admin,
        id: 1.5
    },

    {
        ...admin,
        id: 4294967296
    }

];

for (
    const [index, user]
    of invalidAccounts.entries()
) {

    test(

        "Invalid account rejected " + index,

        () => {

            const req =
                makeRequest({ user });

            assert.equal(

                hasAdminAccess(req),

                false

            );

            assertDenied(

                runMiddleware(
                    requireAdmin,
                    req
                ),

                403

            );

        }

    );

}

test("Anonymous admin request rejected", () => {

    const req =
        makeRequest({ user: undefined });

    assertDenied(

        runMiddleware(requireAdmin, req),

        401

    );

});

// ========================================
// LOOPBACK RESTRICTIONS
// ========================================

for (const address of [

    "127.0.0.1",

    "::1",

    "::ffff:127.0.0.1"

]) {

    test(

        "Approved loopback " + address,

        () => {

            const req = makeRequest({

                socket: {

                    remoteAddress: address

                }

            });

            assert.equal(

                hasAdminAccess(req),

                true

            );

            const result =
                runMiddleware(

                    adminSecurity,

                    req

                );

            assert.equal(result.nextCalls, 1);

            assertCacheProtection(result);

        }

    );

}

for (const address of [

    "192.0.2.10",

    "198.51.100.10",

    "203.0.113.10"

]) {

    test(

        "Non-loopback request rejected " + address,

        () => {

            const req = makeRequest({

                socket: {

                    remoteAddress: address

                }

            });

            assert.equal(

                hasAdminAccess(req),

                false

            );

            const result =
                runMiddleware(

                    adminSecurity,

                    req

                );

            assertDenied(result, 403);

            assertCacheProtection(result);

        }

    );

}

// ========================================
// TRUSTED ORIGIN REGRESSION
// ========================================

for (const origin of [

    "http://localhost:5000",

    "http://127.0.0.1:5000",

    "http://localhost:5500",

    "http://127.0.0.1:5500"

]) {

    test(

        "Trusted origin " + origin,

        () => {

            const req = makeRequest({

                headers: {

                    origin,

                    "sec-fetch-site":
                        "same-site"

                }

            });

            assert.equal(

                isAllowedAdminOrigin(req),

                true

            );

            const result =
                runMiddleware(

                    adminSecurity,

                    req

                );

            assert.equal(result.nextCalls, 1);

            assertCacheProtection(result);

        }

    );

}

// ========================================
// UNTRUSTED ORIGIN REGRESSION
// ========================================

for (const origin of [

    "https://untrusted.example",

    "null",

    "http://localhost:9999",

    "https://localhost:5000",

    "http://localhost.example:5000"

]) {

    test(

        "Untrusted origin rejected " + origin,

        () => {

            const req = makeRequest({

                headers: { origin }

            });

            assert.equal(

                isAllowedAdminOrigin(req),

                false

            );

            const result =
                runMiddleware(

                    adminSecurity,

                    req

                );

            assertDenied(result, 403);

            assertCacheProtection(result);

        }

    );

}

test("Cross-site request rejected", () => {

    const req = makeRequest({

        headers: {

            origin:
                "http://localhost:5000",

            "sec-fetch-site":
                "cross-site"

        }

    });

    const result =
        runMiddleware(adminSecurity, req);

    assertDenied(result, 403);

    assertCacheProtection(result);

});

test("Originless same-site request rejected", () => {

    const req = makeRequest({

        headers: {

            "sec-fetch-site":
                "same-site"

        }

    });

    const result =
        runMiddleware(adminSecurity, req);

    assertDenied(result, 403);

    assertCacheProtection(result);

});

// ========================================
// SAFE USER RESPONSE CONTRACT
// ========================================

test("User response has exactly six approved fields", () => {

    assert.deepEqual(

        [...SAFE_USER_FIELDS].sort(),

        [

            "id",

            "name",

            "role",

            "status",

            "createdAt",

            "updatedAt"

        ].sort()

    );

});

for (const field of [

    "email",

    "password",

    "password_hash",

    "token",

    "bio",

    "avatar_url",

    "phone",

    "address"

]) {

    test(

        "Private field excluded: " + field,

        () => {

            assert.equal(

                SAFE_USER_FIELDS.includes(field),

                false

            );

        }

    );

}

// ========================================
// STATISTICS CONTRACT REGRESSION
// ========================================

test("All five statistics groups preserved", () => {

    assert.deepEqual(

        Object.keys(
            ADMIN_STATISTICS_FIELDS
        ).sort(),

        [

            "users",

            "skills",

            "exchanges",

            "sessions",

            "reports"

        ].sort()

    );

});

test("All 22 statistics fields preserved", () => {

    const fields = Object.values(

        ADMIN_STATISTICS_FIELDS

    ).flat();

    assert.equal(fields.length, 22);

    assert.equal(

        new Set(fields).size,

        22

    );

});

test("Complete zero statistics accepted", () => {

    const fixture = {};

    for (const [group, fields] of Object.entries(

        ADMIN_STATISTICS_FIELDS

    )) {

        fixture[group] = {};

        for (const field of fields) {

            fixture[group][field] = 0;

        }

    }

    assert.deepEqual(

        validateAdminStatistics(fixture),

        fixture

    );

});

test("Invalid statistics totals rejected", () => {

    const fixture = {};

    for (const [group, fields] of Object.entries(

        ADMIN_STATISTICS_FIELDS

    )) {

        fixture[group] = {};

        for (const field of fields) {

            fixture[group][field] = 0;

        }

    }

    fixture.users.totalUsers = 5;

    assert.throws(() => {

        validateAdminStatistics(fixture);

    });

});