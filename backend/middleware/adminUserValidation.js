"use strict";

const {

    normalizeAdminUserId,
    normalizeUserStatus,
    normalizeUserSort,
    normalizeUserSearch,
    normalizeUserPagination

} = require("../utils/adminUserHelpers");

// ========================================
// ALLOWED QUERY PARAMETERS
// ========================================

const ALLOWED_USER_QUERY_FIELDS = Object.freeze([

    "search",
    "status",
    "page",
    "limit",
    "sort"

]);

const MAX_QUERY_LENGTH = 4096;

// ========================================
// VALIDATION ERROR
// ========================================

class AdminUserValidationError extends Error {

    constructor(field) {

        super("Invalid user management request");

        this.name = "AdminUserValidationError";

        this.field = field;

    }

}

// ========================================
// RAW QUERY PARAMETER PARSING
// ========================================

function parseUserQuery(originalUrl) {

    if (typeof originalUrl !== "string") {

        throw new AdminUserValidationError(
            "query"
        );

    }

    const index = originalUrl.indexOf("?");

    if (index === -1) {

        return Object.create(null);

    }

    const rawQuery = originalUrl.slice(index + 1);

    if (rawQuery.length > MAX_QUERY_LENGTH) {

        throw new AdminUserValidationError(
            "query"
        );

    }

    const result = Object.create(null);

    if (rawQuery.length === 0) {

        return result;

    }

    // Reject malformed percent encoding
    // and invalid encoded UTF-8.

    try {

        decodeURIComponent(rawQuery);

    } catch {

        throw new AdminUserValidationError(
            "query"
        );

    }

    const parameters =
        new URLSearchParams(rawQuery);

    for (const [key, value] of parameters) {

        if (
            !ALLOWED_USER_QUERY_FIELDS.includes(key)
        ) {

            throw new AdminUserValidationError(
                "query"
            );

        }

        if (Object.hasOwn(result, key)) {

            throw new AdminUserValidationError(
                key
            );

        }

        result[key] = value;

    }

    return result;

}

// ========================================
// NORMALIZE INDIVIDUAL FIELD
// ========================================

function normalizeField(field, callback) {

    try {

        return callback();

    } catch (error) {

        if (
            error instanceof TypeError ||
            error instanceof RangeError
        ) {

            throw new AdminUserValidationError(
                field
            );

        }

        throw error;

    }

}

// ========================================
// VALIDATE USER LIST QUERY
// ========================================

function validateAdminUserListQuery(originalUrl) {

    const query = parseUserQuery(originalUrl);

    const search = normalizeField(

        "search",

        () => normalizeUserSearch(query.search)

    );

    const status = normalizeField(

        "status",

        () => normalizeUserStatus(query.status)

    );

    const sort = normalizeField(

        "sort",

        () => normalizeUserSort(query.sort)

    );

    const page = normalizeField(

        "page",

        () => normalizeUserPagination(
            query.page,
            undefined
        ).page

    );

    const limit = normalizeField(

        "limit",

        () => normalizeUserPagination(
            undefined,
            query.limit
        ).limit

    );

    const pagination =
        normalizeUserPagination(page, limit);

    return Object.freeze({

        search,

        status,

        sort,

        page: pagination.page,

        limit: pagination.limit,

        offset: pagination.offset

    });

}

// ========================================
// VALIDATE USER DETAILS REQUEST
// ========================================

function validateAdminUserDetailsQuery(
    originalUrl,
    id
) {

    const query = parseUserQuery(originalUrl);

    if (Object.keys(query).length !== 0) {

        throw new AdminUserValidationError(
            "query"
        );

    }

    if (typeof id !== "string") {

        throw new AdminUserValidationError(
            "id"
        );

    }

    const userId = normalizeField(

        "id",

        () => normalizeAdminUserId(id)

    );

    return Object.freeze({

        userId

    });

}

// ========================================
// SAFE HTTP ERROR RESPONSE
// ========================================

function sendValidationError(res, error) {

    return res.status(400).json({

        success: false,

        message: "Invalid user management request",

        errors: [

            {

                field: error.field,

                message: "Invalid parameter"

            }

        ]

    });

}

// ========================================
// USER LIST MIDDLEWARE
// ========================================

function validateAdminUserList(req, res, next) {

    try {

        req.adminUserFilters =
            validateAdminUserListQuery(
                req.originalUrl
            );

    } catch (error) {

        if (
            error instanceof AdminUserValidationError
        ) {

            return sendValidationError(
                res,
                error
            );

        }

        return next(error);

    }

    return next();

}

// ========================================
// USER DETAILS MIDDLEWARE
// ========================================

function validateAdminUserDetails(req, res, next) {

    try {

        req.adminUserDetails =
            validateAdminUserDetailsQuery(

                req.originalUrl,

                req.params?.id

            );

    } catch (error) {

        if (
            error instanceof AdminUserValidationError
        ) {

            return sendValidationError(
                res,
                error
            );

        }

        return next(error);

    }

    return next();

}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    ALLOWED_USER_QUERY_FIELDS,

    MAX_QUERY_LENGTH,

    AdminUserValidationError,

    parseUserQuery,

    validateAdminUserListQuery,

    validateAdminUserDetailsQuery,

    validateAdminUserList,

    validateAdminUserDetails

};