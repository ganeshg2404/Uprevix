"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    createStatusController,
    mapStatusError,
    sanitizeStatusResult,
    suspendUserController,
    restoreUserController
} = require("../controllers/adminUserStatusController");

const {
    validateStatusRequest
} = require("../middleware/adminUserStatusValidation");

const {
    AdminStatusTransactionError
} = require("../utils/adminUserStatusTransaction");

// ========================================
// MOCK REQUEST
// ========================================

function makeRequest(action = "suspend") {

    const req = {
        user: {
            id: 100,
            email: "admin-demo@example.com",
            role: "admin",
            status: "active"
        },

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {
            "content-type": "application/json",
            origin: "http://localhost:5000",
            "sec-fetch-site": "same-origin"
        },

        params: {
            id: "1"
        },

        query: {},

        body: {
            reason: action === "suspend"
                ? "test_moderation"
                : "review_completed",

            confirm: true
        }
    };

    req.validatedUserStatus =
        validateStatusRequest(req, action);

    return req;
}

// ========================================
// MOCK RESPONSE
// ========================================

function makeResponse() {

    return {
        statusCode: null,
        body: null,
        headers: {},

        setHeader(name, value) {

            this.headers[name.toLowerCase()] =
                value;

            return this;
        },

        status(code) {

            this.statusCode = code;

            return this;
        },

        json(body) {

            this.body = body;

            return this;
        }
    };
}

// ========================================
// MOCK SERVICE RESULT
// ========================================

function makeResult(
    action = "suspend",
    changed = true
) {

    const status =
        action === "suspend"
            ? "suspended"
            : "active";

    return {
        userId: 1,
        action,

        previousStatus: changed
            ? (
                action === "suspend"
                    ? "active"
                    : "suspended"
            )
            : status,

        status,
        changed
    };
}

async function invoke(
    req,
    action = "suspend",
    options = {}
) {

    const calls = [];
    const database = {};

    const service = async (
        receivedDatabase,
        receivedRequest,
        input
    ) => {

        calls.push({
            receivedDatabase,
            receivedRequest,
            input
        });

        if (options.error) {
            throw options.error;
        }

        if (Object.hasOwn(options, "result")) {
            return options.result;
        }

        return makeResult(action);
    };

    const controller =
        createStatusController(
            action,
            service,
            database
        );

    const res = makeResponse();

    await controller(req, res);

    return {
        res,
        calls,
        database
    };
}

// ========================================
// EXPORT TESTS
// ========================================

test("Both controllers exported", () => {

    assert.equal(
        typeof suspendUserController,
        "function"
    );

    assert.equal(
        typeof restoreUserController,
        "function"
    );
});

test("Invalid controller action rejected", () => {

    assert.throws(
        () => createStatusController(
            "delete",
            async () => {}
        ),
        TypeError
    );
});

test("Invalid service rejected", () => {

    assert.throws(
        () => createStatusController(
            "suspend",
            null
        ),
        TypeError
    );
});

// ========================================
// SUCCESS AND IDEMPOTENCY
// ========================================

for (const action of ["suspend", "restore"]) {

    for (const changed of [true, false]) {

        test(
            action + " changed=" + changed,
            async () => {

                const req = makeRequest(action);

                const result =
                    makeResult(action, changed);

                const { res, calls, database } =
                    await invoke(
                        req,
                        action,
                        { result }
                    );

                assert.equal(res.statusCode, 200);

                assert.equal(
                    res.body.success,
                    true
                );

                assert.deepEqual(
                    res.body.data,
                    result
                );

                assert.equal(calls.length, 1);

                assert.equal(
                    calls[0].receivedDatabase,
                    database
                );

                assert.equal(
                    calls[0].receivedRequest,
                    req
                );

                assert.deepEqual(
                    calls[0].input,
                    req.validatedUserStatus
                );

                assert.ok(
                    Object.isFrozen(calls[0].input)
                );

                assert.match(
                    res.headers["cache-control"],
                    /no-store/
                );

                assert.match(
                    res.headers["cache-control"],
                    /private/
                );
            }
        );
    }
}

// ========================================
// AUTHORIZATION AND VALIDATION
// ========================================

const invalidRequests = [

    [
        "Anonymous request",
        req => delete req.user,
        401
    ],

    [
        "Normal user",
        req => req.user.role = "user",
        403
    ],

    [
        "Suspended admin",
        req => req.user.status = "suspended",
        403
    ],

    [
        "Unapproved admin email",
        req => req.user.email = "other@example.com",
        403
    ],

    [
        "Non-loopback request",
        req => req.socket.remoteAddress = "192.0.2.1",
        403
    ],

    [
        "Cross-site request",
        req => req.headers["sec-fetch-site"] = "cross-site",
        403
    ],

    [
        "Untrusted origin",
        req => req.headers.origin = "https://untrusted.example",
        403
    ],

    [
        "Missing validated input",
        req => delete req.validatedUserStatus,
        400
    ],

    [
        "Mutable validated input",
        req => req.validatedUserStatus = {
            ...req.validatedUserStatus
        },
        400
    ],

    [
        "Wrong action",
        req => req.validatedUserStatus =
            Object.freeze({
                ...req.validatedUserStatus,
                action: "restore"
            }),
        400
    ],

    [
        "Tampered user ID",
        req => req.validatedUserStatus =
            Object.freeze({
                ...req.validatedUserStatus,
                userId: 2
            }),
        400
    ],

    [
        "Unexpected validated field",
        req => req.validatedUserStatus =
            Object.freeze({
                ...req.validatedUserStatus,
                role: "admin"
            }),
        400
    ],

    [
        "Invalid confirmation",
        req => req.body.confirm = false,
        400
    ],

    [
        "Invalid reason",
        req => req.body.reason = "unknown",
        400
    ],

    [
        "Unexpected query",
        req => req.query = { bypass: "true" },
        400
    ],

    [
        "Wrong content type",
        req => req.headers["content-type"] = "text/plain",
        400
    ],

    [
        "Self modification",
        req => {
            req.params.id = "100";

            req.validatedUserStatus =
                validateStatusRequest(req, "suspend");
        },
        403
    ]
];

for (const [name, modify, status] of invalidRequests) {

    test(name, async () => {

        const req = makeRequest();

        modify(req);

        const { res, calls } = await invoke(req);

        assert.equal(res.statusCode, status);

        assert.equal(
            res.body.success,
            false
        );

        assert.equal(calls.length, 0);

        assert.match(
            res.headers["cache-control"],
            /no-store/
        );
    });
}

// ========================================
// SAFE ERROR MAPPING
// ========================================

for (const status of [
    400, 401, 403, 404, 409, 500, 503
]) {

    test(
        "Safe transaction error " + status,
        async () => {

            const error =
                new AdminStatusTransactionError(
                    "PRIVATE_INTERNAL_CODE",
                    status
                );

            const { res } = await invoke(
                makeRequest(),
                "suspend",
                { error }
            );

            assert.equal(
                res.statusCode,
                status
            );

            assert.equal(
                res.body.success,
                false
            );

            assert.deepEqual(
                Object.keys(res.body).sort(),
                ["message", "success"]
            );

            assert.ok(
                !JSON.stringify(res.body)
                    .includes("PRIVATE_INTERNAL_CODE")
            );
        }
    );
}

for (const code of [
    "ER_LOCK_DEADLOCK",
    "ER_LOCK_WAIT_TIMEOUT"
]) {

    test(
        "Retryable database error " + code,
        async () => {

            const error = new Error(
                "Private database information"
            );

            error.code = code;

            const { res } = await invoke(
                makeRequest(),
                "suspend",
                { error }
            );

            assert.equal(res.statusCode, 503);

            assert.ok(
                !JSON.stringify(res.body)
                    .includes(code)
            );
        }
    );
}

test("Unknown error returns safe 500", async () => {

    const error = new Error(
        "SELECT password_hash FROM users"
    );

    error.statusCode = 404;

    const { res } = await invoke(
        makeRequest(),
        "suspend",
        { error }
    );

    assert.equal(res.statusCode, 500);

    assert.ok(
        !JSON.stringify(res.body)
            .includes("password_hash")
    );
});

test("Unsupported transaction status returns 500", () => {

    const error =
        new AdminStatusTransactionError(
            "INVALID_STATUS",
            999
        );

    assert.equal(
        mapStatusError(error),
        500
    );
});

// ========================================
// RESPONSE PRIVACY
// ========================================

test("Private response fields excluded", async () => {

    const result = {
        ...makeResult(),
        email: "private@example.com",
        password_hash: "private-hash",
        reason: "test_moderation",
        adminId: 100,
        sql: "PRIVATE SQL"
    };

    const { res } = await invoke(
        makeRequest(),
        "suspend",
        { result }
    );

    assert.equal(res.statusCode, 200);

    assert.deepEqual(
        res.body.data,
        makeResult()
    );
});

const invalidResults = [
    null,
    undefined,
    {},
    { ...makeResult(), userId: 2 },
    { ...makeResult(), action: "restore" },
    { ...makeResult(), status: "deleted" },
    { ...makeResult(), previousStatus: "deleted" },
    { ...makeResult(), changed: "true" }
];

invalidResults.forEach((result, index) => {

    test(
        "Reject malformed service result " + index,
        async () => {

            const { res } = await invoke(
                makeRequest(),
                "suspend",
                { result }
            );

            assert.equal(res.statusCode, 500);

            assert.equal(
                res.body.success,
                false
            );
        }
    );
});

test("Production environment restricted", async () => {

    const previous = process.env.NODE_ENV;

    try {

        process.env.NODE_ENV = "production";

        const { res, calls } =
            await invoke(makeRequest());

        assert.equal(res.statusCode, 403);

        assert.equal(calls.length, 0);

    } finally {

        if (previous === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = previous;
        }
    }
});

test.after(async () => {

    await pool.end();
});