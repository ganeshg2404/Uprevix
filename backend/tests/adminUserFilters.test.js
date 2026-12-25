"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    SAFE_USER_FIELDS,
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    USER_SORT_SQL,
    normalizeAdminUserFilters,
    buildFilteredUserScope,
    buildFilteredUserQueries,
    normalizeUserCountResult,
    getFilteredAdminUsers
} = require("../services/adminUserService");

const {
    validateAdminUserListQuery
} = require("../middleware/adminUserValidation");

// ========================================
// FICTIONAL ACCOUNT FIXTURES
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

function makeConnection(total, rows) {

    const calls = [];

    return {

        calls,

        async execute(sql, params) {

            calls.push({ sql, params });

            if (calls.length === 1) {

                return [[{ total }], []];

            }

            return [rows, []];

        }

    };

}

// ========================================
// DEFAULT FILTERS
// ========================================

test("Default filters normalized", () => {

    assert.deepEqual(

        normalizeAdminUserFilters(),

        {

            search: "",
            status: "all",
            sort: "newest",
            page: 1,
            limit: 20,
            offset: 0

        }

    );

});

test("Custom filters normalized", () => {

    assert.deepEqual(

        normalizeAdminUserFilters({

            search: " Demo ",
            status: "active",
            sort: "name_asc",
            page: "2",
            limit: "10"

        }),

        {

            search: "Demo",
            status: "active",
            sort: "name_asc",
            page: 2,
            limit: 10,
            offset: 10

        }

    );

});

test("Normalized filters are frozen", () => {

    assert.ok(

        Object.isFrozen(
            normalizeAdminUserFilters()
        )

    );

});

test("Request validation output accepted", () => {

    const filters = validateAdminUserListQuery(

        "/api/admin/users?page=2&limit=3"

    );

    assert.deepEqual(

        normalizeAdminUserFilters(filters),

        filters

    );

});

// ========================================
// INVALID SERVICE FILTERS
// ========================================

for (const [index, filters] of [

    null,
    [],
    "invalid",
    { role: "admin" },
    { email: "test@example.com" },
    { page: 0 },
    { limit: 101 },
    { status: "unknown" },
    { sort: "password_hash" },
    { search: "a".repeat(101) },
    { search: "demo\nuser" },
    { offset: 10 },
    { page: 2, limit: 10, offset: 0 },
    { page: 2, limit: 10, offset: "10" }

].entries()) {

    test("Invalid filters case " + index, () => {

        assert.throws(

            () => normalizeAdminUserFilters(filters)

        );

    });

}

// ========================================
// STATUS FILTERING
// ========================================

test("All status filter adds no condition", () => {

    const scope = buildFilteredUserScope();

    assert.equal(scope.params.length, 6);

    assert.doesNotMatch(

        scope.sql,

        /status = \?/

    );

});

for (const status of [

    "active",
    "suspended",
    "deleted"

]) {

    test("Status filter: " + status, () => {

        const scope = buildFilteredUserScope({
            status
        });

        assert.match(scope.sql, /status = \?/);

        assert.equal(scope.params.at(-1), status);

    });

}

// ========================================
// SEARCH QUERY SAFETY
// ========================================

test("Search value is parameterized", () => {

    const scope = buildFilteredUserScope({

        search: "Demo"

    });

    assert.match(scope.sql, /LIKE \?/);

    assert.equal(scope.params.at(-1), "%Demo%");

    assert.equal(scope.sql.includes("Demo"), false);

});

test("Search wildcards are escaped", () => {

    const scope = buildFilteredUserScope({

        search: "100%_!"

    });

    assert.equal(

        scope.params.at(-1),

        "%100!%!_!!%"

    );

    assert.match(scope.sql, /ESCAPE '!'/);

});

test("Search punctuation stays in parameters", () => {

    const scope = buildFilteredUserScope({

        search: "O'Connor"

    });

    assert.equal(

        scope.params.at(-1),

        "%O'Connor%"

    );

    assert.equal(

        scope.sql.includes("O'Connor"),

        false

    );

});

test("Blank search adds no LIKE condition", () => {

    const scope = buildFilteredUserScope({

        search: "   "

    });

    assert.doesNotMatch(scope.sql, /LIKE/);

});

test("Deleted account search uses masked name", () => {

    const scope = buildFilteredUserScope({

        search: "Deleted user"

    });

    assert.match(

        scope.sql,

        /CASE WHEN status = 'deleted'/

    );

    assert.match(

        scope.sql,

        /THEN 'Deleted user' ELSE name END/

    );

});

test("Combined status and search filters", () => {

    const scope = buildFilteredUserScope({

        status: "active",

        search: "Demo"

    });

    assert.deepEqual(

        scope.params.slice(-2),

        ["active", "%Demo%"]

    );

});

test("Demo scope preserved with all filters", () => {

    const scope = buildFilteredUserScope({

        search: "Demo",

        status: "active"

    });

    assert.deepEqual(

        scope.params.slice(0, 6),

        ["user", ...DEMO_USER_EMAILS]

    );

    assert.match(scope.sql, /BINARY email IN/);

});

// ========================================
// SORTING
// ========================================

test("Sorting whitelist is frozen", () => {

    assert.ok(Object.isFrozen(USER_SORT_SQL));

});

for (const sort of [

    "newest",
    "oldest",
    "name_asc",
    "name_desc"

]) {

    test("Sorting option: " + sort, () => {

        const queries = buildFilteredUserQueries({
            sort
        });

        assert.ok(

            queries.listQuery.sql.includes(

                "ORDER BY " + USER_SORT_SQL[sort]

            )

        );

    });

}

test("Deleted names masked in alphabetical sorting", () => {

    for (const sort of ["name_asc", "name_desc"]) {

        assert.match(

            USER_SORT_SQL[sort],

            /THEN 'Deleted user' ELSE name END/

        );

    }

});

// ========================================
// COUNT AND PAGINATION QUERIES
// ========================================

test("Count query uses COUNT aggregate", () => {

    const queries = buildFilteredUserQueries();

    assert.match(

        queries.countQuery.sql,

        /^SELECT COUNT\(\*\) AS total/

    );

});

test("Count query has no pagination", () => {

    const queries = buildFilteredUserQueries();

    assert.doesNotMatch(

        queries.countQuery.sql,

        /LIMIT|OFFSET|ORDER BY/

    );

});

test("List query uses parameterized pagination", () => {

    const queries = buildFilteredUserQueries({

        page: 3,

        limit: 2

    });

    assert.ok(

        queries.listQuery.sql.endsWith(

            "LIMIT ? OFFSET ?"

        )

    );

    assert.deepEqual(

        queries.listQuery.params.slice(-2),

        [2, 4]

    );

});

test("Count and list use identical scope parameters", () => {

    const queries = buildFilteredUserQueries({

        search: "Demo",

        status: "active",

        page: 2,

        limit: 2

    });

    assert.deepEqual(

        queries.countQuery.params,

        queries.listQuery.params.slice(0, -2)

    );

});

test("All placeholders match parameters", () => {

    const queries = buildFilteredUserQueries({

        search: "Demo",

        status: "active"

    });

    for (const query of [

        queries.countQuery,

        queries.listQuery

    ]) {

        assert.equal(

            (query.sql.match(/\?/g) || []).length,

            query.params.length

        );

    }

});

test("Password hash is never selected", () => {

    const queries = buildFilteredUserQueries();

    assert.doesNotMatch(

        queries.listQuery.sql,

        /password_hash|SELECT\s+\*/i

    );

});

// ========================================
// COUNT NORMALIZATION
// ========================================

for (const value of [0, 5, "0", "5"]) {

    test("Valid count: " + value, () => {

        assert.equal(

            normalizeUserCountResult([
                { total: value }
            ]),

            Number(value)

        );

    });

}

for (const [index, rows] of [

    null,
    {},
    [],
    [{}],
    [{ total: -1 }],
    [{ total: 6 }],
    [{ total: null }],
    [{ total: true }],
    [{ total: "invalid" }],
    [{ total: 1 }, { total: 2 }]

].entries()) {

    test("Invalid count case " + index, () => {

        assert.throws(

            () => normalizeUserCountResult(rows)

        );

    });

}

// ========================================
// SERVICE RESPONSE
// ========================================

test("Empty filtered result", async () => {

    const result = await getFilteredAdminUsers(

        makeConnection(0, [])

    );

    assert.equal(result.count, 0);

    assert.equal(result.total, 0);

    assert.deepEqual(result.data, []);

    assert.equal(result.pagination.totalPages, 0);

});

test("First page response", async () => {

    const result = await getFilteredAdminUsers(

        makeConnection(5, [makeUser()]),

        { page: 1, limit: 1 }

    );

    assert.equal(result.count, 1);

    assert.equal(result.total, 5);

    assert.equal(result.pagination.totalPages, 5);

    assert.equal(result.pagination.hasNextPage, true);

    assert.equal(
        result.pagination.hasPreviousPage,
        false
    );

});

test("Last page response", async () => {

    const result = await getFilteredAdminUsers(

        makeConnection(5, [makeUser()]),

        { page: 3, limit: 2 }

    );

    assert.equal(result.count, 1);

    assert.equal(result.pagination.totalPages, 3);

    assert.equal(result.pagination.hasNextPage, false);

    assert.equal(
        result.pagination.hasPreviousPage,
        true
    );

});

test("Page beyond available results", async () => {

    const result = await getFilteredAdminUsers(

        makeConnection(5, []),

        { page: 4, limit: 2 }

    );

    assert.equal(result.count, 0);

    assert.equal(result.total, 5);

    assert.equal(result.pagination.totalPages, 3);

});

test("Safe response fields preserved", async () => {

    const result = await getFilteredAdminUsers(

        makeConnection(1, [

            makeUser({

                password_hash: "PRIVATE_TEST_HASH"

            })

        ])

    );

    assert.deepEqual(

        Object.keys(result.data[0]),

        SAFE_USER_FIELDS

    );

    assert.doesNotMatch(

        JSON.stringify(result),

        /PRIVATE_TEST_HASH|test@example.com/

    );

});

test("Deleted user name masked", async () => {

    const result = await getFilteredAdminUsers(

        makeConnection(1, [

            makeUser({

                name: "Private Original Name",

                status: "deleted"

            })

        ]),

        { status: "deleted" }

    );

    assert.equal(result.data[0].name, "Deleted user");

    assert.doesNotMatch(

        JSON.stringify(result),

        /Private Original Name/

    );

});

test("Service executes exactly two queries", async () => {

    const connection = makeConnection(0, []);

    await getFilteredAdminUsers(connection);

    assert.equal(connection.calls.length, 2);

});

test("Service executes exact generated queries", async () => {

    const connection = makeConnection(0, []);

    const filters = {

        search: "Demo",

        status: "active"

    };

    await getFilteredAdminUsers(connection, filters);

    const queries = buildFilteredUserQueries(filters);

    assert.deepEqual(

        connection.calls,

        [queries.countQuery, queries.listQuery]

    );

});

// ========================================
// FAILURE TESTS
// ========================================

test("Inconsistent pagination rejected", async () => {

    await assert.rejects(

        () => getFilteredAdminUsers(

            makeConnection(5, [])

        ),

        /Inconsistent user pagination/

    );

});

test("Unexpected status rejected", async () => {

    await assert.rejects(

        () => getFilteredAdminUsers(

            makeConnection(1, [makeUser()]),

            { status: "suspended" }

        ),

        /Unexpected user status/

    );

});

test("Unexpected admin rejected", async () => {

    await assert.rejects(

        () => getFilteredAdminUsers(

            makeConnection(1, [

                makeUser({ role: "admin" })

            ])

        ),

        /Unexpected account/

    );

});

test("Unknown account rejected", async () => {

    await assert.rejects(

        () => getFilteredAdminUsers(

            makeConnection(1, [

                makeUser({

                    email: "unknown@example.com"

                })

            ])

        ),

        /Unexpected account/

    );

});

test("Database count failure propagated", async () => {

    const connection = {

        async execute() {

            throw new Error("Mock count failure");

        }

    };

    await assert.rejects(

        () => getFilteredAdminUsers(connection),

        /Mock count failure/

    );

});

test("Database listing failure propagated", async () => {

    let calls = 0;

    const connection = {

        async execute() {

            calls++;

            if (calls === 1) {

                return [[{ total: 1 }], []];

            }

            throw new Error("Mock listing failure");

        }

    };

    await assert.rejects(

        () => getFilteredAdminUsers(connection),

        /Mock listing failure/

    );

});

test("Invalid filters rejected before database access", async () => {

    const connection = makeConnection(0, []);

    await assert.rejects(

        () => getFilteredAdminUsers(

            connection,

            { limit: 1000 }

        )

    );

    assert.equal(connection.calls.length, 0);

});

test("Production environment rejected", async () => {

    const original = process.env.NODE_ENV;

    const connection = makeConnection(0, []);

    try {

        process.env.NODE_ENV = "production";

        await assert.rejects(

            () => getFilteredAdminUsers(connection),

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

test("Service preserves caller connection ownership", async () => {

    const connection = makeConnection(0, []);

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

    await getFilteredAdminUsers(connection);

    assert.equal(connection.calls.length, 2);

});
