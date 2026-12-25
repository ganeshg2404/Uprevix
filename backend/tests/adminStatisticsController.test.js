"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    getCurrentAdmin,
    getAdminDashboardStatistics,
    createAdminStatisticsController
} = require("../controllers/adminController");

// ========================================
// FICTIONAL ADMIN
// ========================================

const admin = {

    id: 100,

    name: "Uprevix Demo Admin",

    email: "admin-demo@example.com",

    role: "admin",

    status: "active"

};

// ========================================
// FICTIONAL STATISTICS
// ========================================

function makeStatistics() {

    return {

        users: {

            totalUsers: 5,

            activeUsers: 3,

            suspendedUsers: 1,

            deletedUsers: 1

        },

        skills: {

            totalSkills: 10,

            learningEntries: 15,

            teachingEntries: 12

        },

        exchanges: {

            totalExchanges: 10,

            pendingExchanges: 2,

            acceptedExchanges: 3,

            rejectedExchanges: 1,

            cancelledExchanges: 1,

            completedExchanges: 3

        },

        sessions: {

            totalSessions: 10,

            upcomingSessions: 4,

            completedSessions: 5,

            cancelledSessions: 1

        },

        reports: {

            totalReports: 10,

            pendingReports: 3,

            underReviewReports: 2,

            resolvedReports: 4,

            dismissedReports: 1

        }

    };

}

// ========================================
// MOCK REQUEST
// ========================================

function makeRequest(user = admin) {

    return {

        user,

        headers: {},

        socket: {

            remoteAddress: "127.0.0.1"

        }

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

        setHeader(name, value) {

            this.headers[name.toLowerCase()] =
                String(value);

            return this;

        },

        status(code) {

            this.statusCode = code;

            return this;

        },

        json(body) {

            this.body = body;

            return this;

        }

    };

}

// ========================================
// MOCK DATABASE
// ========================================

function makeDatabase(options = {}) {

    const stats = makeStatistics();

    const calls = [];

    let adminReads = 0;

    const connection = {

        async query(sql) {

            calls.push(sql);

            if (options.failTransaction) {

                throw new Error(
                    "Mock transaction failure"
                );

            }

            return [[], []];

        },

        async execute(sql, params) {

            calls.push(sql);

            if (/FROM\s+users\s+WHERE\s+id/i.test(sql)) {

                adminReads++;

                assert.deepEqual(
                    params,
                    [admin.id]
                );

                if (options.missingAdmin) {

                    return [[], []];

                }

                if (
                    adminReads === 2 &&
                    options.finalAdmin
                ) {

                    return [[options.finalAdmin], []];

                }

                return [[
                    options.databaseAdmin || admin
                ], []];

            }

            if (options.failStatistics) {

                throw new Error(
                    "Mock private database error"
                );

            }

            if (/AS\s+totalUsers/i.test(sql)) {

                return [[stats.users], []];

            }

            if (/AS\s+totalSkills/i.test(sql)) {

                return [[stats.skills], []];

            }

            if (/AS\s+totalExchanges/i.test(sql)) {

                return [[stats.exchanges], []];

            }

            if (/AS\s+totalSessions/i.test(sql)) {

                return [[stats.sessions], []];

            }

            if (/AS\s+totalReports/i.test(sql)) {

                if (options.invalidStatistics) {

                    return [[{

                        ...stats.reports,

                        totalReports: -1

                    }], []];

                }

                return [[stats.reports], []];

            }

            throw new Error("Unexpected SQL");

        },

        async commit() {

            calls.push("commit");

            if (options.failCommit) {

                throw new Error(
                    "Mock commit failure"
                );

            }

        },

        async rollback() {

            calls.push("rollback");

            if (options.failRollback) {

                throw new Error(
                    "Mock rollback failure"
                );

            }

        },

        release() {

            calls.push("release");

        },

        destroy() {

            calls.push("destroy");

        }

    };

    return {

        calls,

        stats,

        async getConnection() {

            calls.push("getConnection");

            if (options.failConnection) {

                throw new Error(
                    "Mock connection failure"
                );

            }

            return connection;

        }

    };

}

// ========================================
// TEST EXECUTION HELPER
// ========================================

async function runController(
    request = makeRequest(),
    options = {}
) {

    const database = makeDatabase(options);

    const response = makeResponse();

    const controller =
        createAdminStatisticsController(
            database
        );

    await controller(request, response);

    return {

        database,

        response

    };

}

// ========================================
// EXPORT TESTS
// ========================================

test("Existing admin controller preserved", () => {

    assert.equal(
        typeof getCurrentAdmin,
        "function"
    );

});

test("Combined statistics controller exported", () => {

    assert.equal(
        typeof getAdminDashboardStatistics,
        "function"
    );

});

test("Controller factory exported", () => {

    assert.equal(
        typeof createAdminStatisticsController,
        "function"
    );

});

// ========================================
// SUCCESSFUL RESPONSE
// ========================================

test("Authorized fictional admin receives 200", async () => {

    const { response } = await runController();

    assert.equal(response.statusCode, 200);

    assert.equal(response.body.success, true);

});

test("All five statistics groups returned", async () => {

    const { response } = await runController();

    assert.deepEqual(

        Object.keys(response.body.data).sort(),

        [
            "users",
            "skills",
            "exchanges",
            "sessions",
            "reports"
        ].sort()

    );

});

test("All 22 counters returned correctly", async () => {

    const { response, database } =
        await runController();

    assert.deepEqual(
        response.body.data,
        database.stats
    );

    const counters = Object.values(
        response.body.data
    ).flatMap(
        group => Object.values(group)
    );

    assert.equal(counters.length, 22);

    assert.ok(
        counters.every(
            value =>
                Number.isSafeInteger(value) &&
                value >= 0
        )
    );

});

test("Response contains only approved fields", async () => {

    const { response } = await runController();

    assert.deepEqual(

        Object.keys(response.body).sort(),

        [
            "success",
            "message",
            "data"
        ].sort()

    );

    assert.doesNotMatch(

        JSON.stringify(response.body),

        /password_hash|admin-demo@example.com|reporter_id|message_text/

    );

});

test("Cache protection applied", async () => {

    const { response } = await runController();

    assert.equal(

        response.headers["cache-control"],

        "no-store, private, max-age=0"

    );

    assert.equal(
        response.headers.pragma,
        "no-cache"
    );

    assert.equal(
        response.headers.expires,
        "0"
    );

});

// ========================================
// TRANSACTION TESTS
// ========================================

test("Read-only transaction used", async () => {

    const { database } = await runController();

    assert.ok(

        database.calls.includes(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        )

    );

    assert.ok(

        database.calls.includes(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        )

    );

});

test("Successful transaction committed once", async () => {

    const { database } = await runController();

    assert.equal(

        database.calls.filter(
            call => call === "commit"
        ).length,

        1

    );

    assert.ok(
        !database.calls.includes("rollback")
    );

});

test("Connection released after success", async () => {

    const { database } = await runController();

    assert.equal(
        database.calls.at(-1),
        "release"
    );

});

test("All five statistics queries executed", async () => {

    const { database } = await runController();

    const queries = database.calls.filter(
        call => /AS\s+total/i.test(call)
    );

    assert.equal(queries.length, 5);

});

test("Admin account checked before and after statistics", async () => {

    const { database } = await runController();

    const checks = database.calls.filter(

        call =>
            /FROM\s+users\s+WHERE\s+id/i.test(call)

    );

    assert.equal(checks.length, 2);

    assert.ok(

        database.calls.lastIndexOf(checks[1]) >
        database.calls.indexOf("commit")

    );

});

// ========================================
// UNAUTHORIZED REQUESTS
// ========================================

test("Anonymous request rejected", async () => {

    const { response, database } =
        await runController(
            makeRequest(null)
        );

    assert.equal(response.statusCode, 401);

    assert.equal(database.calls.length, 0);

    assert.equal(response.body.data, undefined);

});

for (const [label, user] of [

    ["normal user", {...admin, role: "user"}],

    ["suspended admin", {...admin, status: "suspended"}],

    ["deleted admin", {...admin, status: "deleted"}],

    ["non-designated admin", {...admin, email: "other@example.com"}],

    ["invalid admin ID", {...admin, id: -1}]

]) {

    test(
        "Reject " + label,
        async () => {

            const { response, database } =
                await runController(
                    makeRequest(user)
                );

            assert.equal(
                response.statusCode,
                403
            );

            assert.equal(
                database.calls.length,
                0
            );

            assert.equal(
                response.body.data,
                undefined
            );

        }
    );

}

// ========================================
// REQUEST SECURITY
// ========================================

test("Remote request rejected", async () => {

    const request = makeRequest();

    request.socket.remoteAddress =
        "192.0.2.10";

    const { response, database } =
        await runController(request);

    assert.equal(response.statusCode, 403);

    assert.equal(database.calls.length, 0);

});

test("Cross-site request rejected", async () => {

    const request = makeRequest();

    request.headers["sec-fetch-site"] =
        "cross-site";

    const { response, database } =
        await runController(request);

    assert.equal(response.statusCode, 403);

    assert.equal(database.calls.length, 0);

});

test("Untrusted origin rejected", async () => {

    const request = makeRequest();

    request.headers.origin =
        "https://untrusted.example";

    const { response, database } =
        await runController(request);

    assert.equal(response.statusCode, 403);

    assert.equal(database.calls.length, 0);

});

test("Trusted local origin accepted", async () => {

    const request = makeRequest();

    request.headers.origin =
        "http://localhost:5500";

    const { response } =
        await runController(request);

    assert.equal(response.statusCode, 200);

});

test("Denied response also prevents caching", async () => {

    const { response } =
        await runController(
            makeRequest(null)
        );

    assert.match(

        response.headers["cache-control"],

        /no-store/

    );

});

// ========================================
// DATABASE ACCOUNT REVALIDATION
// ========================================

test("Missing database admin rejected", async () => {

    const { response, database } =
        await runController(
            makeRequest(),
            { missingAdmin: true }
        );

    assert.equal(response.statusCode, 403);

    assert.ok(
        database.calls.includes("rollback")
    );

    assert.equal(
        database.calls.at(-1),
        "release"
    );

});

for (const [label, databaseAdmin] of [

    ["suspended", {...admin, status: "suspended"}],

    ["deleted", {...admin, status: "deleted"}],

    ["demoted", {...admin, role: "user"}],

    ["different email", {...admin, email: "other@example.com"}],

    ["different ID", {...admin, id: 101}]

]) {

    test(
        "Reject changed database admin: " + label,
        async () => {

            const { response, database } =
                await runController(

                    makeRequest(),

                    { databaseAdmin }

                );

            assert.equal(
                response.statusCode,
                403
            );

            assert.ok(
                database.calls.includes("rollback")
            );

            assert.ok(
                !database.calls.some(
                    call => /AS\s+total/i.test(call)
                )
            );

        }
    );

}

test("Admin suspended after snapshot receives no data", async () => {

    const { response } =
        await runController(

            makeRequest(),

            {

                finalAdmin: {

                    ...admin,

                    status: "suspended"

                }

            }

        );

    assert.equal(response.statusCode, 403);

    assert.equal(response.body.data, undefined);

});

// ========================================
// ERROR HANDLING
// ========================================

for (const option of [

    "failConnection",

    "failTransaction",

    "failStatistics",

    "invalidStatistics",

    "failCommit"

]) {

    test(
        "Generic error response: " + option,
        async () => {

            const { response } =
                await runController(

                    makeRequest(),

                    { [option]: true }

                );

            assert.equal(
                response.statusCode,
                503
            );

            assert.deepEqual(

                response.body,

                {

                    success: false,

                    message:
                        "Admin statistics temporarily unavailable"

                }

            );

        }
    );

}

test("Statistics failure rolls back transaction", async () => {

    const { database } =
        await runController(

            makeRequest(),

            { failStatistics: true }

        );

    assert.ok(
        database.calls.includes("rollback")
    );

    assert.ok(
        !database.calls.includes("commit")
    );

    assert.equal(
        database.calls.at(-1),
        "release"
    );

});

test("Rollback failure destroys connection", async () => {

    const { database, response } =
        await runController(

            makeRequest(),

            {

                failStatistics: true,

                failRollback: true

            }

        );

    assert.equal(response.statusCode, 503);

    assert.ok(
        database.calls.includes("destroy")
    );

    assert.ok(
        !database.calls.includes("release")
    );

});

// ========================================
// ENVIRONMENT SECURITY
// ========================================

for (const [key, value] of [

    ["NODE_ENV", "production"],

    ["DB_HOST", "remote.example"],

    ["DB_NAME", "other_database"]

]) {

    test(
        "Unsafe environment rejected: " + key,
        async () => {

            const previous = process.env[key];

            try {

                process.env[key] = value;

                const { response, database } =
                    await runController();

                assert.equal(
                    response.statusCode,
                    403
                );

                assert.equal(
                    database.calls.length,
                    0
                );

            } finally {

                if (previous === undefined) {

                    delete process.env[key];

                } else {

                    process.env[key] = previous;

                }

            }

        }
    );

}