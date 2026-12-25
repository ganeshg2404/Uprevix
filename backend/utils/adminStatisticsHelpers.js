"use strict";

// ========================================
// ADMIN STATISTICS FIELD DEFINITIONS
// ========================================

const ADMIN_STATISTICS_FIELDS = Object.freeze({

    users: Object.freeze([
        "totalUsers",
        "activeUsers",
        "suspendedUsers",
        "deletedUsers"
    ]),

    skills: Object.freeze([
        "totalSkills",
        "learningEntries",
        "teachingEntries"
    ]),

    exchanges: Object.freeze([
        "totalExchanges",
        "pendingExchanges",
        "acceptedExchanges",
        "rejectedExchanges",
        "cancelledExchanges",
        "completedExchanges"
    ]),

    sessions: Object.freeze([
        "totalSessions",
        "upcomingSessions",
        "completedSessions",
        "cancelledSessions"
    ]),

    reports: Object.freeze([
        "totalReports",
        "pendingReports",
        "underReviewReports",
        "resolvedReports",
        "dismissedReports"
    ])

});

// ========================================
// SAFE COUNT NORMALIZATION
// ========================================

function normalizeAdminCount(value) {

    let count;

    if (typeof value === "number") {

        count = value;

    } else if (
        typeof value === "string" &&
        /^(0|[1-9][0-9]*)$/.test(value)
    ) {

        count = Number(value);

    } else {

        throw new TypeError(
            "Invalid statistics count type"
        );

    }

    if (
        !Number.isSafeInteger(count) ||
        count < 0
    ) {

        throw new RangeError(
            "Invalid statistics count value"
        );

    }

    return count === 0 ? 0 : count;

}

// ========================================
// STATISTICS GROUP NORMALIZATION
// ========================================

function normalizeStatisticsGroup(
    category,
    values
) {

    if (
        !Object.hasOwn(
            ADMIN_STATISTICS_FIELDS,
            category
        )
    ) {

        throw new Error(
            "Unknown statistics category"
        );

    }

    if (
        values === null ||
        typeof values !== "object" ||
        Array.isArray(values)
    ) {

        throw new TypeError(
            "Invalid statistics group"
        );

    }

    const fields =
        ADMIN_STATISTICS_FIELDS[category];

    const actualKeys = Object.keys(values);

    if (actualKeys.length !== fields.length) {

        throw new Error(
            "Unexpected statistics fields"
        );

    }

    const normalized = {};

    for (const field of fields) {

        if (!Object.hasOwn(values, field)) {

            throw new Error(
                "Missing statistics field: " +
                field
            );

        }

        normalized[field] =
            normalizeAdminCount(values[field]);

    }

    return normalized;

}

// ========================================
// AGGREGATE TOTAL VALIDATION
// ========================================

function assertStatisticsTotal(
    total,
    components
) {

    const expected =
        normalizeAdminCount(total);

    if (
        !Array.isArray(components) ||
        components.length === 0
    ) {

        throw new TypeError(
            "Invalid statistics components"
        );

    }

    let sum = 0;

    for (const component of components) {

        sum += normalizeAdminCount(component);

        if (!Number.isSafeInteger(sum)) {

            throw new RangeError(
                "Statistics total overflow"
            );

        }

    }

    if (expected !== sum) {

        throw new Error(
            "Statistics total mismatch"
        );

    }

    return true;

}

// ========================================
// COMPLETE ADMIN STATISTICS VALIDATION
// ========================================

function validateAdminStatistics(values) {

    if (
        values === null ||
        typeof values !== "object" ||
        Array.isArray(values)
    ) {

        throw new TypeError(
            "Invalid admin statistics"
        );

    }

    const categories = Object.keys(
        ADMIN_STATISTICS_FIELDS
    );

    if (
        Object.keys(values).length !==
        categories.length
    ) {

        throw new Error(
            "Unexpected statistics categories"
        );

    }

    const result = {};

    for (const category of categories) {

        if (!Object.hasOwn(values, category)) {

            throw new Error(
                "Missing statistics category: " +
                category
            );

        }

        result[category] =
            normalizeStatisticsGroup(
                category,
                values[category]
            );

    }

    const u = result.users;
    const e = result.exchanges;
    const s = result.sessions;
    const r = result.reports;

    assertStatisticsTotal(
        u.totalUsers,
        [
            u.activeUsers,
            u.suspendedUsers,
            u.deletedUsers
        ]
    );

    assertStatisticsTotal(
        e.totalExchanges,
        [
            e.pendingExchanges,
            e.acceptedExchanges,
            e.rejectedExchanges,
            e.cancelledExchanges,
            e.completedExchanges
        ]
    );

    assertStatisticsTotal(
        s.totalSessions,
        [
            s.upcomingSessions,
            s.completedSessions,
            s.cancelledSessions
        ]
    );

    assertStatisticsTotal(
        r.totalReports,
        [
            r.pendingReports,
            r.underReviewReports,
            r.resolvedReports,
            r.dismissedReports
        ]
    );

    return result;

}

// ========================================
// SAFE PERCENTAGE CALCULATION
// ========================================

function calculateAdminPercentage(
    count,
    total
) {

    const numerator =
        normalizeAdminCount(count);

    const denominator =
        normalizeAdminCount(total);

    if (numerator > denominator) {

        throw new RangeError(
            "Count exceeds statistics total"
        );

    }

    if (denominator === 0) {

        return 0;

    }

    return Math.round(
        (numerator / denominator) * 10000
    ) / 100;

}

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {

    ADMIN_STATISTICS_FIELDS,

    normalizeAdminCount,

    normalizeStatisticsGroup,

    assertStatisticsTotal,

    validateAdminStatistics,

    calculateAdminPercentage

};