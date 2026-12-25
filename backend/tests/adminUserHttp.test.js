"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    requireAdmin
} = require("../middleware/requireAdmin");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    SAFE_USER_FIELDS
} = require("../utils/adminUserHelpers");

const {
    createAdminUserController
} = require("../controllers/adminUserController");

const {
    getFilteredAdminUsers,
    getAdminUserDetails
} = require("../services/adminUserService");

// ========================================
// FICTIONAL TEST IDENTITIES
// ========================================

const admin = Object.freeze({

    id: 100,
    name: "Demo Admin",
    email: "admin-demo@example.com",
    role: "admin",
    status: "active"

});

function makeUser(overrides = {}) {

    return {

        id: 1,

        name: "Demo User",

        email: "test@example.com",

        role: "user",

        status: "active",

        created_at:
            new Date("2026-01-01T10:00:00Z"),

        updated_at:
            new Date("2026-01-02T10:00:00Z"),

        ...overrides

    };

}

// ========================================
// MOCK DATABASE
// ========================================

function makeDatabase(options = {}) {

    const events = [];

    const calls = [];

    const rows = options.rows === undefined
        ? [makeUser()]
        : options.rows;

    const adminRows =
        options.adminRows === undefined
            ? [{ ...admin }]
            : options.adminRows;

    function failAt(stage) {

        if (options.fail === stage) {

            throw new Error(
                "PRIVATE_DATABASE_ERROR"
            );

        }

    }

    const connection = {

        async query(sql) {

            if (
                sql.startsWith("SET TRANSACTION")
            ) {

                events.push("isolation");

                failAt("isolation");

            } else {

                events.push("snapshot");

                assert.match(sql, /READ ONLY/);

                failAt("snapshot");

            }

            return [[], []];

        },

        async execute(sql, params) {

            calls.push({ sql, params });

            if (
                sql.startsWith(
                    "SELECT id, name, email, role, status FROM users"
                )
            ) {

                events.push("admin-recheck");

                failAt("admin-recheck");

                assert.deepEqual(
                    params,
                    [admin.id]
                );

                return [adminRows, []];

            }

            if (sql.startsWith("SELECT COUNT")) {

                events.push("count");

                failAt("count");

                return [[{

                    total: rows.length

                }], []];

            }

            events.push("users");

            failAt("users");

            return [rows, []];

        },

        async commit() {

            events.push("commit");

            failAt("commit");

        },

        async rollback() {

            events.push("rollback");

            if (options.rollbackFailure) {

                throw new Error(
                    "PRIVATE_ROLLBACK_ERROR"
                );

            }

        },

        release() {

            events.push("release");

        },

        destroy() {

            events.push("destroy");

        }

    };

    return {

        events,

        calls,

        pool: {

            async getConnection() {

                events.push("acquire");

                failAt("acquire");

                return connection;

            }

        }

    };

}

// ========================================
// ISOLATED HTTP TEST SERVER
// ========================================

async function withServer(
    options,
    callback
) {

    assert.equal(
        isLocalAdminEnvironment(),
        true
    );

    const database =
        makeDatabase(options.database || {});

    const controller =
        createAdminUserController({

            pool: database.pool,

            getFilteredAdminUsers,

            getAdminUserDetails

        });

    const app = express();

    const router = express.Router();

    router.use(adminSecurity);

    // Test-only identity fixture.
    // Never add this middleware to app.js
    // or production routes.

    router.use((req, res, next) => {

        req.user =
            options.user === undefined
                ? { ...admin }
                : options.user;

        if (!req.user) {

            return res.status(401).json({

                success: false,

                message:
                    "Authentication required"

            });

        }

        next();

    });

    router.use(requireAdmin);

    router.get(
        "/users",
        controller.getUsers
    );

    router.get(
        "/users/:id",
        controller.getUserDetails
    );

    router.use((req, res) => {

        return res.status(404).json({

            success: false,

            message:
                "Admin endpoint not found"

        });

    });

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

        const base =
            "http://127.0.0.1:" +
            server.address().port;

        await callback(base, database);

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
// HTTP REQUEST HELPER
// ========================================

async function request(
    base,
    path,
    options = {}
) {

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
// RESPONSE ASSERTIONS
// ========================================

function assertCache(result) {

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

}

function assertError(result, status) {

    assert.equal(result.status, status);

    assert.equal(
        result.body.success,
        false
    );

    assert.deepEqual(

        Object.keys(result.body).sort(),

        ["message", "success"]

    );

    assert.doesNotMatch(

        JSON.stringify(result.body),

        /PRIVATE_|password_hash|stackTrace/

    );

    assertCache(result);

}

function assertSafeUser(user) {

    assert.deepEqual(

        Object.keys(user).sort(),

        [...SAFE_USER_FIELDS].sort()

    );

    for (const field of [

        "email",
        "password_hash",
        "password",
        "token",
        "bio",
        "avatar_url"

    ]) {

        assert.equal(

            Object.hasOwn(user, field),

            false

        );

    }

}

// ========================================
// AUTHORIZED LISTING
// ========================================

test("Authorized listing returns HTTP 200", async () => {

    await withServer({}, async base => {

        const result = await request(

            base,

            "/api/admin/users"

        );

        assert.equal(result.status, 200);

        assert.equal(
            result.body.success,
            true
        );

        assert.equal(result.body.count, 1);

        assert.equal(result.body.total, 1);

        assert.equal(
            result.body.data[0].id,
            1
        );

        assertSafeUser(result.body.data[0]);

        assertCache(result);

    });

});

test("Listing response structure verified", async () => {

    await withServer({}, async base => {

        const result = await request(

            base,

            "/api/admin/users"

        );

        assert.equal(result.status, 200);

        assert.deepEqual(

            Object.keys(result.body).sort(),

            [

                "success",
                "message",
                "count",
                "total",
                "filters",
                "pagination",
                "data"

            ].sort()

        );

    });

});

test("Empty listing returns HTTP 200", async () => {

    await withServer(

        {

            database: { rows: [] }

        },

        async base => {

            const result = await request(

                base,

                "/api/admin/users"

            );

            assert.equal(result.status, 200);

            assert.equal(result.body.count, 0);

            assert.equal(result.body.total, 0);

            assert.deepEqual(
                result.body.data,
                []
            );

            assertCache(result);

        }

    );

});

test("Validated filters reach listing service", async () => {

    await withServer({}, async (base, database) => {

        const result = await request(

            base,

            "/api/admin/users" +

            "?search=Demo&status=active" +

            "&sort=oldest&page=1&limit=1"

        );

        assert.equal(result.status, 200);

        assert.equal(
            result.body.filters.search,
            "Demo"
        );

        assert.equal(
            result.body.filters.status,
            "active"
        );

        assert.equal(
            result.body.filters.sort,
            "oldest"
        );

        assert.equal(
            result.body.pagination.limit,
            1
        );

        assert.deepEqual(

            database.calls.at(-1)
                .params.slice(-2),

            [1, 0]

        );

    });

});

test("Listing transaction sequence verified", async () => {

    await withServer({}, async (base, database) => {

        const result = await request(

            base,

            "/api/admin/users"

        );

        assert.equal(result.status, 200);

        assert.deepEqual(

            database.events,

            [

                "acquire",
                "isolation",
                "snapshot",
                "admin-recheck",
                "count",
                "users",
                "commit",
                "release"

            ]

        );

    });

});

// ========================================
// AUTHORIZED INDIVIDUAL DETAILS
// ========================================

test("Authorized details returns HTTP 200", async () => {

    await withServer({}, async base => {

        const result = await request(

            base,

            "/api/admin/users/1"

        );

        assert.equal(result.status, 200);

        assert.equal(
            result.body.success,
            true
        );

        assert.equal(result.body.data.id, 1);

        assertSafeUser(result.body.data);

        assertCache(result);

    });

});

test("Details response structure verified", async () => {

    await withServer({}, async base => {

        const result = await request(

            base,

            "/api/admin/users/1"

        );

        assert.equal(result.status, 200);

        assert.deepEqual(

            Object.keys(result.body).sort(),

            ["data", "message", "success"]

        );

    });

});

test("Missing user returns HTTP 404", async () => {

    await withServer(

        {

            database: { rows: [] }

        },

        async base => {

            const result = await request(

                base,

                "/api/admin/users/999"

            );

            assertError(result, 404);

        }

    );

});

test("Suspended user details supported", async () => {

    await withServer(

        {

            database: {

                rows: [

                    makeUser({

                        status: "suspended"

                    })

                ]

            }

        },

        async base => {

            const result = await request(

                base,

                "/api/admin/users/1"

            );

            assert.equal(result.status, 200);

            assert.equal(

                result.body.data.status,

                "suspended"

            );

            assertSafeUser(result.body.data);

        }

    );

});

test("Deleted user identity remains masked", async () => {

    await withServer(

        {

            database: {

                rows: [

                    makeUser({

                        name: "PRIVATE_ORIGINAL_NAME",

                        status: "deleted"

                    })

                ]

            }

        },

        async base => {

            const result = await request(

                base,

                "/api/admin/users/1"

            );

            assert.equal(result.status, 200);

            assert.equal(

                result.body.data.name,

                "Deleted user"

            );

            assert.doesNotMatch(

                JSON.stringify(result.body),

                /PRIVATE_ORIGINAL_NAME/

            );

        }

    );

});

test("Details transaction sequence verified", async () => {

    await withServer({}, async (base, database) => {

        const result = await request(

            base,

            "/api/admin/users/1"

        );

        assert.equal(result.status, 200);

        assert.deepEqual(

            database.events,

            [

                "acquire",
                "isolation",
                "snapshot",
                "admin-recheck",
                "users",
                "commit",
                "release"

            ]

        );

    });

});

// ========================================
// INVALID AUTHORIZED LISTING REQUESTS
// ========================================

for (const query of [

    "?page=0",

    "?limit=101",

    "?page=1&page=2",

    "?status=unknown",

    "?sort=unknown",

    "?role=admin",

    "?email=test@example.com"

]) {

    test("Invalid authorized query: " + query, async () => {

        await withServer({}, async (base, database) => {

            const result = await request(

                base,

                "/api/admin/users" + query

            );

            assertError(result, 400);

            assert.deepEqual(
                database.events,
                []
            );

        });

    });

}

// ========================================
// INVALID AUTHORIZED DETAIL REQUESTS
// ========================================

for (const id of [

    "0",

    "-1",

    "01",

    "invalid",

    "4294967296"

]) {

    test("Invalid authorized user ID: " + id, async () => {

        await withServer({}, async (base, database) => {

            const result = await request(

                base,

                "/api/admin/users/" + id

            );

            assertError(result, 400);

            assert.deepEqual(
                database.events,
                []
            );

        });

    });

}

test("Unexpected details query rejected", async () => {

    await withServer({}, async (base, database) => {

        const result = await request(

            base,

            "/api/admin/users/1?extra=true"

        );

        assertError(result, 400);

        assert.deepEqual(database.events, []);

    });

});

// ========================================
// AUTHORIZATION TESTS
// ========================================

for (const item of [

    {

        label: "Anonymous",

        user: null,

        status: 401

    },

    {

        label: "Normal user",

        user: {

            ...admin,

            role: "user"

        },

        status: 403

    },

    {

        label: "Suspended admin",

        user: {

            ...admin,

            status: "suspended"

        },

        status: 403

    },

    {

        label: "Deleted admin",

        user: {

            ...admin,

            status: "deleted"

        },

        status: 403

    },

    {

        label: "Non-designated admin",

        user: {

            ...admin,

            email: "other@example.com"

        },

        status: 403

    }

]) {

    for (const path of [

        "/api/admin/users",

        "/api/admin/users/1"

    ]) {

        test(item.label + " denied: " + path, async () => {

            await withServer(

                { user: item.user },

                async (base, database) => {

                    const result = await request(

                        base,

                        path

                    );

                    assertError(

                        result,

                        item.status

                    );

                    assert.deepEqual(

                        database.events,

                        []

                    );

                }

            );

        });

    }

}

// ========================================
// DATABASE ADMIN RECHECK
// ========================================

for (const path of [

    "/api/admin/users",

    "/api/admin/users/1"

]) {

    test("Database suspended admin denied: " + path, async () => {

        await withServer(

            {

                database: {

                    adminRows: [

                        {

                            ...admin,

                            status: "suspended"

                        }

                    ]

                }

            },

            async (base, database) => {

                const result = await request(

                    base,

                    path

                );

                assertError(result, 403);

                assert.equal(

                    database.events.includes("users"),

                    false

                );

                assert.equal(

                    database.events.includes("count"),

                    false

                );

                assert.equal(

                    database.events.at(-1),

                    "release"

                );

            }

        );

    });

}

// ========================================
// ORIGIN PROTECTION
// ========================================

for (const path of [

    "/api/admin/users",

    "/api/admin/users/1"

]) {

    test("Authorized cross-site request denied: " + path, async () => {

        await withServer({}, async (base, database) => {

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

            assertError(result, 403);

            assert.deepEqual(database.events, []);

        });

    });

    test("Authorized trusted origin accepted: " + path, async () => {

        await withServer({}, async base => {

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

            assert.equal(result.status, 200);

            assertCache(result);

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

    for (const path of [

        "/api/admin/users",

        "/api/admin/users/1"

    ]) {

        test("Authorized unsupported " + method + " " + path, async () => {

            await withServer({}, async (base, database) => {

                const result = await request(

                    base,

                    path,

                    { method }

                );

                assertError(result, 404);

                assert.deepEqual(

                    database.events,

                    []

                );

            });

        });

    }

}

// ========================================
// PRIVATE FIELD EXCLUSION
// ========================================

for (const path of [

    "/api/admin/users",

    "/api/admin/users/1"

]) {

    test("Private fields excluded: " + path, async () => {

        await withServer(

            {

                database: {

                    rows: [

                        makeUser({

                            password_hash:
                                "PRIVATE_HASH",

                            token:
                                "PRIVATE_TOKEN",

                            bio:
                                "PRIVATE_BIO"

                        })

                    ]

                }

            },

            async base => {

                const result = await request(

                    base,

                    path

                );

                assert.equal(result.status, 200);

                assert.doesNotMatch(

                    JSON.stringify(result.body),

                    /PRIVATE_|test@example.com/

                );

                const users =
                    Array.isArray(result.body.data)

                        ? result.body.data

                        : [result.body.data];

                users.forEach(assertSafeUser);

            }

        );

    });

}

// ========================================
// DATABASE FAILURE RESPONSES
// ========================================

for (const path of [

    "/api/admin/users",

    "/api/admin/users/1"

]) {

    test("Database failure returns safe HTTP 500: " + path, async () => {

        await withServer(

            {

                database: {

                    fail: "users"

                }

            },

            async (base, database) => {

                const result = await request(

                    base,

                    path

                );

                assertError(result, 500);

                assert.ok(

                    database.events.includes("rollback")

                );

                assert.equal(

                    database.events.at(-1),

                    "release"

                );

            }

        );

    });

}