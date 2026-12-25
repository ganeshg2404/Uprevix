"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");

process.env.NODE_ENV = "development";
process.env.DB_HOST = "localhost";
process.env.DB_NAME = "uprevix";

const {
    isValidAdminId,
    isDemoAdminAccount,
    hasAdminAccess,
    isAllowedAdminOrigin,
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    assertStatusRequestAccess
} = require("../utils/adminUserStatusTransaction");

const ADMIN_ID = 101;
const TARGET_ID = 102;

function admin(overrides = {}) {

    return {
        id: ADMIN_ID,
        name: "Fictional Test Admin",
        email: "admin-demo@example.com",
        role: "admin",
        status: "active",
        ...overrides
    };
}

function request(user = admin(), options = {}) {

    return {
        user,

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {},

        ...options
    };
}

function withEnvironment(key, value, callback) {

    const previous = process.env[key];

    try {

        process.env[key] = value;

        callback();

    } finally {

        if (previous === undefined) {

            delete process.env[key];

        } else {

            process.env[key] = previous;
        }
    }
}

function assertDenied(req, statusCode, target = TARGET_ID) {

    assert.throws(
        () => assertStatusRequestAccess(req, target),
        error => error.statusCode === statusCode
    );
}

// ========================================
// ADMIN ACCOUNT VALIDATION
// ========================================

test("01 - Local development environment accepted", () => {

    assert.equal(
        isLocalAdminEnvironment(),
        true
    );
});

test("02 - Eligible demo administrator accepted", () => {

    assert.equal(
        isDemoAdminAccount(admin()),
        true
    );
});

test("03 - Missing administrator rejected", () => {

    assert.equal(
        isDemoAdminAccount(null),
        false
    );
});

test("04 - Regular user rejected", () => {

    assert.equal(
        isDemoAdminAccount(
            admin({ role: "user" })
        ),
        false
    );
});

test("05 - Suspended administrator rejected", () => {

    assert.equal(
        isDemoAdminAccount(
            admin({ status: "suspended" })
        ),
        false
    );
});

test("06 - Deleted administrator rejected", () => {

    assert.equal(
        isDemoAdminAccount(
            admin({ status: "deleted" })
        ),
        false
    );
});

test("07 - Unknown administrator email rejected", () => {

    assert.equal(
        isDemoAdminAccount(
            admin({ email: "unknown@example.com" })
        ),
        false
    );
});

test("08 - Missing role rejected", () => {

    assert.equal(
        isDemoAdminAccount(
            admin({ role: undefined })
        ),
        false
    );
});

test("09 - Missing status rejected", () => {

    assert.equal(
        isDemoAdminAccount(
            admin({ status: undefined })
        ),
        false
    );
});

test("10 - Invalid administrator IDs rejected", () => {

    const invalid = [
        undefined,
        null,
        0,
        -1,
        1.5,
        "101",
        true,
        {},
        [],
        NaN,
        Infinity,
        4294967296
    ];

    for (const id of invalid) {

        assert.equal(
            isValidAdminId(id),
            false
        );

        assert.equal(
            isDemoAdminAccount(admin({ id })),
            false
        );
    }
});

test("11 - Valid administrator ID boundaries accepted", () => {

    assert.equal(isValidAdminId(1), true);

    assert.equal(
        isValidAdminId(4294967295),
        true
    );
});

// ========================================
// REQUEST AUTHORIZATION
// ========================================

test("12 - Eligible local administrator has access", () => {

    assert.equal(
        hasAdminAccess(request()),
        true
    );
});

test("13 - Unauthenticated request denied", () => {

    assert.equal(
        hasAdminAccess(request(null)),
        false
    );
});

test("14 - Regular user request denied", () => {

    assert.equal(
        hasAdminAccess(
            request(admin({ role: "user" }))
        ),
        false
    );
});

test("15 - Suspended administrator request denied", () => {

    assert.equal(
        hasAdminAccess(
            request(admin({ status: "suspended" }))
        ),
        false
    );
});

test("16 - Local IPv6 loopback accepted", () => {

    assert.equal(
        hasAdminAccess(
            request(admin(), {
                socket: {
                    remoteAddress: "::1"
                }
            })
        ),
        true
    );
});

test("17 - Non-local request denied", () => {

    assert.equal(
        hasAdminAccess(
            request(admin(), {
                socket: {
                    remoteAddress: "192.0.2.10"
                }
            })
        ),
        false
    );
});

test("18 - Missing socket information denied", () => {

    assert.equal(
        hasAdminAccess(
            request(admin(), {
                socket: undefined
            })
        ),
        false
    );
});

test("19 - Production administrator access denied", () => {

    withEnvironment(
        "NODE_ENV",
        "production",
        () => {

            assert.equal(
                isLocalAdminEnvironment(),
                false
            );

            assert.equal(
                hasAdminAccess(request()),
                false
            );
        }
    );
});

test("20 - Non-local database configuration denied", () => {

    withEnvironment(
        "DB_HOST",
        "database.example.com",
        () => {

            assert.equal(
                hasAdminAccess(request()),
                false
            );
        }
    );
});

test("21 - Unexpected database name denied", () => {

    withEnvironment(
        "DB_NAME",
        "fictional_other_database",
        () => {

            assert.equal(
                hasAdminAccess(request()),
                false
            );
        }
    );
});

// ========================================
// ORIGIN AUTHORIZATION
// ========================================

test("22 - Allowed local origin accepted", () => {

    assert.equal(
        isAllowedAdminOrigin(
            request(admin(), {
                headers: {
                    origin: "http://localhost:5000"
                }
            })
        ),
        true
    );
});

test("23 - Unrecognized origin denied", () => {

    assert.equal(
        isAllowedAdminOrigin(
            request(admin(), {
                headers: {
                    origin: "https://example.com"
                }
            })
        ),
        false
    );
});

test("24 - Cross-site request denied", () => {

    assert.equal(
        isAllowedAdminOrigin(
            request(admin(), {
                headers: {
                    "sec-fetch-site": "cross-site"
                }
            })
        ),
        false
    );
});

test("25 - Same-origin request accepted", () => {

    assert.equal(
        isAllowedAdminOrigin(
            request(admin(), {
                headers: {
                    "sec-fetch-site": "same-origin"
                }
            })
        ),
        true
    );
});

// ========================================
// TRANSACTION ACCESS PROTECTION
// ========================================

test("26 - Eligible administrator transaction accepted", () => {

    assert.doesNotThrow(() => {

        assertStatusRequestAccess(
            request(),
            TARGET_ID
        );
    });
});

test("27 - Unauthenticated transaction denied with 401", () => {

    assertDenied(
        request(null),
        401
    );
});

test("28 - Regular user transaction denied with 403", () => {

    assertDenied(
        request(admin({ role: "user" })),
        403
    );
});

test("29 - Suspended administrator transaction denied", () => {

    assertDenied(
        request(admin({ status: "suspended" })),
        403
    );
});

test("30 - Self-modification denied with 403", () => {

    assertDenied(
        request(),
        403,
        ADMIN_ID
    );
});

test("31 - Invalid target IDs denied with 400", () => {

    for (const id of [
        null,
        0,
        -1,
        "102",
        1.5,
        4294967296
    ]) {

        assertDenied(
            request(),
            400,
            id
        );
    }
});

test("32 - Cross-site transaction denied with 403", () => {

    assertDenied(
        request(admin(), {
            headers: {
                "sec-fetch-site": "cross-site"
            }
        }),
        403
    );
});

test("33 - Production transaction denied with 403", () => {

    withEnvironment(
        "NODE_ENV",
        "production",
        () => {

            assertDenied(
                request(),
                403
            );
        }
    );
});

test("34 - Environment restored after verification", () => {

    assert.equal(
        process.env.NODE_ENV,
        "development"
    );

    assert.equal(
        process.env.DB_NAME,
        "uprevix"
    );

    assert.equal(
        process.env.DB_HOST,
        "localhost"
    );

    assert.equal(
        hasAdminAccess(request()),
        true
    );
});