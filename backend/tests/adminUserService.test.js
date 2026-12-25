"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    DEMO_USER_EMAILS,
    SAFE_USER_FIELDS,
    DEFAULT_LIMIT
} = require("../utils/adminUserHelpers");

const {
    USER_SELECT_COLUMNS,
    assertUserServiceConnection,
    buildDemoUserScope,
    mapAdminUserRows,
    buildDefaultUserListQuery,
    getAdminUsers
} = require("../services/adminUserService");

// ========================================
// FICTIONAL ACCOUNT FIXTURE
// ========================================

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
// MOCK DATABASE CONNECTION
// ========================================

function makeConnection(rows = []) {

    const calls = [];

    return {

        calls,

        async execute(sql, params) {

            calls.push({
                sql,
                params
            });

            return [rows, []];

        }

    };

}

// ========================================
// EXPORTS
// ========================================

test("All five service functions exported", () => {

    for (const fn of [

        assertUserServiceConnection,
        buildDemoUserScope,
        mapAdminUserRows,
        buildDefaultUserListQuery,
        getAdminUsers

    ]) {

        assert.equal(typeof fn, "function");

    }

});

// ========================================
// CONNECTION VALIDATION
// ========================================

test("Valid database connection accepted", () => {

    assert.doesNotThrow(

        () => assertUserServiceConnection(
            makeConnection()
        )

    );

});

for (const [index, connection] of [

    null,
    undefined,
    {},
    { execute: true },
    { execute: "invalid" }

].entries()) {

    test("Invalid connection case " + index, () => {

        assert.throws(

            () => assertUserServiceConnection(
                connection
            )

        );

    });

}

// ========================================
// LOCAL ENVIRONMENT RESTRICTION
// ========================================

test("Production environment rejected", async () => {

    const original = process.env.NODE_ENV;

    const connection = makeConnection();

    try {

        process.env.NODE_ENV = "production";

        await assert.rejects(

            () => getAdminUsers(connection),

            /Admin user service unavailable/

        );

        assert.equal(connection.calls.length, 0);

    } finally {

        if (original === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = original;

        }

    }

});

// ========================================
// SAFE DATABASE COLUMNS
// ========================================

test("Database column whitelist frozen", () => {

    assert.ok(
        Object.isFrozen(USER_SELECT_COLUMNS)
    );

});

test("Exact database columns verified", () => {

    assert.deepEqual(

        USER_SELECT_COLUMNS,

        [
            "id",
            "name",
            "email",
            "role",
            "status",
            "created_at",
            "updated_at"
        ]

    );

});

test("Password hash is not selected", () => {

    assert.equal(

        USER_SELECT_COLUMNS.includes("password_hash"),

        false

    );

});

// ========================================
// DEMO USER SCOPE
// ========================================

test("Demo scope uses six placeholders", () => {

    const scope = buildDemoUserScope();

    assert.equal(

        (scope.sql.match(/\?/g) || []).length,

        6

    );

});

test("Demo scope excludes admin role", () => {

    const scope = buildDemoUserScope();

    assert.equal(scope.params[0], "user");

});

test("Demo scope uses exact email matching", () => {

    const scope = buildDemoUserScope();

    assert.match(scope.sql, /BINARY email IN/);

});

test("All five demo emails parameterized", () => {

    const scope = buildDemoUserScope();

    assert.deepEqual(

        scope.params.slice(1),

        DEMO_USER_EMAILS

    );

    for (const email of DEMO_USER_EMAILS) {

        assert.equal(
            scope.sql.includes(email),
            false
        );

    }

});

test("Scope parameters are independent", () => {

    const first = buildDemoUserScope();

    first.params[0] = "invalid";

    const second = buildDemoUserScope();

    assert.equal(second.params[0], "user");

});

// ========================================
// DEFAULT USER QUERY
// ========================================

test("Query selects from users table", () => {

    const query = buildDefaultUserListQuery();

    assert.match(query.sql, /^SELECT /);

    assert.match(query.sql, / FROM users WHERE /);

});

test("Query uses deterministic sorting", () => {

    const query = buildDefaultUserListQuery();

    assert.match(

        query.sql,

        /ORDER BY created_at DESC, id DESC/

    );

});

test("Query has parameterized limit", () => {

    const query = buildDefaultUserListQuery();

    assert.ok(query.sql.endsWith("LIMIT ?"));

    assert.equal(

        query.params.at(-1),

        DEFAULT_LIMIT

    );

});

test("Query placeholder count matches parameters", () => {

    const query = buildDefaultUserListQuery();

    assert.equal(

        (query.sql.match(/\?/g) || []).length,

        query.params.length

    );

});

test("Query does not select all columns", () => {

    const query = buildDefaultUserListQuery();

    assert.doesNotMatch(

        query.sql,

        /SELECT\s+\*/i

    );

    assert.doesNotMatch(

        query.sql,

        /password_hash/i

    );

});

test("Query contains no database writes", () => {

    const query = buildDefaultUserListQuery();

    assert.doesNotMatch(

        query.sql,

        /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i

    );

});

// ========================================
// SAFE ROW MAPPING
// ========================================

test("Empty rows return empty list", () => {

    assert.deepEqual(

        mapAdminUserRows([]),

        []

    );

});

test("Safe row contains exact six fields", () => {

    const [user] = mapAdminUserRows([
        makeUser()
    ]);

    assert.deepEqual(

        Object.keys(user),

        SAFE_USER_FIELDS

    );

});

test("Private row fields excluded", () => {

    const [user] = mapAdminUserRows([

        makeUser({

            password_hash: "PRIVATE_TEST_HASH",

            token: "PRIVATE_TEST_TOKEN"

        })

    ]);

    assert.equal(
        Object.hasOwn(user, "email"),
        false
    );

    assert.equal(
        Object.hasOwn(user, "password_hash"),
        false
    );

    assert.doesNotMatch(

        JSON.stringify(user),

        /PRIVATE_TEST/

    );

});

test("Suspended demo user included", () => {

    const [user] = mapAdminUserRows([

        makeUser({ status: "suspended" })

    ]);

    assert.equal(user.status, "suspended");

});

test("Deleted demo user name masked", () => {

    const [user] = mapAdminUserRows([

        makeUser({ status: "deleted" })

    ]);

    assert.equal(user.name, "Deleted user");

});

test("Original row order preserved", () => {

    const rows = [

        makeUser({

            id: 2,

            email: "partner-a@example.com"

        }),

        makeUser({ id: 1 })

    ];

    const result = mapAdminUserRows(rows);

    assert.deepEqual(

        result.map(user => user.id),

        [2, 1]

    );

});

test("Duplicate account IDs rejected", () => {

    assert.throws(

        () => mapAdminUserRows([

            makeUser(),

            makeUser()

        ]),

        /Duplicate account/

    );

});

for (const [index, row] of [

    null,

    {},

    makeUser({ role: "admin" }),

    makeUser({
        email: "admin-demo@example.com"
    }),

    makeUser({
        email: "unknown@example.com"
    }),

    makeUser({
        email: "TEST@example.com"
    }),

    makeUser({ status: "unknown" }),

    makeUser({ id: 0 }),

    makeUser({ name: "" }),

    makeUser({ created_at: "invalid" })

].entries()) {

    test("Invalid database row case " + index, () => {

        assert.throws(

            () => mapAdminUserRows([row])

        );

    });

}

test("Non-array rows rejected", () => {

    assert.throws(

        () => mapAdminUserRows({})

    );

});

// ========================================
// SERVICE SUCCESS
// ========================================

test("Service returns empty response", async () => {

    const connection = makeConnection([]);

    const result = await getAdminUsers(connection);

    assert.deepEqual(result, {

        count: 0,

        data: []

    });

});

test("Service returns one safe user", async () => {

    const connection = makeConnection([
        makeUser()
    ]);

    const result = await getAdminUsers(connection);

    assert.equal(result.count, 1);

    assert.equal(result.data.length, 1);

    assert.deepEqual(

        Object.keys(result.data[0]),

        SAFE_USER_FIELDS

    );

});

test("Service returns all five fictional users", async () => {

    const rows = DEMO_USER_EMAILS.map(

        (email, index) => makeUser({

            id: index + 1,

            email

        })

    );

    const result = await getAdminUsers(
        makeConnection(rows)
    );

    assert.equal(result.count, 5);

    assert.equal(result.data.length, 5);

});

test("Service executes exactly one query", async () => {

    const connection = makeConnection([
        makeUser()
    ]);

    await getAdminUsers(connection);

    assert.equal(connection.calls.length, 1);

});

test("Service executes expected SQL and parameters", async () => {

    const connection = makeConnection();

    await getAdminUsers(connection);

    assert.deepEqual(

        connection.calls[0],

        buildDefaultUserListQuery()

    );

});

// ========================================
// SERVICE FAILURE
// ========================================

test("Database error propagated", async () => {

    const connection = {

        async execute() {

            throw new Error("Mock database failure");

        }

    };

    await assert.rejects(

        () => getAdminUsers(connection),

        /Mock database failure/

    );

});

test("Unexpected admin row fails closed", async () => {

    const connection = makeConnection([

        makeUser({ role: "admin" })

    ]);

    await assert.rejects(

        () => getAdminUsers(connection),

        /Unexpected account/

    );

});

test("Invalid query result rejected", async () => {

    const connection = makeConnection({});

    await assert.rejects(

        () => getAdminUsers(connection),

        /Invalid user listing result/

    );

});

test("Oversized query result rejected", async () => {

    const rows = Array.from(

        { length: DEFAULT_LIMIT + 1 },

        (_, index) => makeUser({

            id: index + 1

        })

    );

    await assert.rejects(

        () => getAdminUsers(
            makeConnection(rows)
        ),

        /Invalid user listing result/

    );

});

test("Service does not manage caller connection", async () => {

    const connection = makeConnection();

    for (const method of [

        "commit",
        "rollback",
        "release",
        "destroy",
        "beginTransaction"

    ]) {

        connection[method] = () => {

            assert.fail(
                "Service called " + method
            );

        };

    }

    await getAdminUsers(connection);

    assert.equal(connection.calls.length, 1);

});