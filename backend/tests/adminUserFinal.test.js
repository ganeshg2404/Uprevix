"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    SAFE_USER_FIELDS,
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

const {
    getFilteredAdminUsers,
    getAdminUserDetails
} = require("../services/adminUserService");

assert.equal(
    isLocalAdminEnvironment(),
    true,
    "Local development environment required"
);

const tables = [

    "users",
    "profiles",
    "skills",
    "user_skills",
    "saved_skills",
    "exchange_requests",
    "sessions",
    "conversations",
    "messages",
    "notifications",
    "user_settings",
    "blocked_users",
    "hidden_users",
    "reports"

];

let baseline;
let users;
let adminId;

// ========================================
// DATABASE FINGERPRINTS
// ========================================

async function snapshot() {

    return runAdminUserRead(

        pool,

        async connection => {

            const result = {};

            for (const table of tables) {

                const [rows] =
                    await connection.query(
                        "SELECT * FROM " + table
                    );

                const canonical = rows.map(
                    row => JSON.stringify(row)
                ).sort();

                result[table] = {

                    count: rows.length,

                    hash: crypto
                        .createHash("sha256")
                        .update(
                            JSON.stringify(canonical)
                        )
                        .digest("hex")

                };

            }

            return result;

        }

    );

}

// ========================================
// SAFE LOCAL DATABASE BASELINE
// ========================================

test.before(async () => {

    const [database] = await pool.query(
        "SELECT DATABASE() AS name"
    );

    assert.equal(
        database[0].name,
        "uprevix"
    );

    await runAdminUserRead(

        pool,

        async connection => {

            const [admins] =
                await connection.query(

                    "SELECT id, email, status " +
                    "FROM users WHERE role = 'admin'"

                );

            assert.equal(admins.length, 1);

            assert.equal(
                admins[0].email,
                "admin-demo@example.com"
            );

            assert.equal(
                admins[0].status,
                "suspended"
            );

            adminId = admins[0].id;

            const [rows] =
                await connection.query(

                    "SELECT id, name, email, status " +
                    "FROM users WHERE role = 'user'"

                );

            assert.equal(rows.length, 5);

            assert.ok(

                rows.every(

                    user =>

                        DEMO_USER_EMAILS.includes(
                            user.email
                        ) &&

                        user.status === "active"

                )

            );

            users = rows;

        }

    );

    baseline = await snapshot();

});

// ========================================
// FINAL CLEANUP
// ========================================

test.after(async () => {

    try {

        if (baseline) {

            const after = await snapshot();

            assert.deepEqual(
                after,
                baseline,
                "Database contents changed"
            );

        }

    } finally {

        await pool.end();

    }

});

// ========================================
// SERVICE TEST HELPERS
// ========================================

async function listing(options = {}) {

    return runAdminUserRead(

        pool,

        connection => getFilteredAdminUsers(

            connection,

            {

                page: 1,

                limit: 20,

                ...options

            }

        )

    );

}

async function details(id) {

    return runAdminUserRead(

        pool,

        connection => getAdminUserDetails(
            connection,
            id
        )

    );

}

function verifySafeUser(user) {

    assert.deepEqual(

        Object.keys(user).sort(),

        [...SAFE_USER_FIELDS].sort()

    );

    assert.equal(user.role, "user");

    assert.notEqual(user.id, adminId);

    assert.equal(
        Object.hasOwn(user, "email"),
        false
    );

    assert.equal(
        Object.hasOwn(user, "password_hash"),
        false
    );

    assert.equal(
        Object.hasOwn(user, "token"),
        false
    );

}

// ========================================
// 1. COMPLETE USER LISTING
// ========================================

test("Complete user inventory preserved", async () => {

    const result = await listing();

    assert.equal(result.total, 5);

    assert.equal(result.count, 5);

    assert.equal(result.data.length, 5);

    assert.deepEqual(

        result.data.map(
            user => user.id
        ).sort((a, b) => a - b),

        users.map(
            user => user.id
        ).sort((a, b) => a - b)

    );

});

// ========================================
// 2. LISTING PRIVACY
// ========================================

test("All listed users satisfy privacy contract", async () => {

    const result = await listing();

    for (const user of result.data) {

        verifySafeUser(user);

    }

});

// ========================================
// 3. INDIVIDUAL DETAILS
// ========================================

test("All five individual details verified", async () => {

    const result = await listing();

    for (const user of result.data) {

        const record = await details(user.id);

        assert.deepEqual(record, user);

        verifySafeUser(record);

    }

});

// ========================================
// 4. ADMIN EXCLUSION
// ========================================

test("Admin excluded from normal user details", async () => {

    assert.equal(
        await details(adminId),
        null
    );

});

// ========================================
// 5. MISSING USER
// ========================================

test("Missing user returns null", async () => {

    const existingIds = new Set([

        adminId,

        ...users.map(user => user.id)

    ]);

    let missingId = 1;

    while (existingIds.has(missingId)) {

        missingId++;

    }

    assert.equal(
        await details(missingId),
        null
    );

});

// ========================================
// 6-9. STATUS FILTERS
// ========================================

for (const status of [

    "all",
    "active",
    "suspended",
    "deleted"

]) {

    test("Status filter: " + status, async () => {

        const result = await listing({
            status
        });

        const expected = users.filter(

            user =>

                status === "all" ||

                user.status === status

        );

        assert.equal(
            result.total,
            expected.length
        );

        assert.deepEqual(

            result.data.map(
                user => user.id
            ).sort((a, b) => a - b),

            expected.map(
                user => user.id
            ).sort((a, b) => a - b)

        );

    });

}

// ========================================
// 10-13. SORTING OPTIONS
// ========================================

for (const sort of [

    "newest",
    "oldest",
    "name_asc",
    "name_desc"

]) {

    test("Sorting option: " + sort, async () => {

        const first = await listing({
            sort
        });

        const second = await listing({
            sort
        });

        assert.equal(first.total, 5);

        assert.equal(first.data.length, 5);

        assert.equal(

            new Set(
                first.data.map(user => user.id)
            ).size,

            5

        );

        assert.deepEqual(
            first.data,
            second.data
        );

    });

}

// ========================================
// 14. PAGINATION
// ========================================

test("Pagination covers all users exactly once", async () => {

    const collected = [];

    for (let page = 1; page <= 3; page++) {

        const result = await listing({

            page,

            limit: 2,

            sort: "oldest"

        });

        assert.equal(result.total, 5);

        assert.equal(

            result.data.length,

            page === 3 ? 1 : 2

        );

        collected.push(...result.data);

    }

    assert.equal(collected.length, 5);

    assert.equal(

        new Set(
            collected.map(user => user.id)
        ).size,

        5

    );

});

// ========================================
// 15. EMPTY PAGE
// ========================================

test("Out-of-range page returns empty data", async () => {

    const result = await listing({

        page: 100,

        limit: 2

    });

    assert.equal(result.total, 5);

    assert.equal(result.count, 0);

    assert.deepEqual(result.data, []);

});

// ========================================
// 16. SEARCH
// ========================================

test("Search returns known fictional user", async () => {

    const target = users[0];

    const result = await listing({

        search: target.name

    });

    assert.ok(

        result.data.some(
            user => user.id === target.id
        )

    );

    for (const user of result.data) {

        verifySafeUser(user);

    }

});

// ========================================
// 17. EMPTY SEARCH
// ========================================

test("Unmatched search returns empty data", async () => {

    const result = await listing({

        search: "zz_no_demo_match_987654"

    });

    assert.equal(result.total, 0);

    assert.equal(result.count, 0);

    assert.deepEqual(result.data, []);

});

// ========================================
// 18. COMBINED FILTERS
// ========================================

test("Combined search filters and pagination", async () => {

    const result = await listing({

        search: users[0].name,

        status: "active",

        sort: "name_asc",

        page: 1,

        limit: 2

    });

    assert.ok(result.total >= 1);

    assert.ok(result.data.length >= 1);

    assert.ok(result.data.length <= 2);

    assert.ok(

        result.data.every(
            user => user.status === "active"
        )

    );

});

// ========================================
// 19. ADMIN ACCOUNT SAFETY
// ========================================

test("Actual admin remains suspended", async () => {

    await runAdminUserRead(

        pool,

        async connection => {

            const [rows] =
                await connection.execute(

                    "SELECT role, status FROM users " +
                    "WHERE id = ?",

                    [adminId]

                );

            assert.equal(rows.length, 1);

            assert.equal(
                rows[0].role,
                "admin"
            );

            assert.equal(
                rows[0].status,
                "suspended"
            );

        }

    );

});

// ========================================
// 20. FINAL DATABASE INTEGRITY
// ========================================

test("All 14 database fingerprints unchanged", async () => {

    const after = await snapshot();

    assert.equal(
        Object.keys(after).length,
        14
    );

    assert.deepEqual(
        after,
        baseline
    );

});