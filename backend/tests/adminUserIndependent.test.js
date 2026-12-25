"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS,
    SAFE_USER_FIELDS
} = require("../utils/adminUserHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

const {
    getAdminUsers,
    getFilteredAdminUsers,
    getAdminUserDetails
} = require("../services/adminUserService");

// ========================================
// LOCAL ENVIRONMENT GUARD
// ========================================

assert.equal(
    isLocalAdminEnvironment(),
    true,
    "Only local demo testing is permitted"
);

// ========================================
// INDEPENDENT DATABASE INVENTORY
// ========================================

let connection;
let originalUsers;
let adminId;

test.before(async () => {

    connection = await pool.getConnection();

    await connection.query(
        "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
    );

    await connection.query(
        "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
    );

    const [database] = await connection.query(
        "SELECT DATABASE() AS name"
    );

    assert.equal(database[0].name, "uprevix");

    const [admins] = await connection.query(
        "SELECT id, email, status FROM users " +
        "WHERE role = 'admin'"
    );

    assert.equal(admins.length, 1);

    assert.equal(
        admins[0].email,
        "admin-demo@example.com"
    );

    assert.equal(admins[0].status, "suspended");

    adminId = admins[0].id;

    const [rows] = await connection.query(
        "SELECT id, name, email, role, status, " +
        "created_at, updated_at FROM users " +
        "WHERE role = 'user'"
    );

    assert.equal(rows.length, 5);

    assert.ok(
        rows.every(
            row => DEMO_USER_EMAILS.includes(row.email)
        )
    );

    assert.ok(
        rows.every(
            row => row.status === "active"
        )
    );

    originalUsers = rows;

});

// ========================================
// CONNECTION CLEANUP
// ========================================

test.after(async () => {

    try {

        if (connection) {

            try {

                await connection.rollback();

                connection.release();

            } catch (error) {

                connection.destroy();

                throw error;

            }

        }

    } finally {

        await pool.end();

    }

});

// ========================================
// INDEPENDENT EXPECTED USER MAPPING
// ========================================

function expectedUser(row) {

    return {

        id: row.id,

        name: row.status === "deleted"
            ? "Deleted user"
            : row.name,

        role: row.role,

        status: row.status,

        createdAt:
            new Date(row.created_at).toISOString(),

        updatedAt:
            new Date(row.updated_at).toISOString()

    };

}

function sortedIds(rows) {

    return rows.map(
        row => row.id
    ).sort(
        (a, b) => a - b
    );

}

// ========================================
// SAFE RESPONSE VERIFICATION
// ========================================

function assertSafeUser(user) {

    assert.deepEqual(

        Object.keys(user).sort(),

        [...SAFE_USER_FIELDS].sort()

    );

    assert.equal(user.role, "user");

    assert.notEqual(user.id, adminId);

    for (const field of [

        "email",
        "password",
        "password_hash",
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

function assertIndependentUsers(
    actual,
    expected
) {

    assert.deepEqual(

        sortedIds(actual),

        sortedIds(expected)

    );

    for (const user of actual) {

        assertSafeUser(user);

        const original = expected.find(
            row => row.id === user.id
        );

        assert.ok(original);

        assert.deepEqual(
            user,
            expectedUser(original)
        );

    }

}

// ========================================
// SEARCH EXPECTATION
// ========================================

function expectedSearch(search) {

    const term = search.toLowerCase();

    return originalUsers.filter(

        user => user.name
            .toLowerCase()
            .includes(term)

    );

}

// ========================================
// DEFAULT LISTING
// ========================================

test("Default listing independently verified", async () => {

    const result =
        await getAdminUsers(connection);

    assert.equal(result.count, 5);

    assertIndependentUsers(

        result.data,

        originalUsers

    );

});

test("Default filtered listing independently verified", async () => {

    const result =
        await getFilteredAdminUsers(connection);

    assert.equal(result.total, 5);

    assert.equal(result.count, 5);

    assertIndependentUsers(

        result.data,

        originalUsers

    );

});

// ========================================
// NAME SEARCH
// ========================================

const searchCases = [

    "Demo",

    "demo",

    "DEMO",

    "Partner",

    "partner",

    "zz_no_matching_demo_user_987",

    "%",

    "_",

    "'"

];

for (const search of searchCases) {

    test(
        "Independent name search: " + search,
        async () => {

            const expected =
                expectedSearch(search);

            const result =
                await getFilteredAdminUsers(

                    connection,

                    {

                        search,

                        page: 1,

                        limit: 20

                    }

                );

            assert.equal(

                result.total,

                expected.length

            );

            assert.equal(

                result.count,

                expected.length

            );

            assertIndependentUsers(

                result.data,

                expected

            );

        }
    );

}

test("Exact existing name search verified", async () => {

    const search = originalUsers[0].name;

    const expected =
        expectedSearch(search);

    const result =
        await getFilteredAdminUsers(

            connection,

            {

                search,

                page: 1,

                limit: 20

            }

        );

    assert.equal(result.total, expected.length);

    assertIndependentUsers(
        result.data,
        expected
    );

});

test("Partial existing name search verified", async () => {

    const search =
        originalUsers[0].name.slice(0, 3);

    const expected =
        expectedSearch(search);

    const result =
        await getFilteredAdminUsers(

            connection,

            {

                search,

                page: 1,

                limit: 20

            }

        );

    assert.equal(result.total, expected.length);

    assertIndependentUsers(
        result.data,
        expected
    );

});

// ========================================
// STATUS FILTERS
// ========================================

for (const status of [

    "all",

    "active",

    "suspended",

    "deleted"

]) {

    test(
        "Independent status filter: " + status,
        async () => {

            const expected = status === "all"

                ? originalUsers

                : originalUsers.filter(

                    user => user.status === status

                );

            const result =
                await getFilteredAdminUsers(

                    connection,

                    {

                        status,

                        page: 1,

                        limit: 20

                    }

                );

            assert.equal(
                result.total,
                expected.length
            );

            assert.equal(
                result.count,
                expected.length
            );

            assertIndependentUsers(

                result.data,

                expected

            );

        }
    );

}

// ========================================
// INDEPENDENT SORTING CHECKS
// ========================================

const sortOptions = [

    "newest",

    "oldest",

    "name_asc",

    "name_desc"

];

for (const sort of sortOptions) {

    test(
        "Independent sorting: " + sort,
        async () => {

            const result =
                await getFilteredAdminUsers(

                    connection,

                    {

                        sort,

                        page: 1,

                        limit: 20

                    }

                );

            assertIndependentUsers(

                result.data,

                originalUsers

            );

            assert.equal(result.total, 5);

            const orderBy = {

                newest: "created_at DESC",

                oldest: "created_at ASC",

                name_asc: "name ASC",

                name_desc: "name DESC"

            }[sort];

            const [expected] =
                await connection.query(

                    "SELECT id, name, created_at " +

                    "FROM users " +

                    "WHERE role = 'user' " +

                    "ORDER BY " + orderBy

                );

            const field =

                sort === "newest" ||
                sort === "oldest"

                    ? "createdAt"

                    : "name";

            const actualValues =
                result.data.map(

                    user => user[field]

                );

            const expectedValues =
                expected.map(

                    user => field === "createdAt"

                        ? new Date(
                            user.created_at
                        ).toISOString()

                        : user.name

                );

            assert.deepEqual(

                actualValues,

                expectedValues

            );

        }
    );

}

// ========================================
// PAGINATION BOUNDARIES
// ========================================

const pageCases = [

    { page: 1, limit: 2 },

    { page: 2, limit: 2 },

    { page: 3, limit: 2 },

    { page: 4, limit: 2 },

    { page: 1, limit: 1 },

    { page: 5, limit: 1 },

    { page: 6, limit: 1 },

    { page: 1, limit: 100 }

];

for (const item of pageCases) {

    test(

        "Pagination page " + item.page +

        " limit " + item.limit,

        async () => {

            const full =
                await getFilteredAdminUsers(

                    connection,

                    {

                        sort: "oldest",

                        page: 1,

                        limit: 100

                    }

                );

            assertIndependentUsers(

                full.data,

                originalUsers

            );

            const offset =
                (item.page - 1) * item.limit;

            const expected =
                full.data.slice(

                    offset,

                    offset + item.limit

                );

            const result =
                await getFilteredAdminUsers(

                    connection,

                    {

                        sort: "oldest",

                        page: item.page,

                        limit: item.limit

                    }

                );

            assert.equal(result.total, 5);

            assert.equal(

                result.count,

                expected.length

            );

            assert.equal(

                result.pagination.page,

                item.page

            );

            assert.equal(

                result.pagination.limit,

                item.limit

            );

            assert.equal(

                result.pagination.totalPages,

                Math.ceil(5 / item.limit)

            );

            assert.deepEqual(

                result.data,

                expected

            );

            result.data.forEach(assertSafeUser);

        }

    );

}

// ========================================
// COMPLETE PAGE COVERAGE
// ========================================

for (const sort of sortOptions) {

    test(
        "Complete pagination coverage: " + sort,
        async () => {

            const collected = [];

            for (let page = 1; page <= 3; page++) {

                const result =
                    await getFilteredAdminUsers(

                        connection,

                        {

                            sort,

                            page,

                            limit: 2

                        }

                    );

                assert.equal(result.total, 5);

                collected.push(...result.data);

            }

            assert.equal(collected.length, 5);

            assert.equal(

                new Set(

                    collected.map(
                        user => user.id
                    )

                ).size,

                5

            );

            assertIndependentUsers(

                collected,

                originalUsers

            );

        }
    );

}

// ========================================
// COMBINED SEARCH AND STATUS
// ========================================

const combinedCases = [

    {
        search: "Demo",
        status: "active",
        sort: "newest"
    },

    {
        search: "demo",
        status: "active",
        sort: "oldest"
    },

    {
        search: "Partner",
        status: "all",
        sort: "name_asc"
    },

    {
        search: "Partner",
        status: "active",
        sort: "name_desc"
    },

    {
        search: "Demo",
        status: "suspended",
        sort: "newest"
    },

    {
        search: "Demo",
        status: "deleted",
        sort: "oldest"
    },

    {
        search: "zz_no_matching_demo_user_987",
        status: "active",
        sort: "name_asc"
    }

];

for (const [index, filters] of combinedCases.entries()) {

    test(
        "Combined filters case " + (index + 1),
        async () => {

            const expected =
                expectedSearch(filters.search)
                    .filter(

                        user =>

                            filters.status === "all" ||

                            user.status === filters.status

                    );

            const full =
                await getFilteredAdminUsers(

                    connection,

                    {

                        ...filters,

                        page: 1,

                        limit: 20

                    }

                );

            assert.equal(

                full.total,

                expected.length

            );

            assertIndependentUsers(

                full.data,

                expected

            );

            const firstPage =
                await getFilteredAdminUsers(

                    connection,

                    {

                        ...filters,

                        page: 1,

                        limit: 1

                    }

                );

            assert.equal(

                firstPage.total,

                expected.length

            );

            assert.deepEqual(

                firstPage.data,

                full.data.slice(0, 1)

            );

            assert.equal(

                firstPage.count,

                Math.min(1, expected.length)

            );

        }
    );

}

// ========================================
// INDIVIDUAL DETAILS REGRESSION
// ========================================

test("All five individual details independently verified", async () => {

    for (const original of originalUsers) {

        const result =
            await getAdminUserDetails(

                connection,

                original.id

            );

        assert.ok(result);

        assertSafeUser(result);

        assert.deepEqual(

            result,

            expectedUser(original)

        );

    }

});

test("Actual admin excluded from details lookup", async () => {

    const result =
        await getAdminUserDetails(

            connection,

            adminId

        );

    assert.equal(result, null);

});

test("Missing user returns null", async () => {

    const missingId = 4294967295;

    assert.ok(

        originalUsers.every(
            user => user.id !== missingId
        )

    );

    assert.notEqual(adminId, missingId);

    const result =
        await getAdminUserDetails(

            connection,

            missingId

        );

    assert.equal(result, null);

});

// ========================================
// FINAL ACCOUNT SAFETY
// ========================================

test("Admin remains suspended", async () => {

    const [rows] =
        await connection.execute(

            "SELECT role, status FROM users " +

            "WHERE id = ?",

            [adminId]

        );

    assert.equal(rows.length, 1);

    assert.equal(rows[0].role, "admin");

    assert.equal(rows[0].status, "suspended");

});