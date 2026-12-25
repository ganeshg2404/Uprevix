"use strict";

const {
    isLocalAdminEnvironment,
    hasAdminAccess,
    isAllowedAdminOrigin
} = require("./adminHelpers");

const {
    isValidStatusUserId,
    isEligibleStatusTarget,
    canManageUserStatus
} = require("./adminUserStatusHelpers");

// ========================================
// SAFE TRANSACTION ERROR
// ========================================

class AdminStatusTransactionError extends Error {

    constructor(code, statusCode) {

        super("Account status operation unavailable");

        this.name = "AdminStatusTransactionError";
        this.code = code;
        this.statusCode = statusCode;

    }

}

// ========================================
// LOCAL ENVIRONMENT PROTECTION
// ========================================

function assertLocalStatusEnvironment() {

    if (!isLocalAdminEnvironment()) {

        throw new AdminStatusTransactionError(
            "STATUS_ENVIRONMENT_RESTRICTED",
            403
        );

    }

}

// ========================================
// REQUEST AUTHORIZATION
// ========================================

function assertStatusRequestAccess(req, targetId) {

    assertLocalStatusEnvironment();

    if (!req?.user) {

        throw new AdminStatusTransactionError(
            "STATUS_AUTH_REQUIRED",
            401
        );

    }

    if (
        !hasAdminAccess(req) ||
        !isAllowedAdminOrigin(req)
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_ACCESS_DENIED",
            403
        );

    }

    if (!isValidStatusUserId(targetId)) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_TARGET",
            400
        );

    }

    if (req.user.id === targetId) {

        throw new AdminStatusTransactionError(
            "STATUS_SELF_MODIFICATION",
            403
        );

    }

}

// ========================================
// BEGIN TRANSACTION
// ========================================

async function beginStatusTransaction(connection) {

    assertLocalStatusEnvironment();

    if (
        !connection ||
        typeof connection.query !== "function" ||
        typeof connection.beginTransaction !== "function"
    ) {

        throw new TypeError(
            "Invalid database connection"
        );

    }

    await connection.query(
        "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
    );

    await connection.beginTransaction();

}

// ========================================
// LOCK ACCOUNT ROWS
// ========================================

async function lockStatusAccounts(
    connection,
    adminId,
    targetId
) {

    assertLocalStatusEnvironment();

    if (
        !isValidStatusUserId(adminId) ||
        !isValidStatusUserId(targetId)
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_ACCOUNT_ID",
            400
        );

    }

    if (adminId === targetId) {

        throw new AdminStatusTransactionError(
            "STATUS_SELF_MODIFICATION",
            403
        );

    }

    const ids = [
        adminId,
        targetId
    ].sort((a, b) => a - b);

    const accounts = new Map();

    for (const id of ids) {

        const [rows] = await connection.execute(

            "SELECT id, role, email, status " +
            "FROM users " +
            "WHERE id = ? " +
            "LIMIT 1 FOR UPDATE",

            [id]

        );

        if (!Array.isArray(rows) || rows.length > 1) {

            throw new Error(
                "Invalid locked account result"
            );

        }

        if (rows.length === 1) {

            if (rows[0].id !== id) {

                throw new Error(
                    "Locked account ID mismatch"
                );

            }

            accounts.set(id, rows[0]);

        }

    }

    return {

        admin: accounts.get(adminId) || null,

        target: accounts.get(targetId) || null

    };

}

// ========================================
// RECHECK LOCKED ACCOUNT AUTHORIZATION
// ========================================

function assertLockedStatusAccess(req, accounts) {

    assertLocalStatusEnvironment();

    if (
        !req?.user ||
        !accounts?.admin
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_ADMIN_UNAVAILABLE",
            401
        );

    }

    const admin = accounts.admin;
    const target = accounts.target;

    if (
        admin.id !== req.user.id ||
        admin.email !== req.user.email
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_ADMIN_MISMATCH",
            403
        );

    }

    const lockedRequest = {

        user: admin,

        socket: req.socket,

        headers: req.headers

    };

    if (
        !hasAdminAccess(lockedRequest) ||
        !isAllowedAdminOrigin(lockedRequest)
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_ADMIN_RECHECK_FAILED",
            403
        );

    }

    if (
        !target ||
        !isEligibleStatusTarget(target)
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_TARGET_UNAVAILABLE",
            404
        );

    }

    if (!canManageUserStatus(lockedRequest, target)) {

        throw new AdminStatusTransactionError(
            "STATUS_ACCESS_DENIED",
            403
        );

    }

    return true;

}

// ========================================
// CONCURRENCY ERROR CLASSIFICATION
// ========================================

function isRetryableStatusError(error) {

    return (

        error?.code === "ER_LOCK_DEADLOCK" ||

        error?.code === "ER_LOCK_WAIT_TIMEOUT"

    );

}

// ========================================
// COMPLETE TRANSACTION LIFECYCLE
// ========================================

async function runStatusTransaction(
    pool,
    req,
    targetId,
    operation
) {

    assertStatusRequestAccess(req, targetId);

    if (typeof operation !== "function") {

        throw new TypeError(
            "Invalid status transaction operation"
        );

    }

    if (
        !pool ||
        typeof pool.getConnection !== "function"
    ) {

        throw new TypeError(
            "Invalid database pool"
        );

    }

    const connection = await pool.getConnection();

    let transactionStarted = false;
    let discardConnection = false;

    try {

        try {

            await beginStatusTransaction(connection);

            transactionStarted = true;

        } catch (error) {

            // Transaction state may be uncertain.

            discardConnection = true;

            throw error;

        }

        const accounts = await lockStatusAccounts(

            connection,

            req.user.id,

            targetId

        );

        assertLockedStatusAccess(req, accounts);

        const result = await operation(

            connection,

            accounts

        );

        try {

            await connection.commit();

            transactionStarted = false;

        } catch (error) {

            // Commit outcome may be uncertain.

            discardConnection = true;

            throw error;

        }

        return result;

    } catch (error) {

        if (transactionStarted) {

            try {

                await connection.rollback();

                transactionStarted = false;

            } catch {

                discardConnection = true;

            }

        }

        throw error;

    } finally {

        if (discardConnection) {

            connection.destroy();

        } else {

            connection.release();

        }

    }

}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    AdminStatusTransactionError,

    assertLocalStatusEnvironment,

    assertStatusRequestAccess,

    beginStatusTransaction,

    lockStatusAccounts,

    assertLockedStatusAccess,

    isRetryableStatusError,

    runStatusTransaction

};