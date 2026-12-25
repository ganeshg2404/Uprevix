"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    requireAdmin
} = require("../middleware/requireAdmin");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    createAdminStatisticsController
} = require("../controllers/adminController");

const {
    validateAdminStatistics
} = require("../utils/adminStatisticsHelpers");

// ========================================
// FICTIONAL ADMIN ACCOUNT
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
// MOCK DATABASE
// ========================================

function makeDatabase(options = {}) {

    const statistics = makeStatistics();

    const calls = [];

    let adminReads = 0;

    const connection = {

        async query(sql) {

            calls.push(sql);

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
                    "Fictional database failure"
                );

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

                    return [[
                        statistics[group]
                    ], []];

                }

            }

            throw new Error(
                "Unexpected test SQL"
            );

        },

        async commit() {

            calls.push("commit");

        },

        async rollback() {

            calls.push("rollback");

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

            return connection;

        }

    };

}

// ========================================
// ISOLATED HTTP TEST HARNESS
// ========================================

async function runHttpTest(options = {}) {

    assert.ok(
        isLocalAdminEnvironment(),
        "Local development required"
    );

    const database = makeDatabase(options);

    const controller =
        createAdminStatisticsController(
            database
        );

    const app = express();

    app.disable("x-powered-by");

    // Authentication fixture exists only
    // inside this isolated test application.

    const fixtureUser =
        Object.hasOwn(options, "user")
            ? options.user
            : admin;

    app.use(
        "/api/admin",
        adminSecurity
    );

    app.use("/api/admin", (req, res, next) => {

        req.user = fixtureUser;

        next();

    });

    app.use(
        "/api/admin",
        requireAdmin
    );

    app.get(
        "/api/admin/stats",
        controller
    );

    app.use("/api/admin", (req, res) => {

        return res.status(404).json({

            success: false,

            message: "Admin endpoint not found"

        });

    });

    // Temporary random port.
    // Never expose this test server publicly.

    const server = await new Promise(
        (resolve, reject) => {

            const instance = app.listen(

                0,

                "127.0.0.1",

                () => resolve(instance)

            );

            instance.once("error", reject);

        }
    );

    try {

        const address = server.address();

        const url =
            "http://127.0.0.1:" +
            address.port +
            (
                options.path ||
                "/api/admin/stats"
            );

        const response = await fetch(

            url,

            {

                method: options.method || "GET",

                headers: options.headers || {},

                signal: AbortSignal.timeout(10000)

            }

        );

        return {

            status: response.status,

            headers: response.headers,

            body: await response.json(),

            database

        };

    } finally {

        await new Promise((resolve, reject) => {

            server.close(error => {

                if (error) {

                    reject(error);

                } else {

                    resolve();

                }

            });

            server.closeAllConnections?.();

        });

    }

}

// ========================================
// SUCCESSFUL HTTP RESPONSE
// ========================================

test("Authorized fictional admin receives HTTP 200", async () => {

    const result = await runHttpTest();

    assert.equal(result.status, 200);

    assert.equal(result.body.success, true);

});

test("Response uses JSON content type", async () => {

    const result = await runHttpTest();

    assert.match(

        result.headers.get("content-type"),

        /application\/json/

    );

});

test("Response contains five statistics groups", async () => {

    const result = await runHttpTest();

    assert.deepEqual(

        Object.keys(result.body.data).sort(),

        [

            "users",

            "skills",

            "exchanges",

            "sessions",

            "reports"

        ].sort()

    );

});

test("Response contains all 22 correct counters", async () => {

    const result = await runHttpTest();

    assert.deepEqual(

        result.body.data,

        result.database.statistics

    );

    assert.equal(

        Object.values(result.body.data)
            .flatMap(
                group => Object.values(group)
            ).length,

        22

    );

});

test("Combined response passes strict validation", async () => {

    const result = await runHttpTest();

    assert.deepEqual(

        validateAdminStatistics(
            result.body.data
        ),

        result.body.data

    );

});

test("Response exposes approved fields only", async () => {

    const result = await runHttpTest();

    assert.deepEqual(

        Object.keys(result.body).sort(),

        ["success", "message", "data"].sort()

    );

    assert.doesNotMatch(

        JSON.stringify(result.body),

        /password_hash|admin-demo@example.com|reporter_id|message_text/

    );

});

test("Success response prevents caching", async () => {

    const result = await runHttpTest();

    assert.equal(

        result.headers.get("cache-control"),

        "no-store, private, max-age=0"

    );

    assert.equal(

        result.headers.get("pragma"),

        "no-cache"

    );

    assert.equal(

        result.headers.get("expires"),

        "0"

    );

});

// ========================================
// DATABASE TRANSACTION
// ========================================

test("Read-only snapshot transaction used", async () => {

    const result = await runHttpTest();

    assert.ok(

        result.database.calls.includes(

            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"

        )

    );

});

test("Successful HTTP response commits transaction", async () => {

    const result = await runHttpTest();

    assert.equal(

        result.database.calls.filter(
            call => call === "commit"
        ).length,

        1

    );

    assert.equal(

        result.database.calls.at(-1),

        "release"

    );

});

// ========================================
// AUTHORIZATION TESTS
// ========================================

for (const [label, user, expected] of [

    ["anonymous", null, 401],

    ["normal user", {...admin, role: "user"}, 403],

    ["suspended admin", {...admin, status: "suspended"}, 403],

    ["deleted admin", {...admin, status: "deleted"}, 403],

    ["non-designated admin", {...admin, email: "other@example.com"}, 403],

    ["invalid admin ID", {...admin, id: -1}, 403]

]) {

    test(
        "Reject " + label,
        async () => {

            const result = await runHttpTest(
                { user }
            );

            assert.equal(
                result.status,
                expected
            );

            assert.equal(
                result.body.success,
                false
            );

            assert.equal(
                result.body.data,
                undefined
            );

            assert.equal(
                result.database.calls.length,
                0
            );

            assert.match(

                result.headers.get("cache-control"),

                /no-store/

            );

        }
    );

}

// ========================================
// ORIGIN SECURITY
// ========================================

for (const origin of [

    "http://localhost:5000",

    "http://127.0.0.1:5000",

    "http://localhost:5500",

    "http://127.0.0.1:5500"

]) {

    test(
        "Authorized fixture with local origin: " + origin,
        async () => {

            const result = await runHttpTest({

                headers: {

                    Origin: origin

                }

            });

            assert.equal(result.status, 200);

        }
    );

}

for (const headers of [

    {

        Origin: "https://untrusted.example"

    },

    {

        Origin: "null"

    },

    {

        "Sec-Fetch-Site": "cross-site"

    },

    {

        Origin: "http://localhost:5500",

        "Sec-Fetch-Site": "cross-site"

    }

]) {

    test(
        "Reject unsafe origin: " + JSON.stringify(headers),
        async () => {

            const result = await runHttpTest(
                { headers }
            );

            assert.equal(result.status, 403);

            assert.equal(
                result.body.data,
                undefined
            );

            assert.equal(
                result.database.calls.length,
                0
            );

        }
    );

}

// ========================================
// DATABASE ACCOUNT REVALIDATION
// ========================================

test("Missing database admin receives 403", async () => {

    const result = await runHttpTest({

        missingAdmin: true

    });

    assert.equal(result.status, 403);

    assert.equal(result.body.data, undefined);

    assert.ok(

        result.database.calls.includes(
            "rollback"
        )

    );

});

test("Suspended database admin receives 403", async () => {

    const result = await runHttpTest({

        databaseAdmin: {

            ...admin,

            status: "suspended"

        }

    });

    assert.equal(result.status, 403);

    assert.equal(result.body.data, undefined);

});

test("Admin suspended after snapshot receives no statistics", async () => {

    const result = await runHttpTest({

        finalAdmin: {

            ...admin,

            status: "suspended"

        }

    });

    assert.equal(result.status, 403);

    assert.equal(result.body.data, undefined);

});

// ========================================
// ERROR HANDLING
// ========================================

test("Database failure returns generic HTTP 503", async () => {

    const result = await runHttpTest({

        failStatistics: true

    });

    assert.equal(result.status, 503);

    assert.deepEqual(

        result.body,

        {

            success: false,

            message:
                "Admin statistics temporarily unavailable"

        }

    );

    assert.ok(

        result.database.calls.includes(
            "rollback"
        )

    );

    assert.equal(

        result.database.calls.at(-1),

        "release"

    );

});

// ========================================
// UNSUPPORTED METHODS
// ========================================

for (const method of [

    "POST",

    "PUT",

    "PATCH",

    "DELETE"

]) {

    test(
        "Unsupported method returns 404: " + method,
        async () => {

            const result = await runHttpTest(
                { method }
            );

            assert.equal(result.status, 404);

            assert.equal(
                result.body.data,
                undefined
            );

            assert.equal(
                result.database.calls.length,
                0
            );

        }
    );

}

test("Unknown admin endpoint returns 404", async () => {

    const result = await runHttpTest({

        path: "/api/admin/unknown-test-endpoint"

    });

    assert.equal(result.status, 404);

    assert.equal(result.body.data, undefined);

});