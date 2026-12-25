"use strict";

const { pool } = require("../config/db");

const {
    hasAdminAccess,
    isAllowedAdminOrigin,
    isDemoAdminAccount,
    preventAdminCache
} = require("../utils/adminHelpers");

const {
    getAdminUserStatistics,
    getAdminSkillsStatistics,
    getAdminExchangeStatistics,
    getAdminSessionStatistics,
    getAdminReportStatistics
} = require("../services/adminStatisticsService");

// ========================================
// CURRENT ADMIN ACCOUNT
// ========================================

function getCurrentAdmin(req, res) {

    if (!req.user) {

        return res.status(401).json({

            success: false,

            message: "Authentication required"

        });

    }

    if (
        !hasAdminAccess(req) ||
        !isAllowedAdminOrigin(req)
    ) {

        return res.status(403).json({

            success: false,

            message: "Admin access restricted"

        });

    }

    return res.status(200).json({

        success: true,

        message: "Admin authenticated successfully",

        data: {

            id: req.user.id,

            name: req.user.name,

            email: req.user.email,

            role: req.user.role,

            status: req.user.status

        }

    });

}

// ========================================
// COMBINED STATISTICS CONTROLLER FACTORY
// ========================================

function createAdminStatisticsController(
    databasePool = pool
) {

    return async function getAdminDashboardStatistics(
        req,
        res
    ) {

        preventAdminCache(req, res, () => {});

        // Authentication

        if (!req.user) {

            return res.status(401).json({

                success: false,

                message: "Authentication required"

            });

        }

        // Authorization

        if (
            !hasAdminAccess(req) ||
            !isAllowedAdminOrigin(req)
        ) {

            return res.status(403).json({

                success: false,

                message: "Admin access restricted"

            });

        }

        let connection;

        let transactionStarted = false;

        try {

            connection =
                await databasePool.getConnection();

            // Consistent read-only transaction

            await connection.query(
                "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
            );

            await connection.query(
                "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
            );

            transactionStarted = true;

            // Verify current database account

            const [admins] = await connection.execute(

                `SELECT id, name, email, role, status
                 FROM users
                 WHERE id = ?
                 LIMIT 1`,

                [req.user.id]

            );

            if (
                admins.length !== 1 ||
                admins[0].id !== req.user.id ||
                !isDemoAdminAccount(admins[0])
            ) {

                await connection.rollback();

                transactionStarted = false;

                return res.status(403).json({

                    success: false,

                    message: "Admin access restricted"

                });

            }

            // Fetch user statistics

            const users =
                await getAdminUserStatistics(
                    connection
                );

            // Fetch skills statistics

            const skills =
                await getAdminSkillsStatistics(
                    connection
                );

            // Fetch exchange statistics

            const exchanges =
                await getAdminExchangeStatistics(
                    connection
                );

            // Fetch session statistics

            const sessions =
                await getAdminSessionStatistics(
                    connection
                );

            // Fetch report statistics

            const reports =
                await getAdminReportStatistics(
                    connection
                );

            // Combine statistics

            const data = {

                users,

                skills,

                exchanges,

                sessions,

                reports

            };

            // Validate combined counter inventory

            const counters = [

                ...Object.values(users),

                ...Object.values(skills),

                ...Object.values(exchanges),

                ...Object.values(sessions),

                ...Object.values(reports)

            ];

            if (
                counters.length !== 22 ||
                !counters.every(
                    value =>
                        Number.isSafeInteger(value) &&
                        value >= 0
                )
            ) {

                throw new Error(
                    "Invalid combined statistics"
                );

            }

            // Complete read-only transaction

            await connection.commit();

            transactionStarted = false;

            // Recheck authorization against latest DB state

            const [currentAdmins] =
                await connection.execute(

                    `SELECT id, name, email, role, status
                     FROM users
                     WHERE id = ?
                     LIMIT 1`,

                    [req.user.id]

                );

            if (
                currentAdmins.length !== 1 ||
                currentAdmins[0].id !== req.user.id ||
                !isDemoAdminAccount(currentAdmins[0])
            ) {

                return res.status(403).json({

                    success: false,

                    message: "Admin access restricted"

                });

            }

            // Return aggregate statistics only

            return res.status(200).json({

                success: true,

                message:
                    "Admin dashboard statistics fetched successfully",

                data

            });

        } catch (error) {

            if (
                connection &&
                transactionStarted
            ) {

                try {

                    await connection.rollback();

                } catch (rollbackError) {

                    console.error(
                        "Admin statistics rollback failed"
                    );

                    connection.destroy();

                    connection = null;

                }

            }

            console.error(
                "Admin dashboard statistics error"
            );

            return res.status(503).json({

                success: false,

                message:
                    "Admin statistics temporarily unavailable"

            });

        } finally {

            if (connection) {

                connection.release();

            }

        }

    };

}

// ========================================
// PRODUCTION CONTROLLER INSTANCE
// ========================================

const getAdminDashboardStatistics =
    createAdminStatisticsController(pool);

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {

    getCurrentAdmin,

    getAdminDashboardStatistics,

    createAdminStatisticsController

};