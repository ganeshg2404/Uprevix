"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    getAdminReportStatistics
} = require("../services/adminStatisticsService");

// ========================================
// MOCK DATABASE CONNECTION
// ========================================

function makeConnection(rows) {

    const calls = [];

    return {

        calls,

        async execute(sql) {

            calls.push(sql);

            return [rows, []];

        }

    };

}

// ========================================
// FICTIONAL REPORT FIXTURE
// ========================================

function makeReports() {

    return {

        totalReports: 10,

        pendingReports: 3,

        underReviewReports: 2,

        resolvedReports: 4,

        dismissedReports: 1

    };

}

// ========================================
// SERVICE EXPORT
// ========================================

test("Report statistics service exported", () => {

    assert.equal(
        typeof getAdminReportStatistics,
        "function"
    );

});

// ========================================
// VALID STATISTICS
// ========================================

test("Valid report statistics returned", async () => {

    const fixture = makeReports();

    assert.deepEqual(
        await getAdminReportStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

test("Exactly one SQL query executed", async () => {

    const connection = makeConnection([
        makeReports()
    ]);

    await getAdminReportStatistics(connection);

    assert.equal(connection.calls.length, 1);

});

test("Correct reports table used", async () => {

    const connection = makeConnection([
        makeReports()
    ]);

    await getAdminReportStatistics(connection);

    assert.match(
        connection.calls[0],
        /FROM\s+reports\b/i
    );

});

for (const status of [

    "pending",

    "under_review",

    "resolved",

    "dismissed"

]) {

    test(
        "SQL includes status: " + status,
        async () => {

            const connection = makeConnection([
                makeReports()
            ]);

            await getAdminReportStatistics(
                connection
            );

            const pattern = new RegExp(
                "status\\s*=\\s*'" + status + "'",
                "i"
            );

            assert.match(
                connection.calls[0],
                pattern
            );

        }
    );

}

test("Exactly five report counters returned", async () => {

    const result = await getAdminReportStatistics(
        makeConnection([makeReports()])
    );

    assert.deepEqual(
        Object.keys(result).sort(),
        Object.keys(makeReports()).sort()
    );

});

test("Numeric database strings normalized", async () => {

    const fixture = makeReports();

    const strings = Object.fromEntries(
        Object.entries(fixture).map(
            ([key, value]) => [
                key,
                String(value)
            ]
        )
    );

    assert.deepEqual(
        await getAdminReportStatistics(
            makeConnection([strings])
        ),
        fixture
    );

});

test("Empty report inventory supported", async () => {

    const fixture = {

        totalReports: 0,

        pendingReports: 0,

        underReviewReports: 0,

        resolvedReports: 0,

        dismissedReports: 0

    };

    assert.deepEqual(
        await getAdminReportStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

for (const field of [

    "pendingReports",

    "underReviewReports",

    "resolvedReports",

    "dismissedReports"

]) {

    test(
        "All reports in category: " + field,
        async () => {

            const fixture = {

                totalReports: 10,

                pendingReports: 0,

                underReviewReports: 0,

                resolvedReports: 0,

                dismissedReports: 0

            };

            fixture[field] = 10;

            assert.deepEqual(
                await getAdminReportStatistics(
                    makeConnection([fixture])
                ),
                fixture
            );

        }
    );

}

// ========================================
// INVALID CONNECTIONS
// ========================================

for (const [label, connection] of [

    ["null", null],

    ["undefined", undefined],

    ["empty object", {}],

    ["invalid execute method", { execute: true }]

]) {

    test(
        "Reject invalid connection: " + label,
        async () => {

            await assert.rejects(
                () => getAdminReportStatistics(
                    connection
                )
            );

        }
    );

}

// ========================================
// INVALID DATABASE RESULTS
// ========================================

test("Empty database result rejected", async () => {

    await assert.rejects(
        () => getAdminReportStatistics(
            makeConnection([])
        )
    );

});

test("Multiple aggregate rows rejected", async () => {

    await assert.rejects(
        () => getAdminReportStatistics(
            makeConnection([
                makeReports(),
                makeReports()
            ])
        )
    );

});

test("Null database result rejected", async () => {

    await assert.rejects(
        () => getAdminReportStatistics(
            makeConnection(null)
        )
    );

});

test("Missing report field rejected", async () => {

    const fixture = makeReports();

    delete fixture.dismissedReports;

    await assert.rejects(
        () => getAdminReportStatistics(
            makeConnection([fixture])
        )
    );

});

test("Unexpected private report field rejected", async () => {

    const fixture = makeReports();

    fixture.details = "fictional-test-details";

    await assert.rejects(
        () => getAdminReportStatistics(
            makeConnection([fixture])
        )
    );

});

for (const [label, value] of [

    ["negative", -1],

    ["null", null],

    ["decimal", 1.5],

    ["boolean", true],

    ["unsafe integer", Number.MAX_SAFE_INTEGER + 1]

]) {

    test(
        "Invalid report count rejected: " + label,
        async () => {

            const fixture = makeReports();

            fixture.pendingReports = value;

            await assert.rejects(
                () => getAdminReportStatistics(
                    makeConnection([fixture])
                )
            );

        }
    );

}

test("Inconsistent report totals rejected", async () => {

    const fixture = makeReports();

    fixture.totalReports = 100;

    await assert.rejects(
        () => getAdminReportStatistics(
            makeConnection([fixture])
        )
    );

});

// ========================================
// SQL SECURITY AND PRIVACY
// ========================================

test("Report SQL is read-only", async () => {

    const connection = makeConnection([
        makeReports()
    ]);

    await getAdminReportStatistics(connection);

    assert.match(
        connection.calls[0].trim(),
        /^SELECT\b/i
    );

    assert.doesNotMatch(
        connection.calls[0],
        /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i
    );

});

test("Private report fields excluded", async () => {

    const connection = makeConnection([
        makeReports()
    ]);

    await getAdminReportStatistics(connection);

    assert.doesNotMatch(
        connection.calls[0],
        /\b(reason|details|reporter_id|reported_user_id|email|password_hash)\b/i
    );

});

test("Historical reports included", async () => {

    const connection = makeConnection([
        makeReports()
    ]);

    await getAdminReportStatistics(connection);

    assert.doesNotMatch(
        connection.calls[0],
        /\b(created_at|updated_at|UTC_TIMESTAMP|NOW)\b/i
    );

});

// ========================================
// ERROR HANDLING
// ========================================

test("Database error propagated", async () => {

    const connection = {

        async execute() {

            throw new Error(
                "Database unavailable"
            );

        }

    };

    await assert.rejects(
        () => getAdminReportStatistics(connection),
        /Database unavailable/
    );

});

test("Input statistics remain unchanged", async () => {

    const fixture = makeReports();

    const before = JSON.stringify(fixture);

    await getAdminReportStatistics(
        makeConnection([fixture])
    );

    assert.equal(
        JSON.stringify(fixture),
        before
    );

});

// ========================================
// LOCAL ENVIRONMENT SECURITY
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

            const connection = makeConnection([
                makeReports()
            ]);

            try {

                process.env[key] = value;

                await assert.rejects(
                    () => getAdminReportStatistics(
                        connection
                    )
                );

                assert.equal(
                    connection.calls.length,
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