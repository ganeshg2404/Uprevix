"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {

    createAdminUserController,

    runAdminUserRead,

    getUsers,

    getUserDetails

} = require("../controllers/adminUserController");

const {

    getFilteredAdminUsers,

    getAdminUserDetails

} = require("../services/adminUserService");

const {
    SAFE_USER_FIELDS
} = require("../utils/adminUserHelpers");

// ========================================
// FICTIONAL FIXTURES
// ========================================

const admin = {

    id: 100,

    name: "Demo Admin",

    email: "admin-demo@example.com",

    role: "admin",

    status: "active"

};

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
// MOCK REQUEST
// ========================================

function makeRequest(overrides = {}) {

    return {

        user: { ...admin },

        socket: {

            remoteAddress: "127.0.0.1"

        },

        headers: {},

        originalUrl: "/api/admin/users",

        params: { id: "1" },

        ...overrides

    };

}

// ========================================
// MOCK RESPONSE
// ========================================

function makeResponse() {

    return {

        statusCode: 200,

        body: null,

        headers: {},

        jsonCalls: 0,

        setHeader(name, value) {

            this.headers[
                name.toLowerCase()
            ] = String(value);

            return this;

        },

        status(code) {

            this.statusCode = code;

            return this;

        },

        json(body) {

            this.body = body;

            this.jsonCalls++;

            return this;

        }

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

            if (sql.startsWith("SET TRANSACTION")) {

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

        connection,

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
// TEST EXECUTION HELPER
// ========================================

async function invoke(
    method,
    requestOverrides = {},
    databaseOptions = {}
) {

    const database =
        makeDatabase(databaseOptions);

    const controller =
        createAdminUserController({

            pool: database.pool,

            getFilteredAdminUsers,

            getAdminUserDetails

        });

    const req = makeRequest(

        requestOverrides

    );

    const res = makeResponse();

    await controller[method](req, res);

    assert.equal(res.jsonCalls, 1);

    return {

        res,

        database

    };

}

function assertSafeError(
    res,
    expectedStatus
) {

    assert.equal(

        res.statusCode,

        expectedStatus

    );

    assert.equal(res.body.success, false);

    assert.deepEqual(

        Object.keys(res.body).sort(),

        ["message", "success"]

    );

    assert.doesNotMatch(

        JSON.stringify(res.body),

        /PRIVATE_|password_hash|SELECT FROM/

    );

}

function assertCacheHeaders(res) {

    assert.match(

        res.headers["cache-control"],

        /no-store/

    );

    assert.equal(

        res.headers.pragma,

        "no-cache"

    );

    assert.equal(

        res.headers.expires,

        "0"

    );

}

// ========================================
// EXPORTS
// ========================================

test("Default controllers exported", () => {

    assert.equal(typeof getUsers, "function");

    assert.equal(
        typeof getUserDetails,
        "function"
    );

});

test("Controller factory exported", () => {

    assert.equal(

        typeof createAdminUserController,

        "function"

    );

});

// ========================================
// LISTING SUCCESS
// ========================================

test("Authorized listing returns HTTP 200", async () => {

    const { res } = await invoke("getUsers");

    assert.equal(res.statusCode, 200);

    assert.equal(res.body.success, true);

    assert.equal(res.body.count, 1);

    assert.equal(res.body.total, 1);

    assert.equal(res.body.data[0].id, 1);

    assertCacheHeaders(res);

});

test("Listing preserves exact safe fields", async () => {

    const { res } = await invoke("getUsers");

    assert.deepEqual(

        Object.keys(res.body.data[0]),

        SAFE_USER_FIELDS

    );

});

test("Validated filters reach service", async () => {

    const { res, database } = await invoke(

        "getUsers",

        {

            originalUrl:

                "/api/admin/users" +

                "?search=Demo&status=active" +

                "&sort=oldest&page=1&limit=1"

        }

    );

    assert.equal(res.statusCode, 200);

    assert.equal(

        res.body.filters.search,

        "Demo"

    );

    assert.equal(

        res.body.filters.status,

        "active"

    );

    assert.equal(

        res.body.filters.sort,

        "oldest"

    );

    assert.equal(

        res.body.pagination.limit,

        1

    );

    assert.deepEqual(

        database.calls.at(-1).params.slice(-2),

        [1, 0]

    );

});

test("Empty listing returns HTTP 200", async () => {

    const { res } = await invoke(

        "getUsers",

        {},

        { rows: [] }

    );

    assert.equal(res.statusCode, 200);

    assert.equal(res.body.total, 0);

    assert.deepEqual(res.body.data, []);

});

test("Listing transaction sequence correct", async () => {

    const { database } = await invoke(

        "getUsers"

    );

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

// ========================================
// INDIVIDUAL DETAILS SUCCESS
// ========================================

test("Authorized details returns HTTP 200", async () => {

    const { res } = await invoke(

        "getUserDetails"

    );

    assert.equal(res.statusCode, 200);

    assert.equal(res.body.success, true);

    assert.equal(res.body.data.id, 1);

    assertCacheHeaders(res);

});

test("Details preserves exact safe fields", async () => {

    const { res } = await invoke(

        "getUserDetails"

    );

    assert.deepEqual(

        Object.keys(res.body.data),

        SAFE_USER_FIELDS

    );

});

test("Missing user returns HTTP 404", async () => {

    const { res, database } = await invoke(

        "getUserDetails",

        {},

        { rows: [] }

    );

    assertSafeError(res, 404);

    assert.equal(

        res.body.message,

        "User not found"

    );

    assert.ok(

        database.events.includes("commit")

    );

    assert.ok(

        database.events.includes("release")

    );

});

test("Deleted user name remains masked", async () => {

    const { res } = await invoke(

        "getUserDetails",

        {},

        {

            rows: [

                makeUser({

                    name: "PRIVATE_ORIGINAL_NAME",

                    status: "deleted"

                })

            ]

        }

    );

    assert.equal(res.statusCode, 200);

    assert.equal(

        res.body.data.name,

        "Deleted user"

    );

    assert.doesNotMatch(

        JSON.stringify(res.body),

        /PRIVATE_ORIGINAL_NAME/

    );

});

test("Suspended user details supported", async () => {

    const { res } = await invoke(

        "getUserDetails",

        {},

        {

            rows: [

                makeUser({

                    status: "suspended"

                })

            ]

        }

    );

    assert.equal(res.statusCode, 200);

    assert.equal(

        res.body.data.status,

        "suspended"

    );

});

test("Details transaction sequence correct", async () => {

    const { database } = await invoke(

        "getUserDetails"

    );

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

// ========================================
// AUTHORIZATION TESTS
// ========================================

const deniedRequests = [

    {

        label: "Anonymous request",

        overrides: { user: null },

        status: 401

    },

    {

        label: "Normal user",

        overrides: {

            user: {

                ...admin,

                role: "user"

            }

        },

        status: 403

    },

    {

        label: "Suspended admin",

        overrides: {

            user: {

                ...admin,

                status: "suspended"

            }

        },

        status: 403

    },

    {

        label: "Deleted admin",

        overrides: {

            user: {

                ...admin,

                status: "deleted"

            }

        },

        status: 403

    },

    {

        label: "Non-designated admin",

        overrides: {

            user: {

                ...admin,

                email: "other@example.com"

            }

        },

        status: 403

    },

    {

        label: "Non-loopback request",

        overrides: {

            socket: {

                remoteAddress: "192.0.2.10"

            }

        },

        status: 403

    },

    {

        label: "Cross-site request",

        overrides: {

            headers: {

                origin: "https://untrusted.example",

                "sec-fetch-site": "cross-site"

            }

        },

        status: 403

    }

];

for (const method of [

    "getUsers",

    "getUserDetails"

]) {

    for (const item of deniedRequests) {

        test(

            method + ": " + item.label,

            async () => {

                const { res, database } =

                    await invoke(

                        method,

                        item.overrides

                    );

                assertSafeError(

                    res,

                    item.status

                );

                assertCacheHeaders(res);

                assert.equal(

                    database.events.length,

                    0

                );

            }

        );

    }

}

// ========================================
// INVALID LISTING REQUESTS
// ========================================

for (const query of [

    "?page=0",

    "?limit=101",

    "?status=unknown",

    "?sort=invalid",

    "?page=1&page=2",

    "?email=test@example.com",

    "?role=admin"

]) {

    test(

        "Invalid listing: " + query,

        async () => {

            const { res, database } =

                await invoke(

                    "getUsers",

                    {

                        originalUrl:

                            "/api/admin/users" +

                            query

                    }

                );

            assertSafeError(res, 400);

            assert.equal(

                database.events.length,

                0

            );

        }

    );

}

// ========================================
// INVALID DETAILS REQUESTS
// ========================================

for (const id of [

    undefined,

    "0",

    "-1",

    "01",

    "invalid",

    "4294967296"

]) {

    test(

        "Invalid details ID: " + id,

        async () => {

            const { res, database } =

                await invoke(

                    "getUserDetails",

                    { params: { id } }

                );

            assertSafeError(res, 400);

            assert.equal(

                database.events.length,

                0

            );

        }

    );

}

test("Details query parameters rejected", async () => {

    const { res, database } = await invoke(

        "getUserDetails",

        {

            originalUrl:

                "/api/admin/users/1?extra=true"

        }

    );

    assertSafeError(res, 400);

    assert.equal(database.events.length, 0);

});

// ========================================
// DATABASE ADMIN RECHECK
// ========================================

for (const method of [

    "getUsers",

    "getUserDetails"

]) {

    for (const [index, adminRows] of [

        [],

        [{ ...admin, status: "suspended" }],

        [{ ...admin, status: "deleted" }],

        [{ ...admin, role: "user" }],

        [{ ...admin, id: 101 }],

        [{ ...admin, email: "other@example.com" }]

    ].entries()) {

        test(

            method + ": admin recheck " + index,

            async () => {

                const { res, database } =

                    await invoke(

                        method,

                        {},

                        { adminRows }

                    );

                assertSafeError(res, 403);

                assert.equal(

                    database.events.includes("users"),

                    false

                );

                assert.equal(

                    database.events.includes("count"),

                    false

                );

                assert.ok(

                    database.events.includes("release")

                );

            }

        );

    }

}

// ========================================
// DATABASE FAILURE TESTS
// ========================================

for (const method of [

    "getUsers",

    "getUserDetails"

]) {

    for (const stage of [

        "acquire",

        "isolation",

        "snapshot",

        "admin-recheck",

        "users",

        "commit"

    ]) {

        test(

            method + ": failure at " + stage,

            async () => {

                const { res, database } =

                    await invoke(

                        method,

                        {},

                        { fail: stage }

                    );

                assertSafeError(res, 500);

                assertCacheHeaders(res);

                if (stage === "acquire") {

                    assert.deepEqual(

                        database.events,

                        ["acquire"]

                    );

                } else {

                    assert.ok(

                        database.events.includes(

                            "rollback"

                        )

                    );

                    assert.equal(

                        database.events.at(-1),

                        "release"

                    );

                }

            }

        );

    }

}

test("Count query failure handled safely", async () => {

    const { res, database } = await invoke(

        "getUsers",

        {},

        { fail: "count" }

    );

    assertSafeError(res, 500);

    assert.ok(

        database.events.includes("rollback")

    );

});

test("Rollback failure destroys connection", async () => {

    const { res, database } = await invoke(

        "getUsers",

        {},

        {

            fail: "users",

            rollbackFailure: true

        }

    );

    assertSafeError(res, 500);

    assert.equal(

        database.events.at(-1),

        "destroy"

    );

    assert.equal(

        database.events.includes("release"),

        false

    );

});

// ========================================
// PRIVACY AND SERVICE REGRESSION
// ========================================

for (const method of [

    "getUsers",

    "getUserDetails"

]) {

    test(

        method + ": private fields excluded",

        async () => {

            const { res } = await invoke(

                method,

                {},

                {

                    rows: [

                        makeUser({

                            password_hash: "PRIVATE_HASH",

                            token: "PRIVATE_TOKEN",

                            bio: "PRIVATE_BIO"

                        })

                    ]

                }

            );

            assert.equal(res.statusCode, 200);

            assert.doesNotMatch(

                JSON.stringify(res.body),

                /PRIVATE_|test@example.com/

            );

        }

    );

    test(

        method + ": unexpected admin row rejected",

        async () => {

            const { res } = await invoke(

                method,

                {},

                {

                    rows: [

                        makeUser({

                            role: "admin"

                        })

                    ]

                }

            );

            assertSafeError(res, 500);

        }

    );

}

// ========================================
// PRODUCTION ENVIRONMENT REJECTION
// ========================================

test("Production controller access rejected", async () => {

    const original = process.env.NODE_ENV;

    try {

        process.env.NODE_ENV = "production";

        const { res, database } = await invoke(

            "getUsers"

        );

        assertSafeError(res, 403);

        assert.equal(

            database.events.length,

            0

        );

    } finally {

        if (original === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = original;

        }

    }

});

// ========================================
// TRANSACTION HELPER
// ========================================

test("Transaction returns callback result", async () => {

    const database = makeDatabase();

    const result = await runAdminUserRead(

        database.pool,

        async connection => {

            assert.equal(

                connection,

                database.connection

            );

            return "success";

        }

    );

    assert.equal(result, "success");

    assert.deepEqual(

        database.events,

        [

            "acquire",

            "isolation",

            "snapshot",

            "commit",

            "release"

        ]

    );

});

test("Callback failure rolls back transaction", async () => {

    const database = makeDatabase();

    await assert.rejects(

        () => runAdminUserRead(

            database.pool,

            async () => {

                throw new Error(

                    "Mock callback failure"

                );

            }

        ),

        /Mock callback failure/

    );

    assert.deepEqual(

        database.events,

        [

            "acquire",

            "isolation",

            "snapshot",

            "rollback",

            "release"

        ]

    );

});