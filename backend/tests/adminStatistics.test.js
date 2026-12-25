"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    ADMIN_STATISTICS_FIELDS,
    normalizeAdminCount,
    normalizeStatisticsGroup,
    assertStatisticsTotal,
    validateAdminStatistics,
    calculateAdminPercentage
} = require("../utils/adminStatisticsHelpers");

// ========================================
// FICTIONAL STATISTICS FIXTURE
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
            learningEntries: 8,
            teachingEntries: 6
        },

        exchanges: {
            totalExchanges: 5,
            pendingExchanges: 1,
            acceptedExchanges: 1,
            rejectedExchanges: 1,
            cancelledExchanges: 1,
            completedExchanges: 1
        },

        sessions: {
            totalSessions: 3,
            upcomingSessions: 1,
            completedSessions: 1,
            cancelledSessions: 1
        },

        reports: {
            totalReports: 4,
            pendingReports: 1,
            underReviewReports: 1,
            resolvedReports: 1,
            dismissedReports: 1
        }

    };

}

// ========================================
// FIELD DEFINITIONS
// ========================================

test("Five statistics categories defined", () => {

    assert.equal(
        Object.keys(ADMIN_STATISTICS_FIELDS).length,
        5
    );

});

test("Exactly 22 statistics fields defined", () => {

    const total = Object.values(
        ADMIN_STATISTICS_FIELDS
    ).reduce(
        (sum, fields) => sum + fields.length,
        0
    );

    assert.equal(total, 22);

});

test("Statistics field definitions immutable", () => {

    assert.ok(
        Object.isFrozen(ADMIN_STATISTICS_FIELDS)
    );

    for (const fields of Object.values(
        ADMIN_STATISTICS_FIELDS
    )) {

        assert.ok(Object.isFrozen(fields));

    }

});

// ========================================
// VALID COUNTS
// ========================================

for (const [value, expected] of [

    [0, 0],
    [1, 1],
    [25, 25],
    ["0", 0],
    ["1", 1],
    ["25", 25],
    [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER],
    [String(Number.MAX_SAFE_INTEGER), Number.MAX_SAFE_INTEGER]

]) {

    test("Valid count: " + String(value), () => {

        assert.equal(
            normalizeAdminCount(value),
            expected
        );

    });

}

// ========================================
// INVALID COUNTS
// ========================================

const invalidCounts = [

    ["null", null],
    ["undefined", undefined],
    ["true", true],
    ["false", false],
    ["empty string", ""],
    ["whitespace", " "],
    ["negative number", -1],
    ["negative string", "-1"],
    ["decimal number", 1.5],
    ["decimal string", "1.5"],
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["negative Infinity", -Infinity],
    ["alphabetic string", "abc"],
    ["array", []],
    ["object", {}],
    ["unsafe number", Number.MAX_SAFE_INTEGER + 1],
    ["unsafe string", "9007199254740992"],
    ["scientific notation", "1e3"],
    ["hexadecimal", "0x10"],
    ["leading zero", "01"],
    ["leading whitespace", " 5"],
    ["trailing whitespace", "5 "],
    ["bigint", 1n]

];

for (const [label, value] of invalidCounts) {

    test("Reject invalid count: " + label, () => {

        assert.throws(
            () => normalizeAdminCount(value)
        );

    });

}

// ========================================
// GROUP VALIDATION
// ========================================

test("Valid user statistics group", () => {

    const fixture = makeStatistics();

    assert.deepEqual(
        normalizeStatisticsGroup(
            "users",
            fixture.users
        ),
        fixture.users
    );

});

test("Numeric strings normalized", () => {

    const result = normalizeStatisticsGroup(
        "users",
        {
            totalUsers: "5",
            activeUsers: "3",
            suspendedUsers: "1",
            deletedUsers: "1"
        }
    );

    assert.deepEqual(
        result,
        makeStatistics().users
    );

});

test("Unknown statistics category rejected", () => {

    assert.throws(
        () => normalizeStatisticsGroup(
            "unknown",
            {}
        )
    );

});

test("Missing statistics field rejected", () => {

    const fixture = makeStatistics();

    delete fixture.users.deletedUsers;

    assert.throws(
        () => normalizeStatisticsGroup(
            "users",
            fixture.users
        )
    );

});

test("Unexpected statistics field rejected", () => {

    const fixture = makeStatistics();

    fixture.users.password_hash = "test-only";

    assert.throws(
        () => normalizeStatisticsGroup(
            "users",
            fixture.users
        )
    );

});

test("Null statistics group rejected", () => {

    assert.throws(
        () => normalizeStatisticsGroup(
            "users",
            null
        )
    );

});

test("Array statistics group rejected", () => {

    assert.throws(
        () => normalizeStatisticsGroup(
            "users",
            []
        )
    );

});

test("Inherited statistics fields rejected", () => {

    const values = Object.create(
        makeStatistics().users
    );

    assert.throws(
        () => normalizeStatisticsGroup(
            "users",
            values
        )
    );

});

// ========================================
// TOTAL CONSISTENCY
// ========================================

test("Valid aggregate total accepted", () => {

    assert.equal(
        assertStatisticsTotal(5, [3, 1, 1]),
        true
    );

});

test("Zero aggregate total accepted", () => {

    assert.equal(
        assertStatisticsTotal(0, [0, 0]),
        true
    );

});

test("Inconsistent aggregate rejected", () => {

    assert.throws(
        () => assertStatisticsTotal(5, [2, 1, 1])
    );

});

test("Invalid aggregate component rejected", () => {

    assert.throws(
        () => assertStatisticsTotal(5, [5, null])
    );

});

test("Aggregate overflow rejected", () => {

    assert.throws(
        () => assertStatisticsTotal(
            Number.MAX_SAFE_INTEGER,
            [Number.MAX_SAFE_INTEGER, 1]
        )
    );

});

test("Empty aggregate components rejected", () => {

    assert.throws(
        () => assertStatisticsTotal(0, [])
    );

});

// ========================================
// COMPLETE STATISTICS VALIDATION
// ========================================

test("Complete 22-field statistics accepted", () => {

    const fixture = makeStatistics();

    assert.deepEqual(
        validateAdminStatistics(fixture),
        fixture
    );

});

test("Statistics input remains unchanged", () => {

    const fixture = makeStatistics();

    const before = JSON.stringify(fixture);

    validateAdminStatistics(fixture);

    assert.equal(
        JSON.stringify(fixture),
        before
    );

});

test("Missing statistics category rejected", () => {

    const fixture = makeStatistics();

    delete fixture.reports;

    assert.throws(
        () => validateAdminStatistics(fixture)
    );

});

test("Unexpected statistics category rejected", () => {

    const fixture = makeStatistics();

    fixture.privateMessages = {};

    assert.throws(
        () => validateAdminStatistics(fixture)
    );

});

for (const [category, field] of [

    ["users", "totalUsers"],
    ["exchanges", "totalExchanges"],
    ["sessions", "totalSessions"],
    ["reports", "totalReports"]

]) {

    test("Reject inconsistent " + category, () => {

        const fixture = makeStatistics();

        fixture[category][field]++;

        assert.throws(
            () => validateAdminStatistics(fixture)
        );

    });

}

test("All-zero statistics accepted", () => {

    const fixture = makeStatistics();

    for (const group of Object.values(fixture)) {

        for (const field of Object.keys(group)) {

            group[field] = 0;

        }

    }

    assert.deepEqual(
        validateAdminStatistics(fixture),
        fixture
    );

});

// ========================================
// PERCENTAGE CALCULATION
// ========================================

for (const [count, total, expected] of [

    [0, 0, 0],
    [0, 10, 0],
    [1, 4, 25],
    [3, 4, 75],
    [1, 3, 33.33],
    [2, 3, 66.67],
    [5, 5, 100],
    ["2", "5", 40]

]) {

    test(
        "Percentage: " + count + "/" + total,
        () => {

            assert.equal(
                calculateAdminPercentage(
                    count,
                    total
                ),
                expected
            );

        }
    );

}

test("Percentage above total rejected", () => {

    assert.throws(
        () => calculateAdminPercentage(6, 5)
    );

});

test("Positive count with zero total rejected", () => {

    assert.throws(
        () => calculateAdminPercentage(1, 0)
    );

});

test("Negative percentage count rejected", () => {

    assert.throws(
        () => calculateAdminPercentage(-1, 5)
    );

});

test("Invalid percentage total rejected", () => {

    assert.throws(
        () => calculateAdminPercentage(1, null)
    );

});