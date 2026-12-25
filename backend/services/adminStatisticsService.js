"use strict";

const {
    normalizeStatisticsGroup,
    assertStatisticsTotal
} = require("../utils/adminStatisticsHelpers");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

// ========================================
// USER STATISTICS QUERY
// ========================================

const USER_STATISTICS_SQL = `
    SELECT
        COUNT(*) AS totalUsers,

        COUNT(
            CASE WHEN status = 'active'
            THEN 1 END
        ) AS activeUsers,

        COUNT(
            CASE WHEN status = 'suspended'
            THEN 1 END
        ) AS suspendedUsers,

        COUNT(
            CASE WHEN status = 'deleted'
            THEN 1 END
        ) AS deletedUsers

    FROM users

    WHERE role = 'user'
`;

// ========================================
// SKILLS STATISTICS QUERY
// ========================================

const SKILLS_STATISTICS_SQL = `
    SELECT

        (
            SELECT COUNT(*)
            FROM skills
        ) AS totalSkills,

        (
            SELECT COUNT(*)
            FROM user_skills
            WHERE skill_type = 'learning'
        ) AS learningEntries,

        (
            SELECT COUNT(*)
            FROM user_skills
            WHERE skill_type = 'teaching'
        ) AS teachingEntries
`;

// ========================================
// EXCHANGE STATISTICS QUERY
// ========================================

const EXCHANGE_STATISTICS_SQL = `
    SELECT

        COUNT(*) AS totalExchanges,

        COUNT(
            CASE WHEN status = 'pending'
            THEN 1 END
        ) AS pendingExchanges,

        COUNT(
            CASE WHEN status = 'accepted'
            THEN 1 END
        ) AS acceptedExchanges,

        COUNT(
            CASE WHEN status = 'rejected'
            THEN 1 END
        ) AS rejectedExchanges,

        COUNT(
            CASE WHEN status = 'cancelled'
            THEN 1 END
        ) AS cancelledExchanges,

        COUNT(
            CASE WHEN status = 'completed'
            THEN 1 END
        ) AS completedExchanges

    FROM exchange_requests
`;

// ========================================
// SESSION STATISTICS QUERY
// ========================================

const SESSION_STATISTICS_SQL = `
    SELECT

        COUNT(*) AS totalSessions,

        COUNT(
            CASE WHEN status = 'upcoming'
            THEN 1 END
        ) AS upcomingSessions,

        COUNT(
            CASE WHEN status = 'completed'
            THEN 1 END
        ) AS completedSessions,

        COUNT(
            CASE WHEN status = 'cancelled'
            THEN 1 END
        ) AS cancelledSessions

    FROM sessions
`;

// ========================================
// REPORT STATISTICS QUERY
// ========================================

const REPORT_STATISTICS_SQL = `
    SELECT

        COUNT(*) AS totalReports,

        COUNT(
            CASE WHEN status = 'pending'
            THEN 1 END
        ) AS pendingReports,

        COUNT(
            CASE WHEN status = 'under_review'
            THEN 1 END
        ) AS underReviewReports,

        COUNT(
            CASE WHEN status = 'resolved'
            THEN 1 END
        ) AS resolvedReports,

        COUNT(
            CASE WHEN status = 'dismissed'
            THEN 1 END
        ) AS dismissedReports

    FROM reports
`;

// ========================================
// DATABASE CONNECTION VALIDATION
// ========================================

function assertStatisticsConnection(connection) {

    if (!isLocalAdminEnvironment()) {

        throw new Error(
            "Admin statistics unavailable"
        );

    }

    if (
        !connection ||
        typeof connection.execute !== "function"
    ) {

        throw new TypeError(
            "Invalid statistics database connection"
        );

    }

    return true;

}

// ========================================
// FETCH USER STATISTICS
// ========================================

async function getAdminUserStatistics(connection) {

    assertStatisticsConnection(connection);

    const [rows] = await connection.execute(
        USER_STATISTICS_SQL
    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1
    ) {

        throw new Error(
            "Invalid user statistics result"
        );

    }

    const statistics = normalizeStatisticsGroup(
        "users",
        rows[0]
    );

    assertStatisticsTotal(
        statistics.totalUsers,
        [
            statistics.activeUsers,
            statistics.suspendedUsers,
            statistics.deletedUsers
        ]
    );

    return statistics;

}

// ========================================
// FETCH SKILLS STATISTICS
// ========================================

async function getAdminSkillsStatistics(connection) {

    assertStatisticsConnection(connection);

    const [rows] = await connection.execute(
        SKILLS_STATISTICS_SQL
    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1
    ) {

        throw new Error(
            "Invalid skills statistics result"
        );

    }

    return normalizeStatisticsGroup(
        "skills",
        rows[0]
    );

}

// ========================================
// FETCH EXCHANGE STATISTICS
// ========================================

async function getAdminExchangeStatistics(connection) {

    assertStatisticsConnection(connection);

    const [rows] = await connection.execute(
        EXCHANGE_STATISTICS_SQL
    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1
    ) {

        throw new Error(
            "Invalid exchange statistics result"
        );

    }

    const statistics = normalizeStatisticsGroup(
        "exchanges",
        rows[0]
    );

    assertStatisticsTotal(
        statistics.totalExchanges,
        [
            statistics.pendingExchanges,
            statistics.acceptedExchanges,
            statistics.rejectedExchanges,
            statistics.cancelledExchanges,
            statistics.completedExchanges
        ]
    );

    return statistics;

}

// ========================================
// FETCH SESSION STATISTICS
// ========================================

async function getAdminSessionStatistics(connection) {

    assertStatisticsConnection(connection);

    const [rows] = await connection.execute(
        SESSION_STATISTICS_SQL
    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1
    ) {

        throw new Error(
            "Invalid session statistics result"
        );

    }

    const statistics = normalizeStatisticsGroup(
        "sessions",
        rows[0]
    );

    assertStatisticsTotal(
        statistics.totalSessions,
        [
            statistics.upcomingSessions,
            statistics.completedSessions,
            statistics.cancelledSessions
        ]
    );

    return statistics;

}

// ========================================
// FETCH REPORT STATISTICS
// ========================================

async function getAdminReportStatistics(connection) {

    assertStatisticsConnection(connection);

    const [rows] = await connection.execute(
        REPORT_STATISTICS_SQL
    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1
    ) {

        throw new Error(
            "Invalid report statistics result"
        );

    }

    const statistics = normalizeStatisticsGroup(
        "reports",
        rows[0]
    );

    assertStatisticsTotal(
        statistics.totalReports,
        [
            statistics.pendingReports,
            statistics.underReviewReports,
            statistics.resolvedReports,
            statistics.dismissedReports
        ]
    );

    return statistics;

}

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {

    assertStatisticsConnection,

    getAdminUserStatistics,

    getAdminSkillsStatistics,

    getAdminExchangeStatistics,

    getAdminSessionStatistics,

    getAdminReportStatistics

};