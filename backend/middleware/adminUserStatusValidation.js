"use strict";

const {
    isValidStatusUserId,
    isValidStatusAction,
    isValidStatusReason
} = require("../utils/adminUserStatusHelpers");

// ========================================
// VALIDATION ERROR
// ========================================

class AdminUserStatusValidationError extends Error {

    constructor(field) {

        super("Invalid account status request");

        this.name =
            "AdminUserStatusValidationError";

        this.field = field;

        this.statusCode = 400;

    }

}

// ========================================
// PLAIN OBJECT VALIDATION
// ========================================

function isPlainObject(value) {

    if (

        value === null ||

        typeof value !== "object" ||

        Array.isArray(value)

    ) {

        return false;

    }

    const prototype = Object.getPrototypeOf(value);

    return (

        prototype === Object.prototype ||

        prototype === null

    );

}

// ========================================
// USER ID VALIDATION
// ========================================

function parseStatusUserId(value) {

    if (

        typeof value !== "string" ||

        value.length === 0 ||

        value.length > 10 ||

        !/^[1-9][0-9]*$/.test(value) ||

        /[^0-9]/.test(value)

    ) {

        throw new AdminUserStatusValidationError(
            "id"
        );

    }

    const userId = Number(value);

    if (!isValidStatusUserId(userId)) {

        throw new AdminUserStatusValidationError(
            "id"
        );

    }

    return userId;

}

// ========================================
// CONTENT TYPE VALIDATION
// ========================================

function validateStatusContentType(req) {

    const contentType =
        req?.headers?.["content-type"];

    if (typeof contentType !== "string") {

        throw new AdminUserStatusValidationError(
            "contentType"
        );

    }

    const mediaType = contentType

        .split(";")[0]

        .trim()

        .toLowerCase();

    if (mediaType !== "application/json") {

        throw new AdminUserStatusValidationError(
            "contentType"
        );

    }

    return true;

}

// ========================================
// QUERY VALIDATION
// ========================================

function validateStatusQuery(query) {

    if (

        !isPlainObject(query) ||

        Reflect.ownKeys(query).length !== 0

    ) {

        throw new AdminUserStatusValidationError(
            "query"
        );

    }

    return true;

}

// ========================================
// REQUEST BODY VALIDATION
// ========================================

function validateStatusBody(action, body) {

    if (!isValidStatusAction(action)) {

        throw new AdminUserStatusValidationError(
            "action"
        );

    }

    if (!isPlainObject(body)) {

        throw new AdminUserStatusValidationError(
            "body"
        );

    }

    const keys = Reflect.ownKeys(body);

    const allowedFields = [
        "reason",
        "confirm"
    ];

    if (

        keys.length !== 2 ||

        keys.some(
            key => !allowedFields.includes(key)
        ) ||

        !Object.hasOwn(body, "reason") ||

        !Object.hasOwn(body, "confirm")

    ) {

        throw new AdminUserStatusValidationError(
            "body"
        );

    }

    if (!isValidStatusReason(action, body.reason)) {

        throw new AdminUserStatusValidationError(
            "reason"
        );

    }

    if (body.confirm !== true) {

        throw new AdminUserStatusValidationError(
            "confirm"
        );

    }

    return {

        reason: body.reason,

        confirm: true

    };

}

// ========================================
// COMPLETE REQUEST VALIDATION
// ========================================

function validateStatusRequest(req, action) {

    if (!isValidStatusAction(action)) {

        throw new AdminUserStatusValidationError(
            "action"
        );

    }

    if (!req || typeof req !== "object") {

        throw new AdminUserStatusValidationError(
            "request"
        );

    }

    validateStatusContentType(req);

    validateStatusQuery(req.query);

    const userId = parseStatusUserId(
        req.params?.id
    );

    const body = validateStatusBody(
        action,
        req.body
    );

    return Object.freeze({

        userId,

        action,

        reason: body.reason,

        confirm: body.confirm

    });

}

// ========================================
// VALIDATION MIDDLEWARE FACTORY
// ========================================

function createStatusValidationMiddleware(action) {

    if (!isValidStatusAction(action)) {

        throw new TypeError(
            "Invalid status middleware action"
        );

    }

    return function statusValidation(
        req,
        res,
        next
    ) {

        try {

            req.validatedUserStatus =
                validateStatusRequest(
                    req,
                    action
                );

        } catch (error) {

            if (
                error instanceof
                AdminUserStatusValidationError
            ) {

                return res.status(400).json({

                    success: false,

                    message:
                        "Invalid account status request",

                    field: error.field

                });

            }

            return next(error);

        }

        return next();

    };

}

// ========================================
// ACTION-SPECIFIC MIDDLEWARE
// ========================================

const validateSuspendUser =
    createStatusValidationMiddleware(
        "suspend"
    );

const validateRestoreUser =
    createStatusValidationMiddleware(
        "restore"
    );

// ========================================
// EXPORTS
// ========================================

module.exports = {

    AdminUserStatusValidationError,

    isPlainObject,

    parseStatusUserId,

    validateStatusContentType,

    validateStatusQuery,

    validateStatusBody,

    validateStatusRequest,

    createStatusValidationMiddleware,

    validateSuspendUser,

    validateRestoreUser

};