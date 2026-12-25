"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    SAFE_USER_FIELDS
} = require("../utils/adminUserHelpers");

const {
    createAdminUserController,
    runAdminUserRead
} = require("../controllers/adminUserController");

const {
    getFilteredAdminUsers,
    getAdminUserDetails
} = require("../services/adminUserService");

assert.equal(
    isLocalAdminEnvironment(),
    true
);

// ========================================
// FICTIONAL FIXTURES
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
// MOCK DATABASE FAILURE ENGINE
// ========================================

function makeDatabase(options = {}) {

    const events = [];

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
                "PRIVATE_DATABASE_ERROR_" + stage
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
// MOCK REQUEST AND RESPONSE
// ========================================

function makeRequest(mode) {

    return {

        user: { ...admin },

        socket: {

            remoteAddress: "127.0.0.1"

        },

        headers: {},

        query: {},

        params: mode === "details"

            ? { id: "1" }

            : {},

        originalUrl: mode === "details"

            ? "/api/admin/users/1"

            : "/api/admin/users",

        url: mode === "details"

            ? "/users/1"

            : "/users"

    };

}

function makeResponse() {

    const result = {

        status: 200,

        body: null,

        headers: {},

        sends: 0

    };

    const res = {

        setHeader(name, value) {

            result.headers[
                name.toLowerCase()
            ] = value;

            return this;

        },

        status(code) {

            result.status = code;

            return this;

        },

        json(body) {

            result.body = body;

            result.sends++;

            return this;

        }

    };

    return { res, result };

}

// ========================================
// CONTROLLER EXECUTION
// ========================================

async function executeController(
    mode,
    options = {}
) {

    const database =
        makeDatabase(options);

    const controller =
        createAdminUserController({

            pool: database.pool,

            getFilteredAdminUsers,

            getAdminUserDetails

        });

    const req = makeRequest(mode);

    const { res, result } =
        makeResponse();

    const handler = mode === "details"

        ? controller.getUserDetails

        : controller.getUsers;

    await handler(req, res);

    return {

        ...result,

        events: database.events

    };

}

// ========================================
// SAFE ERROR ASSERTIONS
// ========================================

function assertSafeError(result, status) {

    assert.equal(result.status, status);

    assert.equal(result.sends, 1);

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

    assert.doesNotMatch(

        JSON.stringify(result.body),

        /PRIVATE_|password_hash|stackTrace|SELECT|test@example.com/

    );

}

function assertSingleCleanup(events) {

    const cleanups = events.filter(

        event =>

            event === "release" ||

            event === "destroy"

    );

    assert.equal(cleanups.length, 1);

    assert.ok(

        ["release", "destroy"]
            .includes(events.at(-1))

    );

}

// ========================================
// DATABASE CONNECTION FAILURE
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": acquisition failure", async () => {

        const result =
            await executeController(

                mode,

                { fail: "acquire" }

            );

        assertSafeError(result, 500);

        assert.deepEqual(

            result.events,

            ["acquire"]

        );

    });

}

// ========================================
// TRANSACTION INITIALIZATION FAILURE
// ========================================

for (const mode of ["listing", "details"]) {

    for (const stage of [

        "isolation",

        "snapshot"

    ]) {

        test(mode + ": " + stage + " failure", async () => {

            const result =
                await executeController(

                    mode,

                    { fail: stage }

                );

            assertSafeError(result, 500);

            assert.equal(

                result.events.includes("users"),

                false

            );

            assert.equal(

                result.events.includes("commit"),

                false

            );

            assertSingleCleanup(result.events);

        });

    }

}

// ========================================
// ADMIN RECHECK FAILURE
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": admin recheck query failure", async () => {

        const result =
            await executeController(

                mode,

                { fail: "admin-recheck" }

            );

        assertSafeError(result, 500);

        assert.ok(
            result.events.includes("rollback")
        );

        assert.equal(

            result.events.includes("users"),

            false

        );

        assertSingleCleanup(result.events);

    });

}

// ========================================
// COUNT QUERY FAILURE
// ========================================

test("Listing count query failure", async () => {

    const result =
        await executeController(

            "listing",

            { fail: "count" }

        );

    assertSafeError(result, 500);

    assert.ok(
        result.events.includes("rollback")
    );

    assert.equal(

        result.events.includes("users"),

        false

    );

    assertSingleCleanup(result.events);

});

// ========================================
// USER QUERY FAILURE
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": user query failure", async () => {

        const result =
            await executeController(

                mode,

                { fail: "users" }

            );

        assertSafeError(result, 500);

        assert.ok(
            result.events.includes("rollback")
        );

        assert.equal(

            result.events.includes("commit"),

            false

        );

        assertSingleCleanup(result.events);

    });

}

// ========================================
// COMMIT FAILURE
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": commit failure", async () => {

        const result =
            await executeController(

                mode,

                { fail: "commit" }

            );

        assertSafeError(result, 500);

        assert.ok(
            result.events.includes("commit")
        );

        assert.ok(
            result.events.includes("rollback")
        );

        assert.ok(

            result.events.indexOf("commit") <

            result.events.indexOf("rollback")

        );

        assertSingleCleanup(result.events);

    });

}

// ========================================
// ROLLBACK FAILURE
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": rollback failure", async () => {

        const result =
            await executeController(

                mode,

                {

                    fail: "users",

                    rollbackFailure: true

                }

            );

        assertSafeError(result, 500);

        assert.ok(
            result.events.includes("rollback")
        );

        assert.equal(

            result.events.at(-1),

            "destroy"

        );

        assert.equal(

            result.events.includes("release"),

            false

        );

        assertSingleCleanup(result.events);

    });

}

// ========================================
// DATABASE AUTHORIZATION RECHECK
// ========================================

const deniedAdmins = [

    [],

    [{ ...admin, status: "suspended" }],

    [{ ...admin, status: "deleted" }],

    [{ ...admin, role: "user" }],

    [{ ...admin, email: "other@example.com" }]

];

for (const [index, adminRows] of deniedAdmins.entries()) {

    for (const mode of ["listing", "details"]) {

        test(mode + ": invalid database admin " + index, async () => {

            const result =
                await executeController(

                    mode,

                    { adminRows }

                );

            assertSafeError(result, 403);

            assert.equal(

                result.events.includes("count"),

                false

            );

            assert.equal(

                result.events.includes("users"),

                false

            );

            assertSingleCleanup(result.events);

        });

    }

}

// ========================================
// PRIVATE FIELD EXCLUSION
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": private fields excluded", async () => {

        const result =
            await executeController(

                mode,

                {

                    rows: [

                        makeUser({

                            password_hash:
                                "PRIVATE_PASSWORD_HASH",

                            password:
                                "PRIVATE_PASSWORD",

                            token:
                                "PRIVATE_TOKEN",

                            bio:
                                "PRIVATE_BIO",

                            avatar_url:
                                "PRIVATE_AVATAR",

                            phone:
                                "PRIVATE_PHONE",

                            address:
                                "PRIVATE_ADDRESS"

                        })

                    ]

                }

            );

        assert.equal(result.status, 200);

        assert.equal(result.sends, 1);

        const user = mode === "listing"

            ? result.body.data[0]

            : result.body.data;

        assert.deepEqual(

            Object.keys(user).sort(),

            [...SAFE_USER_FIELDS].sort()

        );

        assert.doesNotMatch(

            JSON.stringify(result.body),

            /PRIVATE_|test@example.com/

        );

        assertSingleCleanup(result.events);

    });

}

// ========================================
// DELETED USER PRIVACY
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": deleted identity masked", async () => {

        const result =
            await executeController(

                mode,

                {

                    rows: [

                        makeUser({

                            name: "PRIVATE_DELETED_NAME",

                            status: "deleted"

                        })

                    ]

                }

            );

        assert.equal(result.status, 200);

        const user = mode === "listing"

            ? result.body.data[0]

            : result.body.data;

        assert.equal(

            user.name,

            "Deleted user"

        );

        assert.doesNotMatch(

            JSON.stringify(result.body),

            /PRIVATE_DELETED_NAME/

        );

    });

}

// ========================================
// MALFORMED DATABASE ROWS
// ========================================

const malformedRows = [

    makeUser({ id: 0 }),

    makeUser({ role: "admin" }),

    makeUser({ status: "unknown" }),

    makeUser({ created_at: "invalid-date" })

];

for (const [index, row] of malformedRows.entries()) {

    for (const mode of ["listing", "details"]) {

        test(mode + ": malformed row " + index, async () => {

            const result =
                await executeController(

                    mode,

                    { rows: [row] }

                );

            assertSafeError(result, 500);

            assert.ok(

                result.events.includes("rollback")

            );

            assertSingleCleanup(result.events);

        });

    }

}

// ========================================
// TRANSACTION HELPER SUCCESS
// ========================================

test("Read-only transaction returns callback result", async () => {

    const database = makeDatabase();

    const result =
        await runAdminUserRead(

            database.pool,

            async () => {

                return { verified: true };

            }

        );

    assert.deepEqual(

        result,

        { verified: true }

    );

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

// ========================================
// TRANSACTION CALLBACK FAILURE
// ========================================

test("Callback failure rolls back transaction", async () => {

    const database = makeDatabase();

    await assert.rejects(

        runAdminUserRead(

            database.pool,

            async () => {

                throw new Error(
                    "DEMO_CALLBACK_FAILURE"
                );

            }

        )

    );

    assert.ok(

        database.events.includes("rollback")

    );

    assert.equal(

        database.events.includes("commit"),

        false

    );

    assertSingleCleanup(database.events);

});

// ========================================
// SUCCESSFUL CONTROLLER REGRESSION
// ========================================

for (const mode of ["listing", "details"]) {

    test(mode + ": successful cleanup preserved", async () => {

        const result =
            await executeController(mode);

        assert.equal(result.status, 200);

        assert.equal(result.sends, 1);

        assert.ok(

            result.events.includes("commit")

        );

        assert.equal(

            result.events.includes("rollback"),

            false

        );

        assert.equal(

            result.events.at(-1),

            "release"

        );

        assertSingleCleanup(result.events);

    });

}