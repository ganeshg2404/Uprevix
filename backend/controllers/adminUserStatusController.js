"use strict";

const { pool } = require("../config/db");

const {
    hasAdminAccess,
    isAllowedAdminOrigin
} = require("../utils/adminHelpers");

const {
    validateStatusRequest,
    AdminUserStatusValidationError
} = require("../middleware/adminUserStatusValidation");

const {
    suspendUser,
    restoreUser
} = require("../services/adminUserStatusService");

const {
    AdminStatusTransactionError,
    isRetryableStatusError
} = require("../utils/adminUserStatusTransaction");

const ERROR_MESSAGES = Object.freeze({
    400: "Invalid account status request",
    401: "Authentication required",
    403: "Admin access restricted",
    404: "Target account unavailable",
    409: "Account status conflict",
    500: "Account status operation unavailable",
    503: "Service temporarily unavailable"
});

function sendError(res, status) {

    return res.status(status).json({
        success: false,
        message: ERROR_MESSAGES[status]
    });
}

function mapStatusError(error) {

    if (
        error instanceof
        AdminUserStatusValidationError
    ) {
        return 400;
    }

    if (isRetryableStatusError(error)) {
        return 503;
    }

    if (
        error instanceof AdminStatusTransactionError &&
        Object.hasOwn(ERROR_MESSAGES, error.statusCode)
    ) {
        return Number(error.statusCode);
    }

    return 500;
}

// Allowlisted response fields only.

function sanitizeStatusResult(result, input) {

    const expectedStatus =
        input.action === "suspend"
            ? "suspended"
            : "active";

    const previousStatus =
        result?.changed === true
            ? (
                input.action === "suspend"
                    ? "active"
                    : "suspended"
            )
            : expectedStatus;

    if (
        !result ||
        result.userId !== input.userId ||
        result.action !== input.action ||
        result.status !== expectedStatus ||
        result.previousStatus !== previousStatus ||
        typeof result.changed !== "boolean"
    ) {
        throw new Error("Invalid status service result");
    }

    return {
        userId: result.userId,
        action: result.action,
        previousStatus: result.previousStatus,
        status: result.status,
        changed: result.changed
    };
}

// Controller factory supports isolated testing.

function createStatusController(
    action,
    service,
    database = pool
) {

    if (
        !["suspend", "restore"].includes(action) ||
        typeof service !== "function"
    ) {
        throw new TypeError("Invalid status controller");
    }

    return async function statusController(req, res) {

        res.setHeader(
            "Cache-Control",
            "no-store, private, max-age=0"
        );

        res.setHeader("Pragma", "no-cache");
        res.setHeader("Expires", "0");

        try {

            if (!req?.user) {
                return sendError(res, 401);
            }

            if (
                !hasAdminAccess(req) ||
                !isAllowedAdminOrigin(req)
            ) {
                return sendError(res, 403);
            }

            const input = req.validatedUserStatus;

            if (
                !input ||
                !Object.isFrozen(input) ||
                input.action !== action
            ) {
                return sendError(res, 400);
            }

            // Revalidate against the original request.

            const verified =
                validateStatusRequest(req, action);

            if (
                Reflect.ownKeys(input).length !== 4 ||
                !Object.keys(verified).every(
                    key =>
                        Object.hasOwn(input, key) &&
                        input[key] === verified[key]
                )
            ) {
                return sendError(res, 400);
            }

            if (req.user.id === verified.userId) {
                return sendError(res, 403);
            }

            const result = await service(
                database,
                req,
                verified
            );

            const data = sanitizeStatusResult(
                result,
                verified
            );

            const message =
                action === "suspend"
                    ? (
                        data.changed
                            ? "Account suspended successfully"
                            : "Account already suspended"
                    )
                    : (
                        data.changed
                            ? "Account restored successfully"
                            : "Account already active"
                    );

            return res.status(200).json({
                success: true,
                message,
                data
            });

        } catch (error) {

            return sendError(
                res,
                mapStatusError(error)
            );
        }
    };
}

const suspendUserController =
    createStatusController(
        "suspend",
        suspendUser
    );

const restoreUserController =
    createStatusController(
        "restore",
        restoreUser
    );

module.exports = {
    mapStatusError,
    sanitizeStatusResult,
    createStatusController,
    suspendUserController,
    restoreUserController
};