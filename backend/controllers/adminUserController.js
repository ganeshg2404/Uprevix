"use strict";

const { pool } = require("../config/db");

const {
    hasAdminAccess,
    isAllowedAdminOrigin,
    preventAdminCache
} = require("../utils/adminHelpers");

const {
    validateAdminUserListQuery
} = require("../middleware/adminUserValidation");

const {
    normalizeAdminDetailUserId,
    getFilteredAdminUsers,
    getAdminUserDetails
} = require("../services/adminUserService");

// ========================================
// SAFE HTTP ERROR RESPONSE
// ========================================

function sendUserManagementError(
    res,
    status,
    message
) {

    return res.status(status).json({

        success: false,

        message

    });

}

// ========================================
// ADMIN AUTHORIZATION
// ========================================

function authorizeUserManagement(req, res) {

    preventAdminCache(req, res, () => {});

    if (!req.user) {

        sendUserManagementError(

            res,
            401,
            "Authentication required"

        );

        return false;

    }

    if (
        !hasAdminAccess(req) ||
        !isAllowedAdminOrigin(req)
    ) {

        sendUserManagementError(

            res,
            403,
            "Admin access restricted"

        );

        return false;

    }

    return true;

}

// ========================================
// READ-ONLY TRANSACTION
// ========================================

async function runAdminUserRead(
    databasePool,
    callback
) {

    let connection = null;

    let destroyed = false;

    try {

        connection =
            await databasePool.getConnection();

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

        if (connection) {

            try {

                await connection.rollback();

            } catch {

                destroyed = true;

                connection.destroy();

            }

        }

        throw error;

    } finally {

        if (connection && !destroyed) {

            connection.release();

        }

    }

}

// ========================================
// RECHECK CURRENT ADMIN ACCOUNT
// ========================================

async function recheckCurrentAdmin(
    connection,
    req
) {

    const [rows] = await connection.execute(

        "SELECT id, name, email, role, status " +
        "FROM users WHERE id = ? LIMIT 1",

        [req.user.id]

    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1 ||
        rows[0].id !== req.user.id
    ) {

        return false;

    }

    const currentRequest = {

        user: rows[0],

        socket: req.socket,

        headers: req.headers

    };

    return (

        hasAdminAccess(currentRequest) &&

        isAllowedAdminOrigin(currentRequest)

    );

}

// ========================================
// CONTROLLER FACTORY
// ========================================

function createAdminUserController(
    dependencies = {}
) {

    const databasePool =
        dependencies.pool || pool;

    const listService =
        dependencies.getFilteredAdminUsers ||
        getFilteredAdminUsers;

    const detailsService =
        dependencies.getAdminUserDetails ||
        getAdminUserDetails;

    // ====================================
    // GET ADMIN USERS
    // ====================================

    async function getUsers(req, res) {

        if (!authorizeUserManagement(req, res)) {

            return;

        }

        let filters;

        try {

            filters = validateAdminUserListQuery(

                req.originalUrl || req.url

            );

        } catch {

            return sendUserManagementError(

                res,

                400,

                "Invalid user listing request"

            );

        }

        try {

            const result = await runAdminUserRead(

                databasePool,

                async connection => {

                    const authorized =
                        await recheckCurrentAdmin(

                            connection,

                            req

                        );

                    if (!authorized) {

                        return {

                            authorized: false

                        };

                    }

                    const data = await listService(

                        connection,

                        filters

                    );

                    return {

                        authorized: true,

                        result: data

                    };

                }

            );

            if (!result.authorized) {

                return sendUserManagementError(

                    res,

                    403,

                    "Admin access restricted"

                );

            }

            return res.status(200).json({

                success: true,

                message:
                    "Users fetched successfully",

                count: result.result.count,

                total: result.result.total,

                filters: result.result.filters,

                pagination: result.result.pagination,

                data: result.result.data

            });

        } catch {

            return sendUserManagementError(

                res,

                500,

                "Unable to fetch users"

            );

        }

    }

    // ====================================
    // GET INDIVIDUAL USER DETAILS
    // ====================================

    async function getUserDetails(req, res) {

        if (!authorizeUserManagement(req, res)) {

            return;

        }

        let userId;

        try {

            userId = normalizeAdminDetailUserId(

                req.params?.id

            );

            const requestUrl = new URL(

                req.originalUrl || req.url,

                "http://localhost"

            );

            if (requestUrl.search !== "") {

                throw new Error(
                    "Unexpected query parameters"
                );

            }

        } catch {

            return sendUserManagementError(

                res,

                400,

                "Invalid user details request"

            );

        }

        try {

            const result = await runAdminUserRead(

                databasePool,

                async connection => {

                    const authorized =
                        await recheckCurrentAdmin(

                            connection,

                            req

                        );

                    if (!authorized) {

                        return {

                            authorized: false

                        };

                    }

                    const data =
                        await detailsService(

                            connection,

                            userId

                        );

                    return {

                        authorized: true,

                        result: data

                    };

                }

            );

            if (!result.authorized) {

                return sendUserManagementError(

                    res,

                    403,

                    "Admin access restricted"

                );

            }

            if (result.result === null) {

                return sendUserManagementError(

                    res,

                    404,

                    "User not found"

                );

            }

            return res.status(200).json({

                success: true,

                message:
                    "User details fetched successfully",

                data: result.result

            });

        } catch {

            return sendUserManagementError(

                res,

                500,

                "Unable to fetch user details"

            );

        }

    }

    return {

        getUsers,

        getUserDetails

    };

}

// ========================================
// DEFAULT CONTROLLER
// ========================================

const controller = createAdminUserController();

// ========================================
// EXPORTS
// ========================================

module.exports = {

    sendUserManagementError,

    authorizeUserManagement,

    runAdminUserRead,

    recheckCurrentAdmin,

    createAdminUserController,

    getUsers: controller.getUsers,

    getUserDetails: controller.getUserDetails

};