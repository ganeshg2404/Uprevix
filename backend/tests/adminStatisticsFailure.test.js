"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    createAdminStatisticsController
} = require("../controllers/adminController");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

// ========================================
// FICTIONAL ADMIN
// ========================================

const admin = Object.freeze({

    id: 100,
    name: "Uprevix Demo Admin",
    email: "admin-demo@example.com",
    role: "admin",
    status: "active"

});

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
// MOCK DATABASE WITH FAILURE INJECTION
// ========================================

function makeDatabase(options = {}) {

    const calls = [];

    const statistics = makeStatistics();

    let adminReads = 0;

    function fail(stage) {

        if (options.failAt === stage) {

            throw new Error(
                "PRIVATE_TEST_ERROR_" + stage
            );

        }

    }

    const connection = {

        async query(sql) {

            if (/SET TRANSACTION/i.test(sql)) {

                calls.push("isolation");

                fail("isolation");

            } else if (/START TRANSACTION/i.test(sql)) {

                calls.push("start");

                fail("start");

            } else {

                throw new Error(
                    "Unexpected mock query"
                );

            }

            return [[], []];

        },

        async execute(sql, params) {

            if (/FROM\s+users\s+WHERE\s+id/i.test(sql)) {

                adminReads++;

                const stage =
                    adminReads === 1
                        ? "adminRead"
                        : "finalAdminRead";

                calls.push(stage);

                fail(stage);

                assert.deepEqual(
                    params,
                    [admin.id]
                );

                return [[admin], []];

            }

            const groups = [

                ["totalUsers", "users"],

                ["totalSkills", "skills"],

                ["totalExchanges", "exchanges"],

                ["totalSessions", "sessions"],

                ["totalReports", "reports"]

            ];

            for (const [field, group] of groups) {

                const pattern = new RegExp(

                    "AS\\s+" + field,

                    "i"

                );

                if (pattern.test(sql)) {

                    calls.push(group);

                    fail(group);

                    const data = {

                        ...statistics[group]

                    };

                    if (
                        options.invalidGroup === group
                    ) {

                        data[field] = -1;

                    }

                    if (
                        options.missingGroup === group
                    ) {

                        return [[], []];

                    }

                    return [[data], []];

                }

            }

            throw new Error(
                "Unexpected mock SQL"
            );

        },

        async commit() {

            calls.push("commit");

            fail("commit");

        },

        async rollback() {

            calls.push("rollback");

            if (options.failRollback) {

                throw new Error(
                    "PRIVATE_TEST_ROLLBACK_ERROR"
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

        statistics,

        async getConnection() {

            calls.push("getConnection");

            fail("getConnection");

            return connection;

        }

    };

}

// ========================================
// MOCK REQUEST AND RESPONSE
// ========================================

async function runController(options = {}) {

    assert.ok(

        isLocalAdminEnvironment(),

        "Local development required"

    );

    const database = makeDatabase(options);

    const controller =
        createAdminStatisticsController(database);

    const result = {

        status: 200,
        body: null,
        headers: {},
        responses: 0

    };

    const req = {

        user: admin,

        socket: {

            remoteAddress: "127.0.0.1"

        },

        headers: {}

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

            result.responses++;

            return this;

        }

    };

    await controller(req, res);

    return {

        ...result,

        calls: database.calls,

        statistics: database.statistics

    };

}

// ========================================
// FAILURE RESPONSE ASSERTIONS
// ========================================

function assertFailure(result) {

    assert.equal(result.status, 503);

    assert.deepEqual(

        result.body,

        {

            success: false,

            message:
                "Admin statistics temporarily unavailable"

        }

    );

    assert.equal(
        result.responses,
        1
    );

    assert.equal(
        result.body.data,
        undefined
    );

    assert.doesNotMatch(

        JSON.stringify(result.body),

        /PRIVATE_TEST|password_hash|stack|SELECT/

    );

}

function assertReleased(result) {

    assert.equal(

        result.calls.filter(

            call => call === "release"

        ).length,

        1

    );

    assert.equal(

        result.calls.includes("destroy"),

        false

    );

}

function assertRolledBack(result) {

    assert.equal(

        result.calls.filter(

            call => call === "rollback"

        ).length,

        1

    );

    assertReleased(result);

}

// ========================================
// SUCCESSFUL TRANSACTION BASELINE
// ========================================

test("Successful transaction returns HTTP 200", async () => {

    const result = await runController();

    assert.equal(result.status, 200);

    assert.equal(result.body.success, true);

    assert.deepEqual(

        result.body.data,

        result.statistics

    );

    assert.equal(result.responses, 1);

});

test("Successful transaction commits exactly once", async () => {

    const result = await runController();

    assert.equal(

        result.calls.filter(
            call => call === "commit"
        ).length,

        1

    );

    assert.equal(

        result.calls.includes("rollback"),

        false

    );

    assertReleased(result);

});

test("Successful transaction uses correct ordering", async () => {

    const result = await runController();

    const calls = result.calls;

    assert.ok(

        calls.indexOf("getConnection") <
        calls.indexOf("isolation")

    );

    assert.ok(

        calls.indexOf("isolation") <
        calls.indexOf("start")

    );

    assert.ok(

        calls.indexOf("start") <
        calls.indexOf("users")

    );

    assert.ok(

        calls.indexOf("reports") <
        calls.indexOf("commit")

    );

    assert.ok(

        calls.indexOf("commit") <
        calls.indexOf("release")

    );

});

// ========================================
// CONNECTION FAILURE
// ========================================

test("Connection acquisition failure returns 503", async () => {

    const result = await runController({

        failAt: "getConnection"

    });

    assertFailure(result);

    assert.deepEqual(

        result.calls,

        ["getConnection"]

    );

});

// ========================================
// TRANSACTION INITIALIZATION FAILURES
// ========================================

for (const stage of [

    "isolation",

    "start"

]) {

    test(

        "Transaction initialization failure: " + stage,

        async () => {

            const result = await runController({

                failAt: stage

            });

            assertFailure(result);

            assert.equal(

                result.calls.includes("commit"),

                false

            );

            assert.equal(

                result.calls.includes("users"),

                false

            );

            assertReleased(result);

        }

    );

}

// ========================================
// DATABASE ACCOUNT READ FAILURES
// ========================================

for (const stage of [

    "adminRead",

    "finalAdminRead"

]) {

    test(

        "Admin account read failure: " + stage,

        async () => {

            const result = await runController({

                failAt: stage

            });

            assertFailure(result);

            assert.ok(

                result.calls.includes(stage)

            );

            assertReleased(result);

        }

    );

}

// ========================================
// ALL FIVE STATISTICS QUERY FAILURES
// ========================================

const statisticsGroups = [

    "users",

    "skills",

    "exchanges",

    "sessions",

    "reports"

];

for (const group of statisticsGroups) {

    test(

        "Statistics query failure: " + group,

        async () => {

            const result = await runController({

                failAt: group

            });

            assertFailure(result);

            assertRolledBack(result);

            assert.equal(

                result.calls.includes("commit"),

                false

            );

            const index =
                statisticsGroups.indexOf(group);

            for (
                const laterGroup
                of statisticsGroups.slice(index + 1)
            ) {

                assert.equal(

                    result.calls.includes(laterGroup),

                    false

                );

            }

        }

    );

}

// ========================================
// INVALID STATISTICS
// ========================================

for (const group of statisticsGroups) {

    test(

        "Invalid negative counter rejected: " + group,

        async () => {

            const result = await runController({

                invalidGroup: group

            });

            assertFailure(result);

            assertRolledBack(result);

            assert.equal(

                result.calls.includes("commit"),

                false

            );

        }

    );

}

// ========================================
// MISSING STATISTICS ROW
// ========================================

for (const group of statisticsGroups) {

    test(

        "Missing statistics row rejected: " + group,

        async () => {

            const result = await runController({

                missingGroup: group

            });

            assertFailure(result);

            assertRolledBack(result);

        }

    );

}

// ========================================
// COMMIT FAILURE
// ========================================

test("Commit failure triggers rollback", async () => {

    const result = await runController({

        failAt: "commit"

    });

    assertFailure(result);

    assertRolledBack(result);

    assert.ok(

        result.calls.indexOf("commit") <
        result.calls.indexOf("rollback")

    );

});

// ========================================
// ROLLBACK FAILURE
// ========================================

test("Rollback failure destroys connection", async () => {

    const result = await runController({

        failAt: "users",

        failRollback: true

    });

    assertFailure(result);

    assert.equal(

        result.calls.filter(

            call => call === "destroy"

        ).length,

        1

    );

    assert.equal(

        result.calls.includes("release"),

        false

    );

});

test("Commit and rollback failure destroys connection", async () => {

    const result = await runController({

        failAt: "commit",

        failRollback: true

    });

    assertFailure(result);

    assert.ok(

        result.calls.includes("commit")

    );

    assert.ok(

        result.calls.includes("rollback")

    );

    assert.equal(

        result.calls.at(-1),

        "destroy"

    );

    assert.equal(

        result.calls.includes("release"),

        false

    );

});

// ========================================
// RECOVERY AFTER FAILURE
// ========================================

test("Independent request succeeds after failure", async () => {

    const failed = await runController({

        failAt: "reports"

    });

    assertFailure(failed);

    const recovered = await runController();

    assert.equal(

        recovered.status,

        200

    );

    assert.deepEqual(

        recovered.body.data,

        recovered.statistics

    );

    assertReleased(recovered);

});