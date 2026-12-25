"use strict";

// ========================================
// USER MANAGEMENT CONSTANTS
// ========================================

const USER_STATUSES = Object.freeze([

    "active",
    "suspended",
    "deleted"

]);

const USER_SORT_OPTIONS = Object.freeze([

    "newest",
    "oldest",
    "name_asc",
    "name_desc"

]);

const DEMO_USER_EMAILS = Object.freeze([

    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"

]);

const SAFE_USER_FIELDS = Object.freeze([

    "id",
    "name",
    "role",
    "status",
    "createdAt",
    "updatedAt"

]);

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;

const MAX_PAGE = 10000;
const MAX_LIMIT = 100;
const MAX_SEARCH_LENGTH = 100;
const MAX_USER_ID = 4294967295;

// ========================================
// STRICT INTEGER NORMALIZATION
// ========================================

function normalizeInteger(value, min, max) {

    let number;

    if (typeof value === "number") {

        number = value;

    } else if (typeof value === "string") {

        if (
            value.length === 0 ||
            /[^0-9]/.test(value) ||
            (value.length > 1 && value[0] === "0")
        ) {

            throw new TypeError(
                "Invalid integer value"
            );

        }

        number = Number(value);

    } else {

        throw new TypeError(
            "Invalid integer type"
        );

    }

    if (
        !Number.isSafeInteger(number) ||
        number < min ||
        number > max
    ) {

        throw new RangeError(
            "Integer outside allowed range"
        );

    }

    return number;

}

// ========================================
// USER ID VALIDATION
// ========================================

function normalizeAdminUserId(value) {

    return normalizeInteger(

        value,
        1,
        MAX_USER_ID

    );

}

function isValidAdminUserId(value) {

    try {

        normalizeAdminUserId(value);

        return true;

    } catch {

        return false;

    }

}

// ========================================
// ACCOUNT STATUS
// ========================================

function normalizeUserStatus(value) {

    if (value === undefined) {

        return "all";

    }

    if (
        typeof value !== "string" ||
        (
            value !== "all" &&
            !USER_STATUSES.includes(value)
        )
    ) {

        throw new TypeError(
            "Invalid user status filter"
        );

    }

    return value;

}

// ========================================
// SORTING OPTIONS
// ========================================

function normalizeUserSort(value) {

    if (value === undefined) {

        return "newest";

    }

    if (
        typeof value !== "string" ||
        !USER_SORT_OPTIONS.includes(value)
    ) {

        throw new TypeError(
            "Invalid user sorting option"
        );

    }

    return value;

}

// ========================================
// SEARCH NORMALIZATION
// ========================================

function normalizeUserSearch(value) {

    if (value === undefined) {

        return "";

    }

    if (typeof value !== "string") {

        throw new TypeError(
            "Search must be a string"
        );

    }

    if (/[\u0000-\u001F\u007F-\u009F]/.test(value)) {

        throw new TypeError(
            "Invalid search characters"
        );

    }

    const search = value.trim();

    if (search.length > MAX_SEARCH_LENGTH) {

        throw new RangeError(
            "Search is too long"
        );

    }

    return search;

}

// ========================================
// SQL LIKE PATTERN ESCAPING
// ========================================

function escapeUserSearch(value) {

    const search = normalizeUserSearch(value);

    return search.replace(

        /[!%_]/g,

        character => "!" + character

    );

}

// ========================================
// PAGINATION
// ========================================

function normalizeUserPagination(
    page,
    limit
) {

    const normalizedPage =
        page === undefined
            ? DEFAULT_PAGE
            : normalizeInteger(
                page,
                1,
                MAX_PAGE
            );

    const normalizedLimit =
        limit === undefined
            ? DEFAULT_LIMIT
            : normalizeInteger(
                limit,
                1,
                MAX_LIMIT
            );

    return {

        page: normalizedPage,

        limit: normalizedLimit,

        offset:
            (normalizedPage - 1) *
            normalizedLimit

    };

}

// ========================================
// PAGINATION METADATA
// ========================================

function createUserPagination(
    total,
    page,
    limit
) {

    const normalizedTotal = normalizeInteger(

        total,
        0,
        Number.MAX_SAFE_INTEGER

    );

    const pagination =
        normalizeUserPagination(page, limit);

    const totalPages = Math.ceil(

        normalizedTotal / pagination.limit

    );

    return {

        page: pagination.page,

        limit: pagination.limit,

        total: normalizedTotal,

        totalPages,

        hasNextPage:
            pagination.page < totalPages,

        hasPreviousPage:
            totalPages > 0 &&
            pagination.page > 1

    };

}

// ========================================
// DEMO ACCOUNT RESTRICTIONS
// ========================================

function isManageableDemoUser(user) {

    return Boolean(

        user &&

        typeof user === "object" &&

        !Array.isArray(user) &&

        typeof user.id === "number" &&

        isValidAdminUserId(user.id) &&

        user.role === "user" &&

        USER_STATUSES.includes(user.status) &&

        DEMO_USER_EMAILS.includes(user.email)

    );

}

// ========================================
// DATE NORMALIZATION
// ========================================

function normalizeUserDate(value) {

    if (
        !(value instanceof Date) &&
        typeof value !== "string"
    ) {

        throw new TypeError(
            "Invalid account date"
        );

    }

    const date = new Date(value);

    if (!Number.isFinite(date.getTime())) {

        throw new TypeError(
            "Invalid account date"
        );

    }

    return date.toISOString();

}

// ========================================
// SAFE USER RESPONSE MAPPING
// ========================================

function mapSafeAdminUser(user) {

    if (!isManageableDemoUser(user)) {

        throw new TypeError(
            "Account is not manageable"
        );

    }

    if (
        typeof user.name !== "string" ||
        user.name.trim().length === 0 ||
        user.name.length > 100
    ) {

        throw new TypeError(
            "Invalid account name"
        );

    }

    return {

        id: normalizeAdminUserId(user.id),

        name:
            user.status === "deleted"
                ? "Deleted user"
                : user.name,

        role: "user",

        status: user.status,

        createdAt:
            normalizeUserDate(user.created_at),

        updatedAt:
            normalizeUserDate(user.updated_at)

    };

}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    USER_STATUSES,

    USER_SORT_OPTIONS,

    DEMO_USER_EMAILS,

    SAFE_USER_FIELDS,

    DEFAULT_PAGE,

    DEFAULT_LIMIT,

    MAX_PAGE,

    MAX_LIMIT,

    MAX_SEARCH_LENGTH,

    MAX_USER_ID,

    normalizeAdminUserId,

    isValidAdminUserId,

    normalizeUserStatus,

    normalizeUserSort,

    normalizeUserSearch,

    escapeUserSearch,

    normalizeUserPagination,

    createUserPagination,

    isManageableDemoUser,

    mapSafeAdminUser

};