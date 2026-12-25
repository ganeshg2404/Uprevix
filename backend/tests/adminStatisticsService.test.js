"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    assertStatisticsConnection,
    getAdminUserStatistics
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

function makeUserStatistics() {

    return {

        totalUsers: 5,

        activeUsers: 3,

        suspendedUsers: 1,

        deletedUsers: 1

    };

}

// ========================================
// SERVICE EXPORTS
// ========================================

test("User statistics service exported", () => {

    assert.equal(
        typeof getAdminUserStatistics,
        "function"
    );

});

test("Connection validator exported", () => {

    assert.equal(
        typeof assertStatisticsConnection,
        "function"
    );

});

// ========================================
// VALID CONNECTION
// ========================================

test("Valid database connection accepted", () => {

    const connection = makeConnection([]);

    assert.equal(
        assertStatisticsConnection(connection),
        true
    );

});

// ========================================
// INVALID CONNECTIONS
// ========================================

for (const [label, connection] of [

    ["null", null],

    ["undefined", undefined],

    ["empty object", {}],

    ["invalid execute method", { execute: true }]

]) {

    test("Reject connection: " + label, async () => {

        await assert.rejects(
            () => getAdminUserStatistics(connection)
        );

    });

}

// ========================================
// VALID STATISTICS
// ========================================

test("Valid user statistics returned", async () => {

    const fixture = makeUserStatistics();

    const connection = makeConnection([fixture]);

    const result = await getAdminUserStatistics(
        connection
    );

    assert.deepEqual(result, fixture);

});

test("Exactly one SQL query executed", async () => {

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    await getAdminUserStatistics(connection);

    assert.equal(connection.calls.length, 1);

});

test("Admin accounts excluded by SQL", async () => {

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    await getAdminUserStatistics(connection);

    assert.match(
        connection.calls[0],
        /WHERE\s+role\s*=\s*'user'/i
    );

});

test("SQL query is read-only", async () => {

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    await getAdminUserStatistics(connection);

    assert.match(
        connection.calls[0].trim(),
        /^SELECT\b/i
    );

    assert.doesNotMatch(
        connection.calls[0],
        /\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE)\b/i
    );

});

test("SQL does not select private fields", async () => {

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    await getAdminUserStatistics(connection);

    assert.doesNotMatch(
        connection.calls[0],
        /\b(password_hash|email|name|bio)\b/i
    );

});

test("All four aggregate fields returned", async () => {

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    const result = await getAdminUserStatistics(
        connection
    );

    assert.deepEqual(
        Object.keys(result).sort(),
        [
            "totalUsers",
            "activeUsers",
            "suspendedUsers",
            "deletedUsers"
        ].sort()
    );

});

test("Numeric database strings normalized", async () => {

    const connection = makeConnection([{

        totalUsers: "5",

        activeUsers: "3",

        suspendedUsers: "1",

        deletedUsers: "1"

    }]);

    const result = await getAdminUserStatistics(
        connection
    );

    assert.deepEqual(
        result,
        makeUserStatistics()
    );

});

test("Empty platform statistics supported", async () => {

    const fixture = {

        totalUsers: 0,

        activeUsers: 0,

        suspendedUsers: 0,

        deletedUsers: 0

    };

    const connection = makeConnection([fixture]);

    assert.deepEqual(
        await getAdminUserStatistics(connection),
        fixture
    );

});

test("All active users supported", async () => {

    const fixture = {

        totalUsers: 5,

        activeUsers: 5,

        suspendedUsers: 0,

        deletedUsers: 0

    };

    const connection = makeConnection([fixture]);

    assert.deepEqual(
        await getAdminUserStatistics(connection),
        fixture
    );

});

test("All suspended users supported", async () => {

    const fixture = {

        totalUsers: 5,

        activeUsers: 0,

        suspendedUsers: 5,

        deletedUsers: 0

    };

    const connection = makeConnection([fixture]);

    assert.deepEqual(
        await getAdminUserStatistics(connection),
        fixture
    );

});

test("All deleted users supported", async () => {

    const fixture = {

        totalUsers: 5,

        activeUsers: 0,

        suspendedUsers: 0,

        deletedUsers: 5

    };

    const connection = makeConnection([fixture]);

    assert.deepEqual(
        await getAdminUserStatistics(connection),
        fixture
    );

});

// ========================================
// INVALID DATABASE RESULTS
// ========================================

test("Empty database result rejected", async () => {

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([])
        )
    );

});

test("Multiple aggregate rows rejected", async () => {

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([
                makeUserStatistics(),
                makeUserStatistics()
            ])
        )
    );

});

test("Invalid database result type rejected", async () => {

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection(null)
        )
    );

});

test("Missing statistics field rejected", async () => {

    const fixture = makeUserStatistics();

    delete fixture.deletedUsers;

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([fixture])
        )
    );

});

test("Unexpected private field rejected", async () => {

    const fixture = makeUserStatistics();

    fixture.password_hash = "fictional-test-value";

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([fixture])
        )
    );

});

test("Negative statistics rejected", async () => {

    const fixture = makeUserStatistics();

    fixture.activeUsers = -1;

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([fixture])
        )
    );

});

test("Null statistics rejected", async () => {

    const fixture = makeUserStatistics();

    fixture.activeUsers = null;

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([fixture])
        )
    );

});

test("Inconsistent user totals rejected", async () => {

    const fixture = makeUserStatistics();

    fixture.totalUsers = 10;

    await assert.rejects(
        () => getAdminUserStatistics(
            makeConnection([fixture])
        )
    );

});

// ========================================
// ERROR HANDLING
// ========================================

test("Database errors propagate to controller", async () => {

    const connection = {

        async execute() {

            throw new Error("Database unavailable");

        }

    };

    await assert.rejects(
        () => getAdminUserStatistics(connection),
        /Database unavailable/
    );

});

test("Service does not mutate database result", async () => {

    const fixture = makeUserStatistics();

    const before = JSON.stringify(fixture);

    await getAdminUserStatistics(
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

test("Production environment rejected before query", async () => {

    const previous = process.env.NODE_ENV;

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    try {

        process.env.NODE_ENV = "production";

        await assert.rejects(
            () => getAdminUserStatistics(connection)
        );

        assert.equal(connection.calls.length, 0);

    } finally {

        if (previous === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = previous;

        }

    }

});

test("Non-local database environment rejected", async () => {

    const previous = process.env.DB_HOST;

    const connection = makeConnection([
        makeUserStatistics()
    ]);

    try {

        process.env.DB_HOST = "remote.example";

        await assert.rejects(
            () => getAdminUserStatistics(connection)
        );

        assert.equal(connection.calls.length, 0);

    } finally {

        if (previous === undefined) {

            delete process.env.DB_HOST;

        } else {

            process.env.DB_HOST = previous;

        }

    }

});