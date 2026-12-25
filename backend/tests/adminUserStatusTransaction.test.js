"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {

    AdminStatusTransactionError,

    assertStatusRequestAccess,

    beginStatusTransaction,

    lockStatusAccounts,

    assertLockedStatusAccess,

    isRetryableStatusError,

    runStatusTransaction

} = require("../utils/adminUserStatusTransaction");

// ========================================
// FICTIONAL TEST ACCOUNTS
// ========================================

const admin = {

    id: 100,

    email: "admin-demo@example.com",

    role: "admin",

    status: "active"

};

const target = {

    id: 1,

    email: DEMO_USER_EMAILS[0],

    role: "user",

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

// ========================================
// MOCK DATABASE CONNECTION
// ========================================

function makeDatabase(options = {}) {

    const events = [];

    const accounts = options.accounts || [

        admin,

        target

    ];

    function fail(stage) {

        if (options.failAt === stage) {

            throw new Error(
                "Simulated " + stage + " failure"
            );

        }

    }

    const connection = {

        async query(sql) {

            events.push("isolation");

            assert.equal(

                sql,

                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"

            );

            fail("isolation");

            return [[]];

        },

        async beginTransaction() {

            events.push("begin");

            fail("begin");

        },

        async execute(sql, params) {

            events.push("lock:" + params[0]);

            assert.ok(sql.includes("FOR UPDATE"));

            assert.ok(sql.includes("WHERE id = ?"));

            assert.equal(params.length, 1);

            fail("lock");

            return [

                accounts.filter(
                    account => account.id === params[0]
                )

            ];

        },

        async commit() {

            events.push("commit");

            fail("commit");

        },

        async rollback() {

            events.push("rollback");

            fail("rollback");

        },

        release() {

            events.push("release");

        },

        destroy() {

            events.push("destroy");

        }

    };

    const pool = {

        async getConnection() {

            events.push("acquire");

            fail("acquire");

            return connection;

        }

    };

    return {

        pool,

        connection,

        events

    };

}

function expectStatusError(code, statusCode) {

    return error =>

        error instanceof AdminStatusTransactionError &&

        error.code === code &&

        error.statusCode === statusCode;

}

// ========================================
// REQUEST AUTHORIZATION TESTS
// ========================================

test("Authorized local mock admin accepted", () => {

    assert.doesNotThrow(

        () => assertStatusRequestAccess(
            makeRequest(),
            1
        )

    );

});

test("Anonymous request rejected", () => {

    assert.throws(

        () => assertStatusRequestAccess(
            makeRequest(null),
            1
        ),

        expectStatusError(
            "STATUS_AUTH_REQUIRED",
            401
        )

    );

});

test("Normal user rejected", () => {

    assert.throws(

        () => assertStatusRequestAccess(
            makeRequest(target),
            2
        ),

        expectStatusError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

});

test("Suspended admin rejected", () => {

    assert.throws(

        () => assertStatusRequestAccess(

            makeRequest({

                ...admin,

                status: "suspended"

            }),

            1

        ),

        expectStatusError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

});

test("Self modification rejected", () => {

    assert.throws(

        () => assertStatusRequestAccess(
            makeRequest(),
            admin.id
        ),

        expectStatusError(
            "STATUS_SELF_MODIFICATION",
            403
        )

    );

});

test("Invalid target ID rejected", () => {

    for (const id of [

        0, -1, "1", null, 1.5, 4294967296

    ]) {

        assert.throws(

            () => assertStatusRequestAccess(
                makeRequest(),
                id
            ),

            expectStatusError(
                "STATUS_INVALID_TARGET",
                400
            )

        );

    }

});

test("Remote request rejected", () => {

    const req = makeRequest();

    req.socket.remoteAddress = "192.0.2.1";

    assert.throws(

        () => assertStatusRequestAccess(req, 1),

        expectStatusError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

});

test("Cross-site request rejected", () => {

    const req = makeRequest();

    req.headers["sec-fetch-site"] = "cross-site";

    assert.throws(

        () => assertStatusRequestAccess(req, 1),

        expectStatusError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

});

test("Production environment rejected", () => {

    const previous = process.env.NODE_ENV;

    try {

        process.env.NODE_ENV = "production";

        assert.throws(

            () => assertStatusRequestAccess(
                makeRequest(),
                1
            ),

            expectStatusError(
                "STATUS_ENVIRONMENT_RESTRICTED",
                403
            )

        );

    } finally {

        if (previous === undefined) {

            delete process.env.NODE_ENV;

        } else {

            process.env.NODE_ENV = previous;

        }

    }

});

// ========================================
// TRANSACTION INITIALIZATION
// ========================================

test("Correct isolation and transaction order", async () => {

    const db = makeDatabase();

    await beginStatusTransaction(db.connection);

    assert.deepEqual(

        db.events,

        ["isolation", "begin"]

    );

});

test("Invalid database connection rejected", async () => {

    await assert.rejects(

        () => beginStatusTransaction(null),

        TypeError

    );

});

// ========================================
// ACCOUNT LOCKING TESTS
// ========================================

test("Accounts locked in ascending ID order", async () => {

    const db = makeDatabase();

    const result = await lockStatusAccounts(

        db.connection,

        admin.id,

        target.id

    );

    assert.deepEqual(

        db.events,

        ["lock:1", "lock:100"]

    );

    assert.deepEqual(result.admin, admin);

    assert.deepEqual(result.target, target);

});

test("Ascending lock order preserved for reversed IDs", async () => {

    const db = makeDatabase();

    await lockStatusAccounts(

        db.connection,

        1,

        100

    );

    assert.deepEqual(

        db.events,

        ["lock:1", "lock:100"]

    );

});

test("Missing target returned safely", async () => {

    const db = makeDatabase({

        accounts: [admin]

    });

    const result = await lockStatusAccounts(

        db.connection,

        100,

        1

    );

    assert.equal(result.target, null);

});

test("Missing admin returned safely", async () => {

    const db = makeDatabase({

        accounts: [target]

    });

    const result = await lockStatusAccounts(

        db.connection,

        100,

        1

    );

    assert.equal(result.admin, null);

});

test("Identical account IDs rejected before SQL", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => lockStatusAccounts(
            db.connection,
            1,
            1
        ),

        expectStatusError(
            "STATUS_SELF_MODIFICATION",
            403
        )

    );

    assert.equal(db.events.length, 0);

});

test("Invalid account IDs rejected before SQL", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => lockStatusAccounts(
            db.connection,
            "100",
            1
        ),

        expectStatusError(
            "STATUS_INVALID_ACCOUNT_ID",
            400
        )

    );

    assert.equal(db.events.length, 0);

});

test("Duplicate database rows rejected", async () => {

    const db = makeDatabase({

        accounts: [admin, target, target]

    });

    await assert.rejects(

        () => lockStatusAccounts(
            db.connection,
            100,
            1
        ),

        /Invalid locked account result/

    );

});

test("Unexpected locked ID rejected", async () => {

    const db = makeDatabase();

    db.connection.execute = async () => [

        [{ ...target, id: 999 }]

    ];

    await assert.rejects(

        () => lockStatusAccounts(
            db.connection,
            100,
            1
        ),

        /Locked account ID mismatch/

    );

});

// ========================================
// DATABASE AUTHORIZATION RECHECK
// ========================================

test("Locked authorized accounts accepted", () => {

    assert.equal(

        assertLockedStatusAccess(

            makeRequest(),

            { admin, target }

        ),

        true

    );

});

test("Missing locked admin rejected", () => {

    assert.throws(

        () => assertLockedStatusAccess(

            makeRequest(),

            { admin: null, target }

        ),

        expectStatusError(
            "STATUS_ADMIN_UNAVAILABLE",
            401
        )

    );

});

test("Changed admin ID rejected", () => {

    assert.throws(

        () => assertLockedStatusAccess(

            makeRequest(),

            {

                admin: { ...admin, id: 200 },

                target

            }

        ),

        expectStatusError(
            "STATUS_ADMIN_MISMATCH",
            403
        )

    );

});

test("Changed admin email rejected", () => {

    assert.throws(

        () => assertLockedStatusAccess(

            makeRequest(),

            {

                admin: {

                    ...admin,

                    email: "other@example.com"

                },

                target

            }

        ),

        expectStatusError(
            "STATUS_ADMIN_MISMATCH",
            403
        )

    );

});

for (const status of [

    "suspended", "deleted", null

]) {

    test("Locked admin status rejected: " + status, () => {

        assert.throws(

            () => assertLockedStatusAccess(

                makeRequest(),

                {

                    admin: { ...admin, status },

                    target

                }

            ),

            expectStatusError(
                "STATUS_ADMIN_RECHECK_FAILED",
                403
            )

        );

    });

}

test("Changed admin role rejected", () => {

    assert.throws(

        () => assertLockedStatusAccess(

            makeRequest(),

            {

                admin: { ...admin, role: "user" },

                target

            }

        ),

        expectStatusError(
            "STATUS_ADMIN_RECHECK_FAILED",
            403
        )

    );

});

const unavailableTargets = [

    null,

    { ...target, role: "admin" },

    { ...target, status: "deleted" },

    { ...target, status: null },

    { ...target, email: "unknown@example.com" }

];

unavailableTargets.forEach((account, index) => {

    test("Unavailable target rejected: " + index, () => {

        assert.throws(

            () => assertLockedStatusAccess(

                makeRequest(),

                { admin, target: account }

            ),

            expectStatusError(
                "STATUS_TARGET_UNAVAILABLE",
                404
            )

        );

    });

});

test("Suspended normal target remains eligible", () => {

    assert.equal(

        assertLockedStatusAccess(

            makeRequest(),

            {

                admin,

                target: {

                    ...target,

                    status: "suspended"

                }

            }

        ),

        true

    );

});

// ========================================
// RETRYABLE DATABASE ERRORS
// ========================================

test("Deadlock classified as retryable", () => {

    assert.equal(

        isRetryableStatusError({

            code: "ER_LOCK_DEADLOCK"

        }),

        true

    );

});

test("Lock timeout classified as retryable", () => {

    assert.equal(

        isRetryableStatusError({

            code: "ER_LOCK_WAIT_TIMEOUT"

        }),

        true

    );

});

test("Other errors not classified as retryable", () => {

    for (const error of [

        null,

        undefined,

        new Error("Failure"),

        { code: "ER_DUP_ENTRY" },

        { code: "PROTOCOL_CONNECTION_LOST" }

    ]) {

        assert.equal(

            isRetryableStatusError(error),

            false

        );

    }

});

// ========================================
// COMPLETE TRANSACTION TESTS
// ========================================

test("Successful operation commits and releases", async () => {

    const db = makeDatabase();

    const result = await runStatusTransaction(

        db.pool,

        makeRequest(),

        1,

        async (connection, accounts) => {

            assert.equal(connection, db.connection);

            assert.equal(accounts.target.id, 1);

            db.events.push("operation");

            return { success: true };

        }

    );

    assert.deepEqual(result, { success: true });

    assert.deepEqual(db.events, [

        "acquire",

        "isolation",

        "begin",

        "lock:1",

        "lock:100",

        "operation",

        "commit",

        "release"

    ]);

});

test("Unauthorized request never acquires connection", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(null),

            1,

            async () => {}

        ),

        expectStatusError(
            "STATUS_AUTH_REQUIRED",
            401
        )

    );

    assert.equal(db.events.length, 0);

});

test("Invalid operation rejected before acquisition", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            null

        ),

        TypeError

    );

    assert.equal(db.events.length, 0);

});

test("Acquisition failure handled safely", async () => {

    const db = makeDatabase({

        failAt: "acquire"

    });

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {}

        ),

        /Simulated acquire failure/

    );

    assert.deepEqual(db.events, ["acquire"]);

});

for (const stage of ["isolation", "begin"]) {

    test("Initialization failure: " + stage, async () => {

        const db = makeDatabase({

            failAt: stage

        });

        await assert.rejects(

            () => runStatusTransaction(

                db.pool,

                makeRequest(),

                1,

                async () => {}

            )

        );

        assert.equal(

            db.events.at(-1),

            "destroy"

        );

        assert.ok(!db.events.includes("commit"));

        assert.ok(!db.events.includes("release"));

    });

}

test("Lock failure rolls back and releases", async () => {

    const db = makeDatabase({

        failAt: "lock"

    });

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {}

        )

    );

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "release"]

    );

    assert.ok(!db.events.includes("commit"));

});

test("Database authorization failure prevents operation", async () => {

    const db = makeDatabase({

        accounts: [

            { ...admin, status: "suspended" },

            target

        ]

    });

    let operationCalled = false;

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {

                operationCalled = true;

            }

        ),

        expectStatusError(
            "STATUS_ADMIN_RECHECK_FAILED",
            403
        )

    );

    assert.equal(operationCalled, false);

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "release"]

    );

});

test("Operation failure rolls back and releases", async () => {

    const db = makeDatabase();

    const failure = new Error("Operation failed");

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {

                throw failure;

            }

        ),

        error => error === failure

    );

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "release"]

    );

    assert.ok(!db.events.includes("commit"));

});

test("Commit failure discards uncertain connection", async () => {

    const db = makeDatabase({

        failAt: "commit"

    });

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => ({ success: true })

        )

    );

    assert.deepEqual(

        db.events.slice(-3),

        ["commit", "rollback", "destroy"]

    );

    assert.ok(!db.events.includes("release"));

});

test("Rollback failure destroys connection", async () => {

    const db = makeDatabase({

        failAt: "rollback"

    });

    const failure = new Error("Original operation failure");

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {

                throw failure;

            }

        ),

        error => error === failure

    );

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "destroy"]

    );

    assert.ok(!db.events.includes("release"));

});

test("Missing target prevents transaction operation", async () => {

    const db = makeDatabase({

        accounts: [admin]

    });

    let operationCalled = false;

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {

                operationCalled = true;

            }

        ),

        expectStatusError(
            "STATUS_TARGET_UNAVAILABLE",
            404
        )

    );

    assert.equal(operationCalled, false);

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "release"]

    );

});

test("Deadlock is not automatically retried", async () => {

    const db = makeDatabase();

    let calls = 0;

    const failure = Object.assign(

        new Error("Simulated deadlock"),

        { code: "ER_LOCK_DEADLOCK" }

    );

    await assert.rejects(

        () => runStatusTransaction(

            db.pool,

            makeRequest(),

            1,

            async () => {

                calls++;

                throw failure;

            }

        ),

        error => error === failure

    );

    assert.equal(calls, 1);

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "release"]

    );

});