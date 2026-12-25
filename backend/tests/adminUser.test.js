"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {

    USER_STATUSES,
    USER_SORT_OPTIONS,
    DEMO_USER_EMAILS,
    SAFE_USER_FIELDS,

    normalizeAdminUserId,
    isValidAdminUserId,
    normalizeUserStatus,
    normalizeUserSort,
    normalizeUserSearch,
    escapeUserSearch,
    normalizeUserPagination,
    createUserPagination,
    isManageableDemoUser,
    mapSafeAdminUser

} = require("../utils/adminUserHelpers");

// ========================================
// FICTIONAL USER FIXTURE
// ========================================

function makeUser(overrides = {}) {

    return {

        id: 1,

        name: "Demo User",

        email: "test@example.com",

        password_hash: "PRIVATE_TEST_HASH",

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
// CONSTANTS
// ========================================

test("Constants are frozen", () => {

    for (const value of [

        USER_STATUSES,
        USER_SORT_OPTIONS,
        DEMO_USER_EMAILS,
        SAFE_USER_FIELDS

    ]) {

        assert.ok(Object.isFrozen(value));

    }

});

test("Exactly five demo accounts allowed", () => {

    assert.equal(DEMO_USER_EMAILS.length, 5);

    assert.equal(
        new Set(DEMO_USER_EMAILS).size,
        5
    );

});

test("Exactly six safe response fields", () => {

    assert.deepEqual(SAFE_USER_FIELDS, [

        "id",
        "name",
        "role",
        "status",
        "createdAt",
        "updatedAt"

    ]);

});

// ========================================
// VALID USER IDS
// ========================================

for (const value of [

    1,
    100,
    4294967295,
    "1",
    "100",
    "4294967295"

]) {

    test("Valid user ID: " + value, () => {

        assert.equal(

            normalizeAdminUserId(value),

            Number(value)

        );

        assert.equal(
            isValidAdminUserId(value),
            true
        );

    });

}

// ========================================
// INVALID USER IDS
// ========================================

for (const [index, value] of [

    0,
    -1,
    1.5,
    4294967296,
    NaN,
    Infinity,
    null,
    undefined,
    true,
    false,
    "",
    "0",
    "01",
    "-1",
    "1.5",
    "1e2",
    " 1",
    "1 ",
    "1\n",
    "0x10",
    [],
    {}

].entries()) {

    test("Invalid user ID case " + index, () => {

        assert.throws(

            () => normalizeAdminUserId(value)

        );

        assert.equal(

            isValidAdminUserId(value),

            false

        );

    });

}

// ========================================
// STATUS FILTERS
// ========================================

for (const value of [

    "all",
    "active",
    "suspended",
    "deleted",
    undefined

]) {

    test("Valid status: " + value, () => {

        assert.equal(

            normalizeUserStatus(value),

            value === undefined ? "all" : value

        );

    });

}

for (const value of [

    "",
    "admin",
    "ACTIVE",
    "unknown",
    null,
    true,
    [],
    {}

]) {

    test("Invalid status: " + String(value), () => {

        assert.throws(

            () => normalizeUserStatus(value)

        );

    });

}

// ========================================
// SORTING
// ========================================

for (const value of [

    "newest",
    "oldest",
    "name_asc",
    "name_desc",
    undefined

]) {

    test("Valid sort: " + value, () => {

        assert.equal(

            normalizeUserSort(value),

            value === undefined
                ? "newest"
                : value

        );

    });

}

for (const value of [

    "",
    "random",
    "email",
    "password_hash",
    null,
    1,
    [],
    {}

]) {

    test("Invalid sort: " + String(value), () => {

        assert.throws(

            () => normalizeUserSort(value)

        );

    });

}

// ========================================
// SEARCH NORMALIZATION
// ========================================

const validSearches = [

    [undefined, ""],

    ["", ""],

    ["   ", ""],

    [" Demo User ", "Demo User"],

    ["Demo Partner A", "Demo Partner A"],

    ["O'Connor", "O'Connor"],

    ["100%_test!", "100%_test!"],

    ["a".repeat(100), "a".repeat(100)]

];

for (const [index, pair] of validSearches.entries()) {

    test("Valid search case " + index, () => {

        assert.equal(

            normalizeUserSearch(pair[0]),

            pair[1]

        );

    });

}

for (const [index, value] of [

    null,
    123,
    true,
    [],
    {},
    "a".repeat(101),
    "demo\nuser",
    "demo\tuser",
    "demo\u0000user"

].entries()) {

    test("Invalid search case " + index, () => {

        assert.throws(

            () => normalizeUserSearch(value)

        );

    });

}

// ========================================
// SEARCH WILDCARD ESCAPING
// ========================================

for (const [input, expected] of [

    ["demo", "demo"],

    ["100%", "100!%"],

    ["demo_user", "demo!_user"],

    ["hello!", "hello!!"],

    ["!%_", "!!!%!_"]

]) {

    test("Escape search: " + input, () => {

        assert.equal(

            escapeUserSearch(input),

            expected

        );

    });

}

// ========================================
// PAGINATION
// ========================================

test("Default pagination", () => {

    assert.deepEqual(

        normalizeUserPagination(),

        {

            page: 1,
            limit: 20,
            offset: 0

        }

    );

});

test("Custom pagination", () => {

    assert.deepEqual(

        normalizeUserPagination("3", "10"),

        {

            page: 3,
            limit: 10,
            offset: 20

        }

    );

});

test("Maximum pagination", () => {

    assert.deepEqual(

        normalizeUserPagination(10000, 100),

        {

            page: 10000,
            limit: 100,
            offset: 999900

        }

    );

});

for (const [index, values] of [

    [0, 20],
    [-1, 20],
    [10001, 20],
    [1, 0],
    [1, 101],
    [1.5, 20],
    [1, 2.5],
    [null, 20],
    [1, null],
    ["01", 20],
    [1, "020"],
    [true, 20]

].entries()) {

    test("Invalid pagination case " + index, () => {

        assert.throws(

            () => normalizeUserPagination(
                values[0],
                values[1]
            )

        );

    });

}

// ========================================
// PAGINATION METADATA
// ========================================

test("Empty pagination metadata", () => {

    assert.deepEqual(

        createUserPagination(0, 1, 20),

        {

            page: 1,
            limit: 20,
            total: 0,
            totalPages: 0,
            hasNextPage: false,
            hasPreviousPage: false

        }

    );

});

test("First page metadata", () => {

    const result = createUserPagination(125, 1, 20);

    assert.equal(result.totalPages, 7);

    assert.equal(result.hasNextPage, true);

    assert.equal(result.hasPreviousPage, false);

});

test("Middle page metadata", () => {

    const result = createUserPagination(125, 3, 20);

    assert.equal(result.hasNextPage, true);

    assert.equal(result.hasPreviousPage, true);

});

test("Last page metadata", () => {

    const result = createUserPagination(125, 7, 20);

    assert.equal(result.hasNextPage, false);

    assert.equal(result.hasPreviousPage, true);

});

test("Invalid total rejected", () => {

    assert.throws(

        () => createUserPagination(-1, 1, 20)

    );

});

// ========================================
// DEMO ACCOUNT RESTRICTIONS
// ========================================

for (const email of DEMO_USER_EMAILS) {

    test("Known demo account accepted: " + email, () => {

        assert.equal(

            isManageableDemoUser(
                makeUser({ email })
            ),

            true

        );

    });

}

for (const status of USER_STATUSES) {

    test("Manageable account status: " + status, () => {

        assert.equal(

            isManageableDemoUser(
                makeUser({ status })
            ),

            true

        );

    });

}

for (const [index, user] of [

    null,
    undefined,
    [],
    {},
    makeUser({ id: 0 }),
    makeUser({ id: "1" }),
    makeUser({ role: "admin" }),
    makeUser({ status: "unknown" }),
    makeUser({ email: "unknown@example.com" }),
    makeUser({ email: "admin-demo@example.com" }),
    makeUser({ email: "TEST@example.com" })

].entries()) {

    test("Restricted account case " + index, () => {

        assert.equal(

            isManageableDemoUser(user),

            false

        );

    });

}

// ========================================
// SAFE RESPONSE MAPPING
// ========================================

test("Safe response contains exact fields", () => {

    const result = mapSafeAdminUser(makeUser());

    assert.deepEqual(

        Object.keys(result),

        SAFE_USER_FIELDS

    );

});

test("Safe response preserves expected values", () => {

    assert.deepEqual(

        mapSafeAdminUser(makeUser()),

        {

            id: 1,

            name: "Demo User",

            role: "user",

            status: "active",

            createdAt:
                "2026-01-01T10:00:00.000Z",

            updatedAt:
                "2026-01-02T10:00:00.000Z"

        }

    );

});

test("Private fields are excluded", () => {

    const result = mapSafeAdminUser(

        makeUser({

            token: "PRIVATE_TOKEN",

            privateMessages: ["PRIVATE_MESSAGE"],

            phone: "PRIVATE_PHONE"

        })

    );

    for (const field of [

        "email",
        "password_hash",
        "token",
        "privateMessages",
        "phone"

    ]) {

        assert.equal(

            Object.hasOwn(result, field),

            false

        );

    }

    assert.doesNotMatch(

        JSON.stringify(result),

        /PRIVATE_/

    );

});

test("Deleted account name is masked", () => {

    const result = mapSafeAdminUser(

        makeUser({ status: "deleted" })

    );

    assert.equal(result.name, "Deleted user");

});

test("Suspended account can be mapped", () => {

    const result = mapSafeAdminUser(

        makeUser({ status: "suspended" })

    );

    assert.equal(result.status, "suspended");

});

for (const [index, user] of [

    makeUser({ role: "admin" }),

    makeUser({ email: "unknown@example.com" }),

    makeUser({ name: "" }),

    makeUser({ name: "   " }),

    makeUser({ name: null }),

    makeUser({ name: "a".repeat(101) }),

    makeUser({ created_at: null }),

    makeUser({ created_at: "invalid-date" }),

    makeUser({ updated_at: "invalid-date" })

].entries()) {

    test("Unsafe response rejected case " + index, () => {

        assert.throws(

            () => mapSafeAdminUser(user)

        );

    });

}

test("Original user object remains unchanged", () => {

    const user = makeUser();

    const before = structuredClone(user);

    mapSafeAdminUser(user);

    assert.deepEqual(user, before);

});