"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    DEMO_USER_EMAILS,
    SAFE_USER_FIELDS
} = require("../utils/adminUserHelpers");

const {
    MAX_DETAIL_USER_ID,
    USER_SELECT_COLUMNS,
    normalizeAdminDetailUserId,
    buildAdminUserDetailsQuery,
    mapAdminUserDetails,
    getAdminUserDetails,
    getAdminUsers,
    getFilteredAdminUsers
} = require("../services/adminUserService");

// ========================================
// FICTIONAL USER FIXTURE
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

            calls.push({ sql, params });

            return [rows, []];

        }

    };

}

// ========================================
// EXPORT VERIFICATION
// ========================================

test("All four new functions exported", () => {

    for (const fn of [

        normalizeAdminDetailUserId,
        buildAdminUserDetailsQuery,
        mapAdminUserDetails,
        getAdminUserDetails

    ]) {

        assert.equal(typeof fn, "function");

    }

});

test("Previous listing services preserved", () => {

    assert.equal(
        typeof getAdminUsers,
        "function"
    );

    assert.equal(
        typeof getFilteredAdminUsers,
        "function"
    );

});

test("Maximum user ID matches database type", () => {

    assert.equal(
        MAX_DETAIL_USER_ID,
        4294967295
    );

});

// ========================================
// VALID USER IDs
// ========================================

for (const value of [

    1,
    25,
    100,
    4294967295,
    "1",
    "25",
    "100",
    "4294967295"

]) {

    test("Valid user ID: " + value, () => {

        assert.equal(

            normalizeAdminDetailUserId(value),

            Number(value)

        );

    });

}

// ========================================
// INVALID USER IDs
// ========================================

for (const [index, value] of [

    null,
    undefined,
    true,
    false,
    {},
    [],
    [1],
    0,
    -1,
    1.5,
    NaN,
    Infinity,
    4294967296,
    Number.MAX_SAFE_INTEGER,
    "",
    "0",
    "-1",
    "01",
    "1.5",
    "1e2",
    "0x10",
    " 1",
    "1 ",
    "1\n",
    "1\t",
    "+1",
    "4294967296",
    "invalid"

].entries()) {

    test("Invalid user ID case " + index, () => {

        assert.throws(

            () => normalizeAdminDetailUserId(
                value
            ),

            /Invalid admin user ID/

        );

    });

}

// ========================================
// QUERY CONSTRUCTION
// ========================================

test("Details query selects approved columns", () => {

    const query = buildAdminUserDetailsQuery(1);

    assert.ok(

        query.sql.startsWith(

            "SELECT " +
            USER_SELECT_COLUMNS.join(", ")

        )

    );

});

test("User ID is parameterized", () => {

    const query = buildAdminUserDetailsQuery(25);

    assert.match(query.sql, /WHERE id = \?/);

    assert.equal(query.params[0], 25);

});

test("Demo account scope preserved", () => {

    const query = buildAdminUserDetailsQuery(1);

    assert.deepEqual(

        query.params,

        [1, "user", ...DEMO_USER_EMAILS]

    );

    assert.match(query.sql, /role = \?/);

    assert.match(query.sql, /BINARY email IN/);

});

test("Query returns at most one row", () => {

    const query = buildAdminUserDetailsQuery(1);

    assert.ok(query.sql.endsWith("LIMIT 1"));

});

test("Placeholder count matches parameters", () => {

    const query = buildAdminUserDetailsQuery(1);

    assert.equal(

        (query.sql.match(/\?/g) || []).length,

        query.params.length

    );

});

test("No password hash selected", () => {

    const query = buildAdminUserDetailsQuery(1);

    assert.doesNotMatch(

        query.sql,

        /password_hash|SELECT\s+\*/i

    );

});

test("Details query is read only", () => {

    const query = buildAdminUserDetailsQuery(1);

    assert.doesNotMatch(

        query.sql,

        /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i

    );

});

test("Demo emails are not embedded in SQL", () => {

    const query = buildAdminUserDetailsQuery(1);

    for (const email of DEMO_USER_EMAILS) {

        assert.equal(

            query.sql.includes(email),

            false

        );

    }

});

// ========================================
// RESPONSE MAPPING
// ========================================

test("Empty database result returns null", () => {

    assert.equal(

        mapAdminUserDetails([], 1),

        null

    );

});

test("Active user mapped correctly", () => {

    const result = mapAdminUserDetails(

        [makeUser()],

        1

    );

    assert.equal(result.id, 1);

    assert.equal(result.status, "active");

    assert.deepEqual(

        Object.keys(result),

        SAFE_USER_FIELDS

    );

});

test("Suspended user mapped correctly", () => {

    const result = mapAdminUserDetails(

        [makeUser({ status: "suspended" })],

        1

    );

    assert.equal(result.status, "suspended");

});

test("Deleted user name masked", () => {

    const result = mapAdminUserDetails(

        [

            makeUser({

                name: "Private Original Name",

                status: "deleted"

            })

        ],

        1

    );

    assert.equal(result.name, "Deleted user");

    assert.doesNotMatch(

        JSON.stringify(result),

        /Private Original Name/

    );

});

test("Private fields excluded", () => {

    const result = mapAdminUserDetails(

        [

            makeUser({

                password_hash: "PRIVATE_HASH",

                token: "PRIVATE_TOKEN",

                bio: "PRIVATE_BIO"

            })

        ],

        1

    );

    assert.deepEqual(

        Object.keys(result),

        SAFE_USER_FIELDS

    );

    assert.doesNotMatch(

        JSON.stringify(result),

        /PRIVATE_|test@example.com/

    );

});

test("Timestamps normalized correctly", () => {

    const result = mapAdminUserDetails(

        [makeUser()],

        1

    );

    assert.equal(

        result.createdAt,

        "2026-01-01T10:00:00.000Z"

    );

    assert.equal(

        result.updatedAt,

        "2026-01-02T10:00:00.000Z"

    );

});

test("Mismatched user ID rejected", () => {

    assert.throws(

        () => mapAdminUserDetails(

            [makeUser({ id: 2 })],

            1

        ),

        /Unexpected user details ID/

    );

});

test("Multiple rows rejected", () => {

    assert.throws(

        () => mapAdminUserDetails(

            [makeUser(), makeUser()],

            1

        ),

        /Invalid user details result/

    );

});

test("Non-array result rejected", () => {

    assert.throws(

        () => mapAdminUserDetails({}, 1),

        /Invalid user details result/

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

    makeUser({ status: "invalid" }),

    makeUser({ id: 0 }),

    makeUser({ created_at: "invalid" })

].entries()) {

    test("Invalid database row case " + index, () => {

        assert.throws(

            () => mapAdminUserDetails([row], 1)

        );

    });

}

// ========================================
// SERVICE SUCCESS
// ========================================

test("Existing user details returned", async () => {

    const connection = makeConnection([
        makeUser()
    ]);

    const result = await getAdminUserDetails(

        connection,

        1

    );

    assert.equal(result.id, 1);

    assert.equal(result.name, "Demo User");

});

test("Missing user returns null", async () => {

    const result = await getAdminUserDetails(

        makeConnection([]),

        100

    );

    assert.equal(result, null);

});

test("String user ID accepted", async () => {

    const result = await getAdminUserDetails(

        makeConnection([makeUser()]),

        "1"

    );

    assert.equal(result.id, 1);

});

test("Exactly one database query executed", async () => {

    const connection = makeConnection([
        makeUser()
    ]);

    await getAdminUserDetails(connection, 1);

    assert.equal(connection.calls.length, 1);

    assert.deepEqual(

        connection.calls[0],

        buildAdminUserDetailsQuery(1)

    );

});

// ========================================
// SERVICE FAILURE
// ========================================

test("Invalid ID rejected before database access", async () => {

    const connection = makeConnection();

    await assert.rejects(

        () => getAdminUserDetails(
            connection,
            "invalid"
        ),

        /Invalid admin user ID/

    );

    assert.equal(connection.calls.length, 0);

});

test("Invalid connection rejected", async () => {

    await assert.rejects(

        () => getAdminUserDetails(null, 1),

        /Invalid database connection/

    );

});

test("Unexpected admin row rejected", async () => {

    const connection = makeConnection([

        makeUser({ role: "admin" })

    ]);

    await assert.rejects(

        () => getAdminUserDetails(connection, 1),

        /Unexpected account/

    );

});

test("Unexpected account ID rejected", async () => {

    const connection = makeConnection([

        makeUser({ id: 2 })

    ]);

    await assert.rejects(

        () => getAdminUserDetails(connection, 1),

        /Unexpected user details ID/

    );

});

test("Database error propagated", async () => {

    const connection = {

        async execute() {

            throw new Error(
                "Mock details database failure"
            );

        }

    };

    await assert.rejects(

        () => getAdminUserDetails(connection, 1),

        /Mock details database failure/

    );

});

test("Production environment rejected", async () => {

    const original = process.env.NODE_ENV;

    const connection = makeConnection();

    try {

        process.env.NODE_ENV = "production";

        await assert.rejects(

            () => getAdminUserDetails(connection, 1),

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

test("Caller connection ownership preserved", async () => {

    const connection = makeConnection([
        makeUser()
    ]);

    for (const method of [

        "commit",
        "rollback",
        "release",
        "destroy",
        "beginTransaction"

    ]) {

        connection[method] = () => {

            assert.fail(
                "Unexpected connection method: " +
                method
            );

        };

    }

    await getAdminUserDetails(connection, 1);

    assert.equal(connection.calls.length, 1);

});