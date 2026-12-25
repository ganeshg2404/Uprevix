"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {

    ALLOWED_USER_QUERY_FIELDS,

    AdminUserValidationError,

    parseUserQuery,

    validateAdminUserListQuery,

    validateAdminUserDetailsQuery,

    validateAdminUserList,

    validateAdminUserDetails

} = require("../middleware/adminUserValidation");

const LIST = "/api/admin/users";

// ========================================
// ERROR ASSERTION HELPER
// ========================================

function assertInvalid(callback, field) {

    assert.throws(

        callback,

        error =>

            error instanceof AdminUserValidationError &&
            error.field === field

    );

}

// ========================================
// CONSTANTS
// ========================================

test("Query whitelist is frozen", () => {

    assert.ok(
        Object.isFrozen(ALLOWED_USER_QUERY_FIELDS)
    );

});

test("Exactly five query parameters allowed", () => {

    assert.deepEqual(

        ALLOWED_USER_QUERY_FIELDS,

        ["search", "status", "page", "limit", "sort"]

    );

});

// ========================================
// DEFAULT QUERY
// ========================================

test("Default user list filters", () => {

    assert.deepEqual(

        validateAdminUserListQuery(LIST),

        {

            search: "",
            status: "all",
            sort: "newest",
            page: 1,
            limit: 20,
            offset: 0

        }

    );

});

test("Empty query accepted", () => {

    assert.deepEqual(

        validateAdminUserListQuery(LIST + "?"),

        validateAdminUserListQuery(LIST)

    );

});

test("Normalized filters are frozen", () => {

    assert.ok(

        Object.isFrozen(
            validateAdminUserListQuery(LIST)
        )

    );

});

// ========================================
// CUSTOM VALID QUERY
// ========================================

test("Complete custom query normalized", () => {

    const result = validateAdminUserListQuery(

        LIST +
        "?search=Demo+Partner" +
        "&status=active" +
        "&sort=name_asc" +
        "&page=3" +
        "&limit=10"

    );

    assert.deepEqual(

        result,

        {

            search: "Demo Partner",
            status: "active",
            sort: "name_asc",
            page: 3,
            limit: 10,
            offset: 20

        }

    );

});

test("Search whitespace normalized", () => {

    const result = validateAdminUserListQuery(

        LIST + "?search=%20Demo%20"

    );

    assert.equal(result.search, "Demo");

});

test("Maximum pagination accepted", () => {

    const result = validateAdminUserListQuery(

        LIST + "?page=10000&limit=100"

    );

    assert.equal(result.offset, 999900);

});

test("Encoded Unicode search accepted", () => {

    const result = validateAdminUserListQuery(

        LIST + "?search=" +
        encodeURIComponent("Demo उपयोगकर्ता")

    );

    assert.equal(
        result.search,
        "Demo उपयोगकर्ता"
    );

});

test("Search punctuation remains literal data", () => {

    const result = validateAdminUserListQuery(

        LIST + "?search=100%25_test%21"

    );

    assert.equal(result.search, "100%_test!");

});

// ========================================
// ALLOWED STATUS VALUES
// ========================================

for (const status of [

    "all",
    "active",
    "suspended",
    "deleted"

]) {

    test("Valid status: " + status, () => {

        assert.equal(

            validateAdminUserListQuery(

                LIST + "?status=" + status

            ).status,

            status

        );

    });

}

// ========================================
// ALLOWED SORT OPTIONS
// ========================================

for (const sort of [

    "newest",
    "oldest",
    "name_asc",
    "name_desc"

]) {

    test("Valid sort: " + sort, () => {

        assert.equal(

            validateAdminUserListQuery(

                LIST + "?sort=" + sort

            ).sort,

            sort

        );

    });

}

// ========================================
// UNKNOWN PARAMETERS
// ========================================

for (const query of [

    "role=admin",
    "email=test",
    "password_hash=test",
    "includePrivate=true",
    "unknown=value",
    "Search=demo",
    "__proto__=test",
    "constructor=test",
    "search[]=demo",
    "search[name]=demo",
    "page[]=1",
    "status[value]=active"

]) {

    test("Unknown parameter rejected: " + query, () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?" + query

            ),

            "query"

        );

    });

}

// ========================================
// DUPLICATE PARAMETERS
// ========================================

for (const field of ALLOWED_USER_QUERY_FIELDS) {

    test("Duplicate parameter rejected: " + field, () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?" +
                field + "=1&" +
                field + "=2"

            ),

            field

        );

    });

}

test("Encoded duplicate parameter rejected", () => {

    assertInvalid(

        () => validateAdminUserListQuery(

            LIST + "?page=1&%70age=2"

        ),

        "page"

    );

});

// ========================================
// INVALID PAGE VALUES
// ========================================

for (const value of [

    "",
    "0",
    "-1",
    "1.5",
    "10001",
    "01",
    "1e2",
    "true",
    "null",
    "%201",
    "1%0A"

]) {

    test("Invalid page: " + value, () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?page=" + value

            ),

            "page"

        );

    });

}

// ========================================
// INVALID LIMIT VALUES
// ========================================

for (const value of [

    "",
    "0",
    "-1",
    "101",
    "1.5",
    "020",
    "true",
    "null",
    "1e2"

]) {

    test("Invalid limit: " + value, () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?limit=" + value

            ),

            "limit"

        );

    });

}

// ========================================
// INVALID STATUS AND SORT
// ========================================

for (const value of [

    "",
    "ACTIVE",
    "admin",
    "unknown"

]) {

    test("Invalid status: " + value, () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?status=" + value

            ),

            "status"

        );

    });

}

for (const value of [

    "",
    "email",
    "password_hash",
    "random"

]) {

    test("Invalid sort: " + value, () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?sort=" + value

            ),

            "sort"

        );

    });

}

// ========================================
// INVALID SEARCH
// ========================================

for (const value of [

    "a".repeat(101),
    "demo%00user",
    "demo%0Auser",
    "demo%09user",
    "demo%7Fuser"

]) {

    test("Invalid search rejected", () => {

        assertInvalid(

            () => validateAdminUserListQuery(

                LIST + "?search=" + value

            ),

            "search"

        );

    });

}

// ========================================
// INVALID RAW QUERY
// ========================================

for (const value of [

    "%",
    "%GG",
    "%FF",
    "%C0%AF",
    "a".repeat(4097)

]) {

    test("Malformed or oversized query rejected", () => {

        assertInvalid(

            () => parseUserQuery(

                LIST + "?search=" + value

            ),

            "query"

        );

    });

}

test("Missing original URL rejected", () => {

    assertInvalid(

        () => parseUserQuery(undefined),

        "query"

    );

});

test("Parsed query has no inherited properties", () => {

    const result = parseUserQuery(

        LIST + "?page=1"

    );

    assert.equal(
        Object.getPrototypeOf(result),
        null
    );

});

// ========================================
// VALID USER DETAILS
// ========================================

for (const id of [

    "1",
    "100",
    "4294967295"

]) {

    test("Valid details ID: " + id, () => {

        const result = validateAdminUserDetailsQuery(

            LIST + "/" + id,

            id

        );

        assert.deepEqual(

            result,

            { userId: Number(id) }

        );

        assert.ok(Object.isFrozen(result));

    });

}

// ========================================
// INVALID USER DETAILS
// ========================================

for (const [index, id] of [

    "",
    "0",
    "-1",
    "01",
    "1.5",
    "1e2",
    "4294967296",
    "abc",
    " 1",
    "1\n",
    undefined,
    null,
    1,
    []

].entries()) {

    test("Invalid details ID case " + index, () => {

        assertInvalid(

            () => validateAdminUserDetailsQuery(

                LIST + "/invalid",

                id

            ),

            "id"

        );

    });

}

for (const query of [

    "page=1",
    "search=demo",
    "status=active",
    "sort=newest",
    "includePrivate=true"

]) {

    test("Details query rejected: " + query, () => {

        assertInvalid(

            () => validateAdminUserDetailsQuery(

                LIST + "/1?" + query,

                "1"

            ),

            "query"

        );

    });

}

// ========================================
// MOCK MIDDLEWARE RUNNER
// ========================================

function runMiddleware(middleware, req) {

    const result = {

        status: 200,

        body: null,

        nextCalls: 0,

        nextError: undefined

    };

    const res = {

        status(code) {

            result.status = code;

            return this;

        },

        json(body) {

            result.body = body;

            return this;

        }

    };

    middleware(req, res, error => {

        result.nextCalls++;

        result.nextError = error;

    });

    return {

        ...result,

        req

    };

}

// ========================================
// MIDDLEWARE SUCCESS
// ========================================

test("List middleware forwards valid request", () => {

    const result = runMiddleware(

        validateAdminUserList,

        {

            originalUrl: LIST + "?page=2"

        }

    );

    assert.equal(result.nextCalls, 1);

    assert.equal(result.body, null);

    assert.equal(

        result.req.adminUserFilters.offset,

        20

    );

});

test("Details middleware forwards valid request", () => {

    const result = runMiddleware(

        validateAdminUserDetails,

        {

            originalUrl: LIST + "/1",

            params: { id: "1" }

        }

    );

    assert.equal(result.nextCalls, 1);

    assert.deepEqual(

        result.req.adminUserDetails,

        { userId: 1 }

    );

});

// ========================================
// MIDDLEWARE FAILURE
// ========================================

test("Invalid list returns safe HTTP 400", () => {

    const result = runMiddleware(

        validateAdminUserList,

        {

            originalUrl: LIST + "?page=0"

        }

    );

    assert.equal(result.status, 400);

    assert.equal(result.nextCalls, 0);

    assert.deepEqual(

        result.body,

        {

            success: false,

            message: "Invalid user management request",

            errors: [

                {

                    field: "page",

                    message: "Invalid parameter"

                }

            ]

        }

    );

});

test("Invalid details returns HTTP 400", () => {

    const result = runMiddleware(

        validateAdminUserDetails,

        {

            originalUrl: LIST + "/0",

            params: { id: "0" }

        }

    );

    assert.equal(result.status, 400);

    assert.equal(result.nextCalls, 0);

    assert.equal(
        result.body.errors[0].field,
        "id"
    );

});

test("Missing route params rejected safely", () => {

    const result = runMiddleware(

        validateAdminUserDetails,

        { originalUrl: LIST }

    );

    assert.equal(result.status, 400);

    assert.equal(result.nextCalls, 0);

});

test("Unknown private field not reflected", () => {

    const result = runMiddleware(

        validateAdminUserList,

        {

            originalUrl:
                LIST + "?PRIVATE_TEST_FIELD=PRIVATE_VALUE"

        }

    );

    assert.equal(result.status, 400);

    assert.doesNotMatch(

        JSON.stringify(result.body),

        /PRIVATE_TEST_FIELD|PRIVATE_VALUE/

    );

});

test("Invalid request does not create filters", () => {

    const result = runMiddleware(

        validateAdminUserList,

        {

            originalUrl: LIST + "?limit=0"

        }

    );

    assert.equal(

        result.req.adminUserFilters,

        undefined

    );

});

test("Original Express query remains unchanged", () => {

    const query = Object.freeze({

        page: "2"

    });

    const result = runMiddleware(

        validateAdminUserList,

        {

            originalUrl: LIST + "?page=2",

            query

        }

    );

    assert.equal(result.nextCalls, 1);

    assert.equal(result.req.query, query);

    assert.equal(result.req.query.page, "2");

});