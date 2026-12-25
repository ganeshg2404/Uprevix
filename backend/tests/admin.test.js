"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const helpers = require("../utils/adminHelpers");

const admin = {
    id: 100,
    name: "Demo Admin",
    email: "admin-demo@example.com",
    role: "admin",
    status: "active"
};

function makeRequest(user = admin) {
    return {
        user,
        socket: {
            remoteAddress: "127.0.0.1"
        },
        headers: {}
    };
}

// EXPORT TESTS

for (const name of [
    "isValidAdminId",
    "isLocalAdminEnvironment",
    "isLoopbackRequest",
    "isDemoAdminAccount",
    "hasAdminAccess",
    "preventAdminCache",
    "isAllowedAdminOrigin"
]) {
    test("Export: " + name, () => {
        assert.equal(
            typeof helpers[name],
            "function"
        );
    });
}

// ID VALIDATION

for (const value of [
    1, 100, 4294967295
]) {
    test("Valid ID: " + value, () => {
        assert.equal(
            helpers.isValidAdminId(value),
            true
        );
    });
}

for (const value of [
    0, -1, 1.5, NaN, Infinity,
    4294967296, "1", "", null,
    undefined, true, {}, []
]) {
    test("Invalid ID: " + String(value), () => {
        assert.equal(
            helpers.isValidAdminId(value),
            false
        );
    });
}

// ENVIRONMENT TESTS

test("Local environment allowed", () => {
    assert.equal(
        helpers.isLocalAdminEnvironment(),
        true
    );
});

for (const [key, value] of [
    ["NODE_ENV", "production"],
    ["DB_HOST", "192.0.2.10"],
    ["DB_NAME", "another_database"]
]) {
    test("Unsafe environment rejected: " + key, () => {

        const original = process.env[key];

        try {
            process.env[key] = value;

            assert.equal(
                helpers.isLocalAdminEnvironment(),
                false
            );

            assert.equal(
                helpers.hasAdminAccess(makeRequest()),
                false
            );

        } finally {
            if (original === undefined) {
                delete process.env[key];
            } else {
                process.env[key] = original;
            }
        }
    });
}

// CONNECTION TESTS

for (const address of [
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1"
]) {
    test("Loopback allowed: " + address, () => {
        assert.equal(
            helpers.isLoopbackRequest({
                socket: {
                    remoteAddress: address
                }
            }),
            true
        );
    });
}

for (const address of [
    "192.0.2.10",
    "10.0.0.1",
    "0.0.0.0",
    undefined,
    null
]) {
    test("Remote address rejected: " + address, () => {
        assert.equal(
            helpers.isLoopbackRequest({
                socket: {
                    remoteAddress: address
                }
            }),
            false
        );
    });
}

// ADMIN ACCOUNT TESTS

test("Designated active admin accepted", () => {
    assert.equal(
        helpers.isDemoAdminAccount(admin),
        true
    );
});

const invalidAccounts = [
    ["Normal user", { ...admin, role: "user" }],
    ["Suspended admin", { ...admin, status: "suspended" }],
    ["Deleted admin", { ...admin, status: "deleted" }],
    ["Other admin", { ...admin, email: "other@example.com" }],
    ["Invalid ID", { ...admin, id: 0 }],
    ["String ID", { ...admin, id: "100" }],
    ["Missing account", null],
    ["Empty account", {}]
];

for (const [label, account] of invalidAccounts) {
    test(label + " rejected", () => {
        assert.equal(
            helpers.isDemoAdminAccount(account),
            false
        );
    });
}

// COMBINED AUTHORIZATION

test("Valid local admin access", () => {
    assert.equal(
        helpers.hasAdminAccess(makeRequest()),
        true
    );
});

test("Normal user access denied", () => {
    assert.equal(
        helpers.hasAdminAccess(
            makeRequest({
                ...admin,
                role: "user"
            })
        ),
        false
    );
});

test("Remote admin access denied", () => {
    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.10";

    assert.equal(
        helpers.hasAdminAccess(req),
        false
    );
});

test("Missing request denied", () => {
    assert.equal(
        helpers.hasAdminAccess(undefined),
        false
    );
});

// ORIGIN TESTS

for (const origin of [
    "http://localhost:5000",
    "http://127.0.0.1:5000",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]) {
    test("Allowed origin: " + origin, () => {
        const req = makeRequest();

        req.headers.origin = origin;

        assert.equal(
            helpers.isAllowedAdminOrigin(req),
            true
        );
    });
}

for (const origin of [
    "https://untrusted.example",
    "http://localhost:9999",
    "http://localhost.evil.example:5000",
    "null",
    "",
    null,
    []
]) {
    test("Rejected origin: " + String(origin), () => {
        const req = makeRequest();

        req.headers.origin = origin;

        assert.equal(
            helpers.isAllowedAdminOrigin(req),
            false
        );
    });
}

test("Cross-site request rejected", () => {
    const req = makeRequest();

    req.headers.origin = "http://localhost:5500";
    req.headers["sec-fetch-site"] = "cross-site";

    assert.equal(
        helpers.isAllowedAdminOrigin(req),
        false
    );
});

test("Same-origin browser GET allowed", () => {
    const req = makeRequest();

    req.headers["sec-fetch-site"] = "same-origin";

    assert.equal(
        helpers.isAllowedAdminOrigin(req),
        true
    );
});

test("Local terminal request allowed", () => {
    assert.equal(
        helpers.isAllowedAdminOrigin(makeRequest()),
        true
    );
});

test("Remote originless request denied", () => {
    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.10";

    assert.equal(
        helpers.isAllowedAdminOrigin(req),
        false
    );
});

test("Missing headers rejected", () => {
    assert.equal(
        helpers.isAllowedAdminOrigin({}),
        false
    );
});

// CACHE PROTECTION

test("Admin cache protection", () => {

    const headers = {};
    let nextCalls = 0;

    const res = {
        setHeader(name, value) {
            headers[name] = value;
        }
    };

    helpers.preventAdminCache(
        {},
        res,
        () => {
            nextCalls++;
        }
    );

    assert.equal(
        headers["Cache-Control"],
        "no-store, private, max-age=0"
    );

    assert.equal(headers.Pragma, "no-cache");
    assert.equal(headers.Expires, "0");
    assert.equal(nextCalls, 1);
});

// ========================================
// ADMIN AUTHORIZATION MIDDLEWARE TESTS
// ========================================

const {
    requireAdmin
} = require("../middleware/requireAdmin");

function runAdminMiddleware(req) {

    const result = {
        status: 200,
        body: null,
        nextCalls: 0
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

    requireAdmin(req, res, () => {
        result.nextCalls++;
    });

    return result;
}

test("Admin middleware export available", () => {

    assert.equal(
        typeof requireAdmin,
        "function"
    );

});

test("Authorized local admin can continue", () => {

    const result = runAdminMiddleware(
        makeRequest()
    );

    assert.equal(result.status, 200);
    assert.equal(result.nextCalls, 1);
    assert.equal(result.body, null);

});

test("Unauthenticated admin request denied", () => {

    const req = makeRequest();

    delete req.user;

    const result = runAdminMiddleware(req);

    assert.equal(result.status, 401);
    assert.equal(result.nextCalls, 0);
    assert.equal(result.body.success, false);

});

for (const [label, account] of [

    ["Normal user", {
        ...admin,
        role: "user"
    }],

    ["Suspended admin", {
        ...admin,
        status: "suspended"
    }],

    ["Deleted admin", {
        ...admin,
        status: "deleted"
    }],

    ["Non-designated admin", {
        ...admin,
        email: "other@example.com"
    }],

    ["Invalid account ID", {
        ...admin,
        id: 0
    }]

]) {

    test(label + " denied by middleware", () => {

        const result = runAdminMiddleware(
            makeRequest(account)
        );

        assert.equal(result.status, 403);
        assert.equal(result.nextCalls, 0);
        assert.equal(result.body.success, false);

    });

}

test("Remote admin request denied", () => {

    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.10";

    const result = runAdminMiddleware(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

});

test("Cross-site admin request denied", () => {

    const req = makeRequest();

    req.headers["sec-fetch-site"] = "cross-site";

    const result = runAdminMiddleware(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

});

test("Untrusted admin origin denied", () => {

    const req = makeRequest();

    req.headers.origin = "https://untrusted.example";

    const result = runAdminMiddleware(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

});

test("Allowed local admin origin accepted", () => {

    const req = makeRequest();

    req.headers.origin = "http://127.0.0.1:5500";

    const result = runAdminMiddleware(req);

    assert.equal(result.status, 200);
    assert.equal(result.nextCalls, 1);

});

test("Production admin access denied", () => {

    const original = process.env.NODE_ENV;

    try {

        process.env.NODE_ENV = "production";

        const result = runAdminMiddleware(
            makeRequest()
        );

        assert.equal(result.status, 403);
        assert.equal(result.nextCalls, 0);

    } finally {

        if (original === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = original;

        }

    }

});

test("Denied response does not expose account data", () => {

    const req = makeRequest({
        ...admin,
        role: "user",
        password_hash: "fictional-test-value"
    });

    const result = runAdminMiddleware(req);

    assert.equal(result.status, 403);

    assert.deepEqual(result.body, {
        success: false,
        message: "Admin access restricted"
    });

    assert.equal(result.nextCalls, 0);

});

// ========================================
// ADMIN CACHE AND ORIGIN MIDDLEWARE TESTS
// ========================================

const {
    adminSecurity,
    requireAdminOrigin
} = require("../middleware/adminSecurity");

function runAdminSecurity(req) {

    const result = {
        status: 200,
        body: null,
        headers: {},
        nextCalls: 0
    };

    const res = {

        setHeader(name, value) {

            result.headers[name] = value;

        },

        status(code) {

            result.status = code;

            return this;

        },

        json(body) {

            result.body = body;

            return this;

        }

    };

    adminSecurity(req, res, () => {

        result.nextCalls++;

    });

    return result;

}

function assertAdminCache(result) {

    assert.equal(
        result.headers["Cache-Control"],
        "no-store, private, max-age=0"
    );

    assert.equal(
        result.headers.Pragma,
        "no-cache"
    );

    assert.equal(
        result.headers.Expires,
        "0"
    );

}

// ========================================
// EXPORT VERIFICATION
// ========================================

test("Admin security middleware export", () => {

    assert.equal(
        typeof adminSecurity,
        "function"
    );

});

test("Admin origin middleware export", () => {

    assert.equal(
        typeof requireAdminOrigin,
        "function"
    );

});

// ========================================
// ALLOWED REQUESTS
// ========================================

test("Local terminal request passes security", () => {

    const result = runAdminSecurity(
        makeRequest()
    );

    assert.equal(result.status, 200);
    assert.equal(result.nextCalls, 1);
    assertAdminCache(result);

});

for (const origin of [

    "http://localhost:5000",
    "http://127.0.0.1:5000",
    "http://localhost:5500",
    "http://127.0.0.1:5500"

]) {

    test("Trusted admin origin: " + origin, () => {

        const req = makeRequest();

        req.headers.origin = origin;

        const result = runAdminSecurity(req);

        assert.equal(result.status, 200);
        assert.equal(result.nextCalls, 1);
        assertAdminCache(result);

    });

}

test("Same-origin browser request allowed", () => {

    const req = makeRequest();

    req.headers["sec-fetch-site"] =
        "same-origin";

    const result = runAdminSecurity(req);

    assert.equal(result.status, 200);
    assert.equal(result.nextCalls, 1);
    assertAdminCache(result);

});

test("Trusted same-site frontend allowed", () => {

    const req = makeRequest();

    req.headers.origin =
        "http://127.0.0.1:5500";

    req.headers["sec-fetch-site"] =
        "same-site";

    const result = runAdminSecurity(req);

    assert.equal(result.status, 200);
    assert.equal(result.nextCalls, 1);
    assertAdminCache(result);

});

// ========================================
// REJECTED ORIGINS
// ========================================

for (const origin of [

    "https://untrusted.example",
    "http://localhost.evil.example:5000",
    "http://localhost:9999",
    "null",
    "",
    null,
    []

]) {

    test("Unsafe admin origin: " + String(origin), () => {

        const req = makeRequest();

        req.headers.origin = origin;

        const result = runAdminSecurity(req);

        assert.equal(result.status, 403);
        assert.equal(result.nextCalls, 0);
        assert.equal(result.body.success, false);

        assertAdminCache(result);

    });

}

// ========================================
// FETCH METADATA PROTECTION
// ========================================

for (const value of [

    "cross-site",
    "invalid",
    null,
    []

]) {

    test("Unsafe fetch metadata: " + String(value), () => {

        const req = makeRequest();

        req.headers["sec-fetch-site"] = value;

        const result = runAdminSecurity(req);

        assert.equal(result.status, 403);
        assert.equal(result.nextCalls, 0);

        assertAdminCache(result);

    });

}

test("Cross-site request with trusted origin denied", () => {

    const req = makeRequest();

    req.headers.origin =
        "http://127.0.0.1:5500";

    req.headers["sec-fetch-site"] =
        "cross-site";

    const result = runAdminSecurity(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

    assertAdminCache(result);

});

test("Originless same-site request denied", () => {

    const req = makeRequest();

    req.headers["sec-fetch-site"] =
        "same-site";

    const result = runAdminSecurity(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

    assertAdminCache(result);

});

// ========================================
// CONNECTION PROTECTION
// ========================================

test("Remote admin connection denied", () => {

    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.10";

    const result = runAdminSecurity(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

    assertAdminCache(result);

});

test("Missing request headers denied", () => {

    const req = makeRequest();

    delete req.headers;

    const result = runAdminSecurity(req);

    assert.equal(result.status, 403);
    assert.equal(result.nextCalls, 0);

    assertAdminCache(result);

});

// ========================================
// ENVIRONMENT PROTECTION
// ========================================

for (const [key, value] of [

    ["NODE_ENV", "production"],
    ["DB_HOST", "192.0.2.10"],
    ["DB_NAME", "another_database"]

]) {

    test("Admin security environment: " + key, () => {

        const original = process.env[key];

        try {

            process.env[key] = value;

            const result = runAdminSecurity(
                makeRequest()
            );

            assert.equal(result.status, 403);
            assert.equal(result.nextCalls, 0);

            assertAdminCache(result);

        } finally {

            if (original === undefined) {

                delete process.env[key];

            } else {

                process.env[key] = original;

            }

        }

    });

}

// ========================================
// SECURITY AND AUTHORIZATION SEPARATION
// ========================================

test("Origin protection does not grant admin authorization", () => {

    const req = makeRequest({
        ...admin,
        role: "user"
    });

    const security = runAdminSecurity(req);

    assert.equal(security.nextCalls, 1);

    const authorization = runAdminMiddleware(req);

    assert.equal(authorization.status, 403);
    assert.equal(authorization.nextCalls, 0);

});

test("Origin protection does not replace authentication", () => {

    const req = makeRequest();

    delete req.user;

    const security = runAdminSecurity(req);

    assert.equal(security.nextCalls, 1);

    const authorization = runAdminMiddleware(req);

    assert.equal(authorization.status, 401);
    assert.equal(authorization.nextCalls, 0);

});

// ========================================
// ADMIN AUTHENTICATION CONTROLLER TESTS
// ========================================

const {
    getCurrentAdmin
} = require("../controllers/adminController");

function runAdminController(req) {

    const result = {
        status: 200,
        body: null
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

    getCurrentAdmin(req, res);

    return result;

}

test("Admin controller export available", () => {

    assert.equal(
        typeof getCurrentAdmin,
        "function"
    );

});

test("Authorized admin receives account information", () => {

    const result = runAdminController(
        makeRequest()
    );

    assert.equal(result.status, 200);

    assert.equal(result.body.success, true);

    assert.deepEqual(result.body.data, {

        id: admin.id,

        name: admin.name,

        email: admin.email,

        role: "admin",

        status: "active"

    });

});

test("Admin controller rejects anonymous request", () => {

    const req = makeRequest();

    delete req.user;

    const result = runAdminController(req);

    assert.equal(result.status, 401);

    assert.equal(result.body.success, false);

});

for (const [label, account] of [

    ["Normal user", {
        ...admin,
        role: "user"
    }],

    ["Suspended admin", {
        ...admin,
        status: "suspended"
    }],

    ["Deleted admin", {
        ...admin,
        status: "deleted"
    }],

    ["Non-designated admin", {
        ...admin,
        email: "other@example.com"
    }]

]) {

    test("Controller rejects " + label, () => {

        const result = runAdminController(
            makeRequest(account)
        );

        assert.equal(result.status, 403);

        assert.equal(result.body.success, false);

        assert.equal(result.body.data, undefined);

    });

}

test("Admin controller rejects remote request", () => {

    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.10";

    const result = runAdminController(req);

    assert.equal(result.status, 403);

});

test("Admin controller rejects cross-site request", () => {

    const req = makeRequest();

    req.headers["sec-fetch-site"] = "cross-site";

    const result = runAdminController(req);

    assert.equal(result.status, 403);

});

test("Admin controller excludes sensitive fields", () => {

    const req = makeRequest({

        ...admin,

        password_hash: "fictional-test-hash",

        token: "fictional-test-token"

    });

    const result = runAdminController(req);

    assert.equal(result.status, 200);

    assert.deepEqual(

        Object.keys(result.body.data).sort(),

        [
            "id",
            "name",
            "email",
            "role",
            "status"
        ].sort()

    );

});