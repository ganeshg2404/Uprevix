"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    getAdminSessionStatistics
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
// FICTIONAL SESSION FIXTURE
// ========================================

function makeSessions() {

    return {

        totalSessions: 10,

        upcomingSessions: 4,

        completedSessions: 5,

        cancelledSessions: 1

    };

}

// ========================================
// SERVICE EXPORT
// ========================================

test("Session statistics service exported", () => {

    assert.equal(
        typeof getAdminSessionStatistics,
        "function"
    );

});

// ========================================
// VALID STATISTICS
// ========================================

test("Valid session statistics returned", async () => {

    const fixture = makeSessions();

    const connection = makeConnection([
        fixture
    ]);

    assert.deepEqual(
        await getAdminSessionStatistics(connection),
        fixture
    );

});

test("Exactly one SQL query executed", async () => {

    const connection = makeConnection([
        makeSessions()
    ]);

    await getAdminSessionStatistics(connection);

    assert.equal(connection.calls.length, 1);

});

test("Correct sessions table used", async () => {

    const connection = makeConnection([
        makeSessions()
    ]);

    await getAdminSessionStatistics(connection);

    assert.match(
        connection.calls[0],
        /FROM\s+sessions\b/i
    );

});

for (const status of [
    "upcoming",
    "completed",
    "cancelled"
]) {

    test(
        "SQL includes status: " + status,
        async () => {

            const connection = makeConnection([
                makeSessions()
            ]);

            await getAdminSessionStatistics(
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

test("Exactly four aggregate fields returned", async () => {

    const result = await getAdminSessionStatistics(
        makeConnection([makeSessions()])
    );

    assert.deepEqual(
        Object.keys(result).sort(),
        [
            "totalSessions",
            "upcomingSessions",
            "completedSessions",
            "cancelledSessions"
        ].sort()
    );

});

test("Numeric database strings normalized", async () => {

    const fixture = makeSessions();

    const strings = Object.fromEntries(
        Object.entries(fixture).map(
            ([key, value]) => [
                key,
                String(value)
            ]
        )
    );

    assert.deepEqual(
        await getAdminSessionStatistics(
            makeConnection([strings])
        ),
        fixture
    );

});

test("Empty session inventory supported", async () => {

    const fixture = {

        totalSessions: 0,

        upcomingSessions: 0,

        completedSessions: 0,

        cancelledSessions: 0

    };

    assert.deepEqual(
        await getAdminSessionStatistics(
            makeConnection([fixture])
        ),
        fixture
    );

});

for (const field of [

    "upcomingSessions",

    "completedSessions",

    "cancelledSessions"

]) {

    test(
        "All sessions in category: " + field,
        async () => {

            const fixture = {

                totalSessions: 10,

                upcomingSessions: 0,

                completedSessions: 0,

                cancelledSessions: 0

            };

            fixture[field] = 10;

            assert.deepEqual(
                await getAdminSessionStatistics(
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
                () => getAdminSessionStatistics(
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
        () => getAdminSessionStatistics(
            makeConnection([])
        )
    );

});

test("Multiple aggregate rows rejected", async () => {

    await assert.rejects(
        () => getAdminSessionStatistics(
            makeConnection([
                makeSessions(),
                makeSessions()
            ])
        )
    );

});

test("Null database result rejected", async () => {

    await assert.rejects(
        () => getAdminSessionStatistics(
            makeConnection(null)
        )
    );

});

test("Missing session field rejected", async () => {

    const fixture = makeSessions();

    delete fixture.cancelledSessions;

    await assert.rejects(
        () => getAdminSessionStatistics(
            makeConnection([fixture])
        )
    );

});

test("Unexpected private field rejected", async () => {

    const fixture = makeSessions();

    fixture.notes = "fictional-test-note";

    await assert.rejects(
        () => getAdminSessionStatistics(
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
        "Invalid session count rejected: " + label,
        async () => {

            const fixture = makeSessions();

            fixture.upcomingSessions = value;

            await assert.rejects(
                () => getAdminSessionStatistics(
                    makeConnection([fixture])
                )
            );

        }
    );

}

test("Inconsistent session total rejected", async () => {

    const fixture = makeSessions();

    fixture.totalSessions = 100;

    await assert.rejects(
        () => getAdminSessionStatistics(
            makeConnection([fixture])
        )
    );

});

// ========================================
// SQL PRIVACY AND SECURITY
// ========================================

test("Session SQL is read-only", async () => {

    const connection = makeConnection([
        makeSessions()
    ]);

    await getAdminSessionStatistics(connection);

    assert.match(
        connection.calls[0].trim(),
        /^SELECT\b/i
    );

    assert.doesNotMatch(
        connection.calls[0],
        /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i
    );

});

test("Session private fields excluded", async () => {

    const connection = makeConnection([
        makeSessions()
    ]);

    await getAdminSessionStatistics(connection);

    assert.doesNotMatch(
        connection.calls[0],
        /\b(notes|teacher_id|learner_id|email|password_hash)\b/i
    );

});

test("Session counts use stored status", async () => {

    const connection = makeConnection([
        makeSessions()
    ]);

    await getAdminSessionStatistics(connection);

    assert.doesNotMatch(
        connection.calls[0],
        /\b(scheduled_at|UTC_TIMESTAMP|NOW)\b/i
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
        () => getAdminSessionStatistics(connection),
        /Database unavailable/
    );

});

test("Input statistics remain unchanged", async () => {

    const fixture = makeSessions();

    const before = JSON.stringify(fixture);

    await getAdminSessionStatistics(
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
                makeSessions()
            ]);

            try {

                process.env[key] = value;

                await assert.rejects(
                    () => getAdminSessionStatistics(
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