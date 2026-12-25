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
    validateAdminStatistics
} = require("../utils/adminStatisticsHelpers");

const {
    getAdminUserStatistics,
    getAdminSkillsStatistics,
    getAdminExchangeStatistics,
    getAdminSessionStatistics,
    getAdminReportStatistics
} = require("../services/adminStatisticsService");

// ========================================
// DATABASE TABLE INVENTORY
// ========================================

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

// ========================================
// READ-ONLY TRANSACTION
// ========================================

async function readOnly(callback) {

    const connection = await pool.getConnection();

    let destroyed = false;

    try {

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        const result = await callback(connection);

        await connection.commit();

        return result;

    } catch (error) {

        try {

            await connection.rollback();

        } catch {

            destroyed = true;

            connection.destroy();

        }

        throw error;

    } finally {

        if (!destroyed) {

            connection.release();

        }

    }

}

// ========================================
// DATABASE FINGERPRINTS
// ========================================

async function snapshot(connection) {

    const result = {};

    for (const table of tables) {

        const [rows] = await connection.query(
            "SELECT * FROM " + table
        );

        result[table] = {

            count: rows.length,

            fingerprint: crypto
                .createHash("sha256")
                .update(

                    JSON.stringify(

                        rows.map(
                            row => JSON.stringify(row)
                        ).sort()

                    )

                )
                .digest("hex")

        };

    }

    return result;

}

// ========================================
// INDEPENDENT COUNTING HELPER
// ========================================

function countValue(rows, field, value) {

    return rows.filter(

        row => row[field] === value

    ).length;

}

// ========================================
// INDEPENDENT USER STATISTICS
// ========================================

async function calculateUsers(connection) {

    const [rows] = await connection.query(

        "SELECT role, status FROM users"

    );

    const users = rows.filter(

        row => row.role === "user"

    );

    return {

        totalUsers: users.length,

        activeUsers:
            countValue(users, "status", "active"),

        suspendedUsers:
            countValue(users, "status", "suspended"),

        deletedUsers:
            countValue(users, "status", "deleted")

    };

}

// ========================================
// INDEPENDENT SKILLS STATISTICS
// ========================================

async function calculateSkills(connection) {

    const [skills] = await connection.query(

        "SELECT id FROM skills"

    );

    const [entries] = await connection.query(

        "SELECT skill_type FROM user_skills"

    );

    return {

        totalSkills: skills.length,

        learningEntries:
            countValue(
                entries,
                "skill_type",
                "learning"
            ),

        teachingEntries:
            countValue(
                entries,
                "skill_type",
                "teaching"
            )

    };

}

// ========================================
// INDEPENDENT EXCHANGE STATISTICS
// ========================================

async function calculateExchanges(connection) {

    const [rows] = await connection.query(

        "SELECT status FROM exchange_requests"

    );

    return {

        totalExchanges: rows.length,

        pendingExchanges:
            countValue(rows, "status", "pending"),

        acceptedExchanges:
            countValue(rows, "status", "accepted"),

        rejectedExchanges:
            countValue(rows, "status", "rejected"),

        cancelledExchanges:
            countValue(rows, "status", "cancelled"),

        completedExchanges:
            countValue(rows, "status", "completed")

    };

}

// ========================================
// INDEPENDENT SESSION STATISTICS
// ========================================

async function calculateSessions(connection) {

    const [rows] = await connection.query(

        "SELECT status FROM sessions"

    );

    return {

        totalSessions: rows.length,

        upcomingSessions:
            countValue(rows, "status", "upcoming"),

        completedSessions:
            countValue(rows, "status", "completed"),

        cancelledSessions:
            countValue(rows, "status", "cancelled")

    };

}

// ========================================
// INDEPENDENT REPORT STATISTICS
// ========================================

async function calculateReports(connection) {

    const [rows] = await connection.query(

        "SELECT status FROM reports"

    );

    return {

        totalReports: rows.length,

        pendingReports:
            countValue(rows, "status", "pending"),

        underReviewReports:
            countValue(rows, "status", "under_review"),

        resolvedReports:
            countValue(rows, "status", "resolved"),

        dismissedReports:
            countValue(rows, "status", "dismissed")

    };

}

// ========================================
// EXISTING STATISTICS SERVICES
// ========================================

async function getServiceStatistics(connection) {

    return {

        users:
            await getAdminUserStatistics(connection),

        skills:
            await getAdminSkillsStatistics(connection),

        exchanges:
            await getAdminExchangeStatistics(connection),

        sessions:
            await getAdminSessionStatistics(connection),

        reports:
            await getAdminReportStatistics(connection)

    };

}

// ========================================
// INDEPENDENT STATISTICS
// ========================================

async function getIndependentStatistics(connection) {

    return {

        users:
            await calculateUsers(connection),

        skills:
            await calculateSkills(connection),

        exchanges:
            await calculateExchanges(connection),

        sessions:
            await calculateSessions(connection),

        reports:
            await calculateReports(connection)

    };

}

// ========================================
// COMPLETE VERIFICATION
// ========================================

test(
    "Independent admin statistics verification",
    async t => {

        try {

            assert.ok(

                isLocalAdminEnvironment(),

                "Local development required"

            );

            const [database] = await pool.query(

                "SELECT DATABASE() AS name"

            );

            assert.equal(

                database[0].name,

                "uprevix"

            );

            const result = await readOnly(

                async connection => {

                    const before =
                        await snapshot(connection);

                    const [admins] =
                        await connection.query(

                            "SELECT email, role, status " +
                            "FROM users WHERE role = 'admin'"

                        );

                    const service =
                        await getServiceStatistics(
                            connection
                        );

                    const independent =
                        await getIndependentStatistics(
                            connection
                        );

                    return {

                        before,

                        admins,

                        service,

                        independent

                    };

                }

            );

            // ====================================
            // ADMIN INVENTORY
            // ====================================

            await t.test(

                "Exactly one designated demo admin",

                () => {

                    assert.equal(
                        result.admins.length,
                        1
                    );

                    assert.equal(

                        result.admins[0].email,

                        "admin-demo@example.com"

                    );

                }

            );

            await t.test(

                "Actual admin remains suspended",

                () => {

                    assert.equal(

                        result.admins[0].status,

                        "suspended"

                    );

                }

            );

            // ====================================
            // RESPONSE CONTRACT
            // ====================================

            await t.test(

                "Existing service response validated",

                () => {

                    assert.deepEqual(

                        validateAdminStatistics(
                            result.service
                        ),

                        result.service

                    );

                }

            );

            await t.test(

                "Independent response validated",

                () => {

                    assert.deepEqual(

                        validateAdminStatistics(
                            result.independent
                        ),

                        result.independent

                    );

                }

            );

            // ====================================
            // COMPARE ALL 22 COUNTERS
            // ====================================

            const comparison = [];

            for (
                const [group, fields]
                of Object.entries(result.independent)
            ) {

                for (
                    const [field, expected]
                    of Object.entries(fields)
                ) {

                    const actual =
                        result.service[group][field];

                    await t.test(

                        group + "." + field,

                        () => {

                            assert.equal(

                                actual,

                                expected,

                                "Counter mismatch: " +
                                group + "." + field

                            );

                        }

                    );

                    comparison.push({

                        group,

                        counter: field,

                        service: actual,

                        independent: expected,

                        result:
                            actual === expected
                                ? "PASS"
                                : "FAIL"

                    });

                }

            }

            console.log("");

            console.log(
                "INDEPENDENT COUNTER COMPARISON"
            );

            console.table(comparison);

            await t.test(

                "Exactly 22 counters compared",

                () => {

                    assert.equal(
                        comparison.length,
                        22
                    );

                    assert.ok(

                        comparison.every(

                            item =>
                                item.result === "PASS"

                        )

                    );

                }

            );

            await t.test(

                "All five statistics groups match",

                () => {

                    assert.deepEqual(

                        result.service,

                        result.independent

                    );

                }

            );

            // ====================================
            // USER INVENTORY
            // ====================================

            await t.test(

                "Admin excluded from normal user statistics",

                () => {

                    assert.equal(

                        result.service.users.totalUsers +
                        result.admins.length,

                        result.before.users.count

                    );

                }

            );

            await t.test(

                "Five active normal users preserved",

                () => {

                    assert.deepEqual(

                        result.service.users,

                        {

                            totalUsers: 5,

                            activeUsers: 5,

                            suspendedUsers: 0,

                            deletedUsers: 0

                        }

                    );

                }

            );

            // ====================================
            // STATUS TOTALS
            // ====================================

            const users = result.service.users;

            const exchanges =
                result.service.exchanges;

            const sessions =
                result.service.sessions;

            const reports =
                result.service.reports;

            await t.test(

                "User status totals match",

                () => {

                    assert.equal(

                        users.totalUsers,

                        users.activeUsers +
                        users.suspendedUsers +
                        users.deletedUsers

                    );

                }

            );

            await t.test(

                "Exchange status totals match",

                () => {

                    assert.equal(

                        exchanges.totalExchanges,

                        exchanges.pendingExchanges +
                        exchanges.acceptedExchanges +
                        exchanges.rejectedExchanges +
                        exchanges.cancelledExchanges +
                        exchanges.completedExchanges

                    );

                }

            );

            await t.test(

                "Session status totals match",

                () => {

                    assert.equal(

                        sessions.totalSessions,

                        sessions.upcomingSessions +
                        sessions.completedSessions +
                        sessions.cancelledSessions

                    );

                }

            );

            await t.test(

                "Report status totals match",

                () => {

                    assert.equal(

                        reports.totalReports,

                        reports.pendingReports +
                        reports.underReviewReports +
                        reports.resolvedReports +
                        reports.dismissedReports

                    );

                }

            );

            await t.test(

                "Skill assignment totals match",

                () => {

                    assert.equal(

                        result.service.skills.learningEntries +
                        result.service.skills.teachingEntries,

                        result.before.user_skills.count

                    );

                }

            );

            // ====================================
            // FINAL DATABASE INTEGRITY
            // ====================================

            const final = await readOnly(

                async connection => {

                    const fingerprints =
                        await snapshot(connection);

                    const [admins] =
                        await connection.query(

                            "SELECT email, role, status " +
                            "FROM users WHERE role = 'admin'"

                        );

                    return {

                        fingerprints,

                        admins

                    };

                }

            );

            for (const table of tables) {

                await t.test(

                    table + ": content unchanged",

                    () => {

                        assert.deepEqual(

                            final.fingerprints[table],

                            result.before[table]

                        );

                    }

                );

            }

            await t.test(

                "Final admin inventory unchanged",

                () => {

                    assert.deepEqual(

                        final.admins,

                        result.admins

                    );

                }

            );

        } finally {

            await pool.end();

        }

    }
);
