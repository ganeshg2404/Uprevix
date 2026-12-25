"use strict";

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS,
    SAFE_USER_FIELDS,
    DEFAULT_LIMIT,
    isManageableDemoUser,
    mapSafeAdminUser,
    normalizeUserSearch,
    normalizeUserStatus,
    normalizeUserSort,
    normalizeUserPagination,
    escapeUserSearch,
    createUserPagination
} = require("../utils/adminUserHelpers");

const {
    normalizeAdminCount
} = require("../utils/adminStatisticsHelpers");

// ========================================
// ALLOWED DATABASE COLUMNS
// ========================================

const USER_SELECT_COLUMNS = Object.freeze([
    "id",
    "name",
    "email",
    "role",
    "status",
    "created_at",
    "updated_at"
]);

// Deleted users must not be searchable
// or sortable by their original names.

const DISPLAY_NAME_SQL =
    "CASE WHEN status = 'deleted' " +
    "THEN 'Deleted user' ELSE name END";

// ========================================
// ALLOWED SORTING EXPRESSIONS
// ========================================

const USER_SORT_SQL = Object.freeze({

    newest:
        "created_at DESC, id DESC",

    oldest:
        "created_at ASC, id ASC",

    name_asc:
        DISPLAY_NAME_SQL + " ASC, id ASC",

    name_desc:
        DISPLAY_NAME_SQL + " DESC, id DESC"

});

// ========================================
// SERVICE CONNECTION VALIDATION
// ========================================

function assertUserServiceConnection(connection) {

    if (!isLocalAdminEnvironment()) {

        throw new Error(
            "Admin user service unavailable"
        );

    }

    if (
        !connection ||
        typeof connection.execute !== "function"
    ) {

        throw new TypeError(
            "Invalid database connection"
        );

    }

}

// ========================================
// DEMO ACCOUNT SCOPE
// ========================================

function buildDemoUserScope() {

    const placeholders = DEMO_USER_EMAILS
        .map(() => "?")
        .join(", ");

    return {

        sql:
            "role = ? AND " +
            "BINARY email IN (" +
            placeholders +
            ")",

        params: [
            "user",
            ...DEMO_USER_EMAILS
        ]

    };

}

// ========================================
// SAFE ROW MAPPING
// ========================================

function mapAdminUserRows(rows) {

    if (!Array.isArray(rows)) {

        throw new TypeError(
            "Invalid user query result"
        );

    }

    const seenIds = new Set();

    return rows.map(user => {

        if (!isManageableDemoUser(user)) {

            throw new Error(
                "Unexpected account in user listing"
            );

        }

        const safeUser = mapSafeAdminUser(user);

        if (seenIds.has(safeUser.id)) {

            throw new Error(
                "Duplicate account in user listing"
            );

        }

        seenIds.add(safeUser.id);

        const fields = Object.keys(safeUser);

        if (
            fields.length !== SAFE_USER_FIELDS.length ||
            !SAFE_USER_FIELDS.every(
                field => Object.hasOwn(safeUser, field)
            )
        ) {

            throw new Error(
                "Invalid safe user response"
            );

        }

        return safeUser;

    });

}

// ========================================
// ORIGINAL DEFAULT LIST QUERY
// ========================================

function buildDefaultUserListQuery() {

    const scope = buildDemoUserScope();

    return {

        sql:
            "SELECT " +
            USER_SELECT_COLUMNS.join(", ") +
            " FROM users " +
            "WHERE " + scope.sql +
            " ORDER BY created_at DESC, id DESC" +
            " LIMIT ?",

        params: [
            ...scope.params,
            DEFAULT_LIMIT
        ]

    };

}

// ========================================
// ORIGINAL DEFAULT LIST SERVICE
// ========================================

async function getAdminUsers(connection) {

    assertUserServiceConnection(connection);

    const query = buildDefaultUserListQuery();

    const [rows] = await connection.execute(
        query.sql,
        query.params
    );

    if (
        !Array.isArray(rows) ||
        rows.length > DEFAULT_LIMIT
    ) {

        throw new Error(
            "Invalid user listing result"
        );

    }

    const data = mapAdminUserRows(rows);

    return {

        count: data.length,

        data

    };

}

// ========================================
// NORMALIZE ADVANCED SERVICE FILTERS
// ========================================

function normalizeAdminUserFilters(filters = {}) {

    if (
        filters === null ||
        typeof filters !== "object" ||
        Array.isArray(filters)
    ) {

        throw new TypeError(
            "Invalid user filters"
        );

    }

    const allowedFields = [

        "search",
        "status",
        "sort",
        "page",
        "limit",
        "offset"

    ];

    for (const field of Object.keys(filters)) {

        if (!allowedFields.includes(field)) {

            throw new TypeError(
                "Unknown user filter"
            );

        }

    }

    const search =
        normalizeUserSearch(filters.search);

    const status =
        normalizeUserStatus(filters.status);

    const sort =
        normalizeUserSort(filters.sort);

    const pagination =
        normalizeUserPagination(
            filters.page,
            filters.limit
        );

    if (
        Object.hasOwn(filters, "offset") &&
        filters.offset !== pagination.offset
    ) {

        throw new TypeError(
            "Invalid pagination offset"
        );

    }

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
// BUILD FILTERED WHERE CLAUSE
// ========================================

function buildFilteredUserScope(filters = {}) {

    const normalized =
        normalizeAdminUserFilters(filters);

    const scope = buildDemoUserScope();

    const conditions = [scope.sql];

    const params = [...scope.params];

    if (normalized.status !== "all") {

        conditions.push("status = ?");

        params.push(normalized.status);

    }

    if (normalized.search !== "") {

        conditions.push(

            "(" + DISPLAY_NAME_SQL + ")" +
            " LIKE ? ESCAPE '!'"

        );

        params.push(

            "%" +
            escapeUserSearch(normalized.search) +
            "%"

        );

    }

    return {

        sql: conditions.join(" AND "),

        params,

        filters: normalized

    };

}

// ========================================
// BUILD COUNT AND LIST QUERIES
// ========================================

function buildFilteredUserQueries(filters = {}) {

    const scope =
        buildFilteredUserScope(filters);

    const normalized = scope.filters;

    const orderBy =
        USER_SORT_SQL[normalized.sort];

    const countQuery = {

        sql:
            "SELECT COUNT(*) AS total " +
            "FROM users WHERE " +
            scope.sql,

        params: [...scope.params]

    };

    const listQuery = {

        sql:
            "SELECT " +
            USER_SELECT_COLUMNS.join(", ") +
            " FROM users WHERE " +
            scope.sql +
            " ORDER BY " + orderBy +
            " LIMIT ? OFFSET ?",

        params: [

            ...scope.params,

            normalized.limit,

            normalized.offset

        ]

    };

    return {

        filters: normalized,

        countQuery,

        listQuery

    };

}

// ========================================
// NORMALIZE COUNT QUERY RESULT
// ========================================

function normalizeUserCountResult(rows) {

    if (
        !Array.isArray(rows) ||
        rows.length !== 1 ||
        !rows[0] ||
        !Object.hasOwn(rows[0], "total")
    ) {

        throw new Error(
            "Invalid user count result"
        );

    }

    const total =
        normalizeAdminCount(rows[0].total);

    if (total > DEMO_USER_EMAILS.length) {

        throw new Error(
            "Unexpected demo user count"
        );

    }

    return total;

}

// ========================================
// ADVANCED FILTERED USER LIST
// ========================================

async function getFilteredAdminUsers(
    connection,
    filters = {}
) {

    assertUserServiceConnection(connection);

    const queries =
        buildFilteredUserQueries(filters);

    const normalized = queries.filters;

    // Both queries must run within the same
    // caller-managed read-only snapshot.

    const [countRows] = await connection.execute(

        queries.countQuery.sql,

        queries.countQuery.params

    );

    const total =
        normalizeUserCountResult(countRows);

    const [rows] = await connection.execute(

        queries.listQuery.sql,

        queries.listQuery.params

    );

    const expectedCount = Math.min(

        normalized.limit,

        Math.max(
            0,
            total - normalized.offset
        )

    );

    if (
        !Array.isArray(rows) ||
        rows.length !== expectedCount
    ) {

        throw new Error(
            "Inconsistent user pagination result"
        );

    }

    const data = mapAdminUserRows(rows);

    if (
        normalized.status !== "all" &&
        data.some(
            user => user.status !== normalized.status
        )
    ) {

        throw new Error(
            "Unexpected user status"
        );

    }

    const pagination = createUserPagination(

        total,

        normalized.page,

        normalized.limit

    );

    return {

        count: data.length,

        total,

        filters: {

            search: normalized.search,

            status: normalized.status,

            sort: normalized.sort

        },

        pagination,

        data

    };

}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    USER_SELECT_COLUMNS,

    USER_SORT_SQL,

    assertUserServiceConnection,

    buildDemoUserScope,

    mapAdminUserRows,

    buildDefaultUserListQuery,

    getAdminUsers,

    normalizeAdminUserFilters,

    buildFilteredUserScope,

    buildFilteredUserQueries,

    normalizeUserCountResult,

    getFilteredAdminUsers

};

// ========================================
// STEP 76.4.6
// RESTRICTED ADMIN USER DETAILS SERVICE
// ========================================

const MAX_DETAIL_USER_ID = 4294967295;

// ========================================
// STRICT USER ID NORMALIZATION
// ========================================

function normalizeAdminDetailUserId(value) {

    let id = value;

    if (typeof value === "string") {

        if (
            !/^[1-9][0-9]{0,9}$/.test(value) ||
            value.trim() !== value
        ) {

            throw new TypeError(
                "Invalid admin user ID"
            );

        }

        id = Number(value);

    }

    if (
        typeof id !== "number" ||
        !Number.isSafeInteger(id) ||
        id <= 0 ||
        id > MAX_DETAIL_USER_ID
    ) {

        throw new TypeError(
            "Invalid admin user ID"
        );

    }

    return id;

}

// ========================================
// BUILD RESTRICTED USER DETAILS QUERY
// ========================================

function buildAdminUserDetailsQuery(userId) {

    const id = normalizeAdminDetailUserId(
        userId
    );

    const scope = buildDemoUserScope();

    return {

        sql:
            "SELECT " +
            USER_SELECT_COLUMNS.join(", ") +
            " FROM users WHERE id = ? AND " +
            scope.sql +
            " LIMIT 1",

        params: [

            id,

            ...scope.params

        ]

    };

}

// ========================================
// MAP INDIVIDUAL USER DETAILS
// ========================================

function mapAdminUserDetails(rows, userId) {

    const id = normalizeAdminDetailUserId(
        userId
    );

    if (
        !Array.isArray(rows) ||
        rows.length > 1
    ) {

        throw new Error(
            "Invalid user details result"
        );

    }

    if (rows.length === 0) {

        return null;

    }

    const [user] = mapAdminUserRows(rows);

    if (user.id !== id) {

        throw new Error(
            "Unexpected user details ID"
        );

    }

    return user;

}

// ========================================
// FETCH RESTRICTED USER DETAILS
// ========================================

async function getAdminUserDetails(
    connection,
    userId
) {

    assertUserServiceConnection(connection);

    const id = normalizeAdminDetailUserId(
        userId
    );

    const query = buildAdminUserDetailsQuery(
        id
    );

    const [rows] = await connection.execute(

        query.sql,

        query.params

    );

    return mapAdminUserDetails(rows, id);

}

// ========================================
// EXTEND EXISTING SERVICE EXPORTS
// ========================================

Object.assign(module.exports, {

    MAX_DETAIL_USER_ID,

    normalizeAdminDetailUserId,

    buildAdminUserDetailsQuery,

    mapAdminUserDetails,

    getAdminUserDetails

});