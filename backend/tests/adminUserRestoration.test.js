"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    AdminStatusTransactionError
} = require("../utils/adminUserStatusTransaction");

const {
    validateRestorationInput,
    createRestorationResult,
    restoreUser,
    suspendUser
} = require("../services/adminUserStatusService");

// ========================================
// FICTIONAL ACCOUNT FIXTURES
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
    status: "suspended",
    session_version: 1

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

function makeInput(overrides = {}) {

    return {

        userId: 1,
        action: "restore",
        reason: "review_completed",
        confirm: true,

        ...overrides

    };

}

function expectError(code, statusCode) {

    return error =>

        error instanceof AdminStatusTransactionError &&

        error.code === code &&

        error.statusCode === statusCode;

}

// ========================================
// ISOLATED MOCK DATABASE
// ========================================

function makeDatabase(options = {}) {

    const events = [];

    let accounts = (
        options.accounts || [admin, target]
    ).map(account => ({ ...account }));

    let snapshot = null;

    let moderationRecords = [];
    let moderationSnapshot = [];

    const connection = {

        async query(sql) {

            events.push("isolation");

            assert.equal(

                sql,

                "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"

            );

            return [[]];

        },

        async beginTransaction() {

            events.push("begin");

            moderationSnapshot =
                moderationRecords.map(row => [...row]);

            snapshot = accounts.map(
                account => ({ ...account })
            );

        },

        async execute(sql, params) {

            if (
                sql.startsWith(
                    "SELECT session_version FROM users"
                )
            ) {
                return [
                    accounts.filter(
                        row => row.id === params[0]
                    ).map(row => ({
                        session_version: row.session_version
                    }))
                ];
            }

            if (sql.includes("FOR UPDATE")) {

                events.push("lock:" + params[0]);

                return [

                    accounts.filter(
                        row => row.id === params[0]
                    ).map(
                        row => ({ ...row })
                    )

                ];

            }

            if (sql.startsWith("UPDATE users")) {

                events.push("update");

                assert.ok(sql.includes("WHERE id = ?"));

                assert.ok(sql.includes("AND email = ?"));

                assert.ok(sql.includes("AND role = ?"));

                assert.ok(sql.includes("AND status = ?"));

                assert.equal(
                    params.length,
                    params[0] === "suspended" ? 6 : 5
                );

                assert.equal(params[1], target.id);

                assert.equal(params[2], target.email);

                assert.equal(params[3], "user");

                assert.ok(

                    (
                        params[0] === "active" &&
                        params[4] === "suspended"
                    ) ||

                    (
                        params[0] === "suspended" &&
                        params[4] === "active"
                    )

                );

                if (options.failUpdate) {

                    throw new Error(
                        "Simulated update failure"
                    );

                }

                if (
                    options.affectedRows !== undefined
                ) {

                    return [{

                        affectedRows:
                            options.affectedRows

                    }];

                }

                const account = accounts.find(

                    row =>

                        row.id === params[1] &&

                        row.email === params[2] &&

                        row.role === params[3] &&

                        row.status === params[4]

                );

                if (!account) {

                    return [{ affectedRows: 0 }];

                }

                if (params[0] === "suspended") {

                    assert.ok(
                        sql.includes(
                            "session_version = session_version + 1"
                        )
                    );

                    assert.ok(
                        sql.includes(
                            "AND session_version = ?"
                        )
                    );

                    assert.equal(
                        params[5],
                        account.session_version
                    );

                    account.session_version += 1;
                }

                account.status = params[0];

                return [{ affectedRows: 1 }];

            }

            if (
                sql.startsWith(
                    "INSERT INTO moderation_actions"
                )
            ) {

                events.push("moderation");

                assert.equal(params.length, 6);
                assert.equal(params[0], admin.id);
                assert.equal(params[1], target.id);

                assert.equal(
                    (sql.match(/\?/g) || []).length,
                    6
                );

                const expected = params[2] === "suspend"
                    ? [
                        "active",
                        "suspended",
                        "test_moderation"
                    ]
                    : [
                        "suspended",
                        "active",
                        "review_completed"
                    ];

                assert.ok(
                    ["suspend", "restore"].includes(params[2])
                );

                assert.deepEqual(
                    params.slice(3),
                    expected
                );

                const account = accounts.find(
                    row => row.id === params[1]
                );

                assert.equal(
                    account.status,
                    params[4]
                );

                if (options.failModeration) {
                    throw new Error(
                        "Simulated moderation failure"
                    );
                }

                if (
                    options.moderationAffectedRows !== undefined
                ) {
                    return [{
                        affectedRows:
                            options.moderationAffectedRows
                    }];
                }

                moderationRecords.push([...params]);

                return [{ affectedRows: 1 }];
            }

            if (sql.startsWith("SELECT id")) {

                events.push("verify");

                if (options.failVerification) {

                    throw new Error(
                        "Simulated verification failure"
                    );

                }

                if (
                    options.verificationRows !== undefined
                ) {

                    return [
                        options.verificationRows
                    ];

                }

                return [

                    accounts.filter(
                        row => row.id === params[0]
                    ).map(
                        row => ({ ...row })
                    )

                ];

            }

            throw new Error("Unexpected SQL");

        },

        async commit() {

            events.push("commit");

            if (options.failCommit) {

                throw new Error(
                    "Simulated commit failure"
                );

            }

            snapshot = null;

        },

        async rollback() {

            events.push("rollback");

            if (options.failRollback) {

                throw new Error(
                    "Simulated rollback failure"
                );

            }

            moderationRecords =
                moderationSnapshot.map(row => [...row]);

            if (snapshot) {

                accounts = snapshot.map(
                    row => ({ ...row })
                );

            }

            snapshot = null;

        },

        release() {

            events.push("release");

        },

        destroy() {

            events.push("destroy");

        }

    };

    return {

        events,

        pool: {

            async getConnection() {

                events.push("acquire");

                return connection;

            }

        },

        getModerationRecords() {
            return moderationRecords.map(row => [...row]);
        },

        getAccounts() {

            return accounts.map(
                row => ({ ...row })
            );

        }

    };

}

// ========================================
// INPUT VALIDATION
// ========================================

test("Valid restoration input accepted", () => {

    const input = makeInput();

    const result = validateRestorationInput(input);

    assert.deepEqual(result, input);

    assert.ok(Object.isFrozen(result));

});

const invalidInputs = [

    null,
    undefined,
    [],
    {},
    makeInput({ userId: 0 }),
    makeInput({ userId: -1 }),
    makeInput({ userId: "1" }),
    makeInput({ userId: 1.5 }),
    makeInput({ userId: 4294967296 }),
    makeInput({ action: "suspend" }),
    makeInput({ action: "delete" }),
    makeInput({ reason: "unknown" }),
    makeInput({ reason: "" }),
    makeInput({ confirm: false }),
    makeInput({ confirm: "true" }),
    makeInput({ role: "admin" })

];

invalidInputs.forEach((input, index) => {

    test("Invalid restoration input " + index, () => {

        assert.throws(

            () => validateRestorationInput(input),

            expectError(
                "STATUS_INVALID_INPUT",
                400
            )

        );

    });

});

// ========================================
// RESPONSE CONTRACT
// ========================================

test("Changed restoration response", () => {

    assert.deepEqual(

        createRestorationResult(1, true),

        {

            userId: 1,
            action: "restore",
            previousStatus: "suspended",
            status: "active",
            changed: true

        }

    );

});

test("Unchanged restoration response", () => {

    assert.deepEqual(

        createRestorationResult(1, false),

        {

            userId: 1,
            action: "restore",
            previousStatus: "active",
            status: "active",
            changed: false

        }

    );

});

test("Invalid response arguments rejected", () => {

    assert.throws(

        () => createRestorationResult("1", true),

        TypeError

    );

    assert.throws(

        () => createRestorationResult(1, "true"),

        TypeError

    );

});

// ========================================
// SUCCESSFUL RESTORATION
// ========================================

test("Suspended fictional user restored", async () => {

    const db = makeDatabase();

    const result = await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.equal(result.status, "active");

    assert.equal(result.previousStatus, "suspended");

    assert.equal(result.changed, true);

    assert.equal(

        db.getAccounts().find(
            row => row.id === 1
        ).status,

        "active"

    );

    assert.deepEqual(db.events, [

        "acquire",
        "isolation",
        "begin",
        "lock:1",
        "lock:100",
        "update",
        "verify",
        "moderation",
        "commit",
        "release"

    ]);

});

test("Admin account unchanged", async () => {

    const db = makeDatabase();

    await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.deepEqual(

        db.getAccounts().find(
            row => row.id === 100
        ),

        admin

    );

});

test("Unrelated account unchanged", async () => {

    const unrelated = {

        id: 2,

        email: DEMO_USER_EMAILS[1],

        role: "user",

        status: "suspended"

    };

    const db = makeDatabase({

        accounts: [admin, target, unrelated]

    });

    await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.deepEqual(

        db.getAccounts().find(
            row => row.id === 2
        ),

        unrelated

    );

});

test("Private fields excluded", async () => {

    const db = makeDatabase({

        accounts: [

            admin,

            {

                ...target,

                password_hash: "fictional-private-value"

            }

        ]

    });

    const result = await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.deepEqual(

        Object.keys(result).sort(),

        [

            "userId",
            "action",
            "previousStatus",
            "status",
            "changed"

        ].sort()

    );

    assert.ok(

        !JSON.stringify(result).includes(
            "fictional-private-value"
        )

    );

});

// ========================================
// IDEMPOTENCY
// ========================================

test("Already active user causes no update", async () => {

    const db = makeDatabase({

        accounts: [

            admin,

            { ...target, status: "active" }

        ]

    });

    const result = await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.equal(result.changed, false);

    assert.ok(!db.events.includes("update"));

    assert.ok(db.events.includes("commit"));

});

test("Repeated restoration updates once", async () => {

    const db = makeDatabase();

    const first = await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    const second = await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.equal(first.changed, true);

    assert.equal(second.changed, false);

    assert.equal(

        db.events.filter(
            event => event === "update"
        ).length,

        1

    );

});

// ========================================
// AUTHORIZATION
// ========================================

test("Anonymous restoration rejected", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest(null),

            makeInput()

        ),

        expectError(
            "STATUS_AUTH_REQUIRED",
            401
        )

    );

    assert.equal(db.events.length, 0);

});

test("Normal user restoration rejected", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest(target),

            makeInput()

        ),

        expectError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

    assert.equal(db.events.length, 0);

});

test("Suspended admin restoration rejected", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest({

                ...admin,

                status: "suspended"

            }),

            makeInput()

        ),

        expectError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

    assert.equal(db.events.length, 0);

});

test("Admin self-restoration rejected", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest(),

            makeInput({ userId: 100 })

        ),

        expectError(
            "STATUS_SELF_MODIFICATION",
            403
        )

    );

    assert.equal(db.events.length, 0);

});

test("Cross-site restoration rejected", async () => {

    const db = makeDatabase();

    const req = makeRequest();

    req.headers["sec-fetch-site"] = "cross-site";

    await assert.rejects(

        () => restoreUser(

            db.pool,

            req,

            makeInput()

        ),

        expectError(
            "STATUS_ACCESS_DENIED",
            403
        )

    );

    assert.equal(db.events.length, 0);

});

test("Invalid confirmation prevents connection", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest(),

            makeInput({ confirm: false })

        ),

        expectError(
            "STATUS_INVALID_INPUT",
            400
        )

    );

    assert.equal(db.events.length, 0);

});

// ========================================
// TARGET ELIGIBILITY
// ========================================

const unavailableTargets = [

    null,

    { ...target, status: "deleted" },

    { ...target, status: null },

    { ...target, role: "admin" },

    { ...target, role: null },

    { ...target, email: "unknown@example.com" }

];

unavailableTargets.forEach((account, index) => {

    test("Unavailable restoration target " + index, async () => {

        const db = makeDatabase({

            accounts: account

                ? [admin, account]

                : [admin]

        });

        await assert.rejects(

            () => restoreUser(

                db.pool,

                makeRequest(),

                makeInput()

            ),

            expectError(
                "STATUS_TARGET_UNAVAILABLE",
                404
            )

        );

        assert.ok(!db.events.includes("update"));

        assert.deepEqual(

            db.events.slice(-2),

            ["rollback", "release"]

        );

    });

});

test("Locked admin authorization rechecked", async () => {

    const db = makeDatabase({

        accounts: [

            { ...admin, status: "suspended" },

            target

        ]

    });

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest(),

            makeInput()

        ),

        expectError(
            "STATUS_ADMIN_RECHECK_FAILED",
            403
        )

    );

    assert.ok(!db.events.includes("update"));

});

// ========================================
// UPDATE CONFLICTS
// ========================================

for (const affectedRows of [0, 2, null, "1"]) {

    test("Invalid affectedRows: " + affectedRows, async () => {

        const db = makeDatabase({

            affectedRows

        });

        const before = db.getAccounts();

        await assert.rejects(

            () => restoreUser(

                db.pool,

                makeRequest(),

                makeInput()

            ),

            expectError(
                "STATUS_UPDATE_CONFLICT",
                409
            )

        );

        assert.deepEqual(

            db.getAccounts(),

            before

        );

        assert.deepEqual(

            db.events.slice(-2),

            ["rollback", "release"]

        );

    });

}

// ========================================
// POST-UPDATE VERIFICATION
// ========================================

const invalidVerificationRows = [

    [],

    [null],

    [{ ...target, status: "suspended" }],

    [{ ...target, id: 999, status: "active" }],

    [{ ...target, role: "admin", status: "active" }],

    [{

        ...target,

        email: "unknown@example.com",

        status: "active"

    }],

    [

        { ...target, status: "active" },

        { ...target, status: "active" }

    ]

];

invalidVerificationRows.forEach((rows, index) => {

    test("Invalid verification result " + index, async () => {

        const db = makeDatabase({

            verificationRows: rows

        });

        const before = db.getAccounts();

        await assert.rejects(

            () => restoreUser(

                db.pool,

                makeRequest(),

                makeInput()

            ),

            expectError(
                "STATUS_VERIFICATION_FAILED",
                500
            )

        );

        assert.deepEqual(

            db.getAccounts(),

            before

        );

        assert.ok(!db.events.includes("commit"));

    });

});

// ========================================
// DATABASE FAILURE TESTS
// ========================================

for (const option of [

    "failUpdate",

    "failVerification",

    "failCommit"

]) {

    test("Database failure: " + option, async () => {

        const db = makeDatabase({

            [option]: true

        });

        const before = db.getAccounts();

        await assert.rejects(

            () => restoreUser(

                db.pool,

                makeRequest(),

                makeInput()

            )

        );

        assert.deepEqual(

            db.getAccounts(),

            before

        );

        assert.ok(db.events.includes("rollback"));

        assert.equal(

            db.events.at(-1),

            option === "failCommit"

                ? "destroy"

                : "release"

        );

    });

}

test("Rollback failure destroys connection", async () => {

    const db = makeDatabase({

        failUpdate: true,

        failRollback: true

    });

    await assert.rejects(

        () => restoreUser(

            db.pool,

            makeRequest(),

            makeInput()

        ),

        /Simulated update failure/

    );

    assert.deepEqual(

        db.events.slice(-2),

        ["rollback", "destroy"]

    );

});

// ========================================
// SUSPENSION AND RESTORATION REGRESSION
// ========================================

test("Previous suspension service preserved", () => {

    assert.equal(typeof suspendUser, "function");

});

test("Complete suspend and restore lifecycle", async () => {

    const db = makeDatabase({

        accounts: [

            admin,

            { ...target, status: "active" }

        ]

    });

    const before = db.getAccounts();

    const suspended = await suspendUser(

        db.pool,

        makeRequest(),

        {

            userId: 1,

            action: "suspend",

            reason: "test_moderation",

            confirm: true

        }

    );

    assert.equal(suspended.status, "suspended");

    assert.equal(suspended.changed, true);

    const restored = await restoreUser(

        db.pool,

        makeRequest(),

        makeInput()

    );

    assert.equal(restored.status, "active");

    assert.equal(restored.changed, true);

    assert.deepEqual(
        db.getAccounts(),
        before.map(row =>
            row.id === target.id
                ? {
                    ...row,
                    session_version:
                        row.session_version + 1
                }
                : row
        )
    );

    assert.equal(

        db.events.filter(
            event => event === "update"
        ).length,

        2

    );

});

// ATOMIC MODERATION INTEGRATION TESTS

test("Successful action records once", async () => {
    const db = makeDatabase();
    const result = await restoreUser(
        db.pool, makeRequest(), makeInput()
    );
    assert.equal(result.changed, true);
    assert.equal(db.getModerationRecords().length, 1);
    assert.ok(db.events.indexOf("moderation") <
        db.events.indexOf("commit"));
});

test("Repeated action does not duplicate records", async () => {
    const db = makeDatabase();
    await restoreUser(
        db.pool, makeRequest(), makeInput()
    );
    const second = await restoreUser(
        db.pool, makeRequest(), makeInput()
    );
    assert.equal(second.changed, false);
    assert.equal(db.getModerationRecords().length, 1);
});

test("Moderation insertion failure rolls back status", async () => {
    const db = makeDatabase({ failModeration: true });
    const before = db.getAccounts();
    await assert.rejects(
        restoreUser(
            db.pool, makeRequest(), makeInput()
        ),
        /Simulated moderation failure/
    );
    assert.deepEqual(db.getAccounts(), before);
    assert.equal(db.getModerationRecords().length, 0);
    assert.ok(!db.events.includes("commit"));
    assert.deepEqual(db.events.slice(-2), ["rollback", "release"]);
});

test("Invalid moderation affectedRows rolls back status", async () => {
    const db = makeDatabase({ moderationAffectedRows: 0 });
    const before = db.getAccounts();
    await assert.rejects(
        restoreUser(
            db.pool, makeRequest(), makeInput()
        ),
        { code: "MODERATION_RECORD_FAILED" }
    );
    assert.deepEqual(db.getAccounts(), before);
    assert.equal(db.getModerationRecords().length, 0);
    assert.ok(db.events.includes("rollback"));
});

test("Commit failure rolls back status and record", async () => {
    const db = makeDatabase({ failCommit: true });
    const before = db.getAccounts();
    await assert.rejects(
        restoreUser(
            db.pool, makeRequest(), makeInput()
        )
    );
    assert.deepEqual(db.getAccounts(), before);
    assert.equal(db.getModerationRecords().length, 0);
    assert.ok(db.events.includes("moderation"));
    assert.ok(db.events.includes("rollback"));
    assert.equal(db.events.at(-1), "destroy");
});

test("Failed status update creates no record", async () => {
    const db = makeDatabase({ failUpdate: true });
    await assert.rejects(
        restoreUser(
            db.pool, makeRequest(), makeInput()
        )
    );
    assert.equal(db.getModerationRecords().length, 0);
    assert.ok(!db.events.includes("moderation"));
});


// SESSION VERSION RESTORATION REGRESSION

test("Restoration preserves incremented session version", async () => {

    const db = makeDatabase({
        accounts: [
            admin,
            {
                ...target,
                session_version: 2
            }
        ]
    });

    const restored = await restoreUser(
        db.pool, makeRequest(), makeInput()
    );

    assert.equal(restored.changed, true);

    assert.equal(
        db.getAccounts().find(
            row => row.id === target.id
        ).session_version,
        2
    );

    const repeated = await restoreUser(
        db.pool, makeRequest(), makeInput()
    );

    assert.equal(repeated.changed, false);

    assert.equal(
        db.getAccounts().find(
            row => row.id === target.id
        ).session_version,
        2
    );

    assert.equal(
        db.getModerationRecords().length,
        1
    );
});

test("Second suspension increments version again", async () => {

    const db = makeDatabase({
        accounts: [
            admin,
            {
                ...target,
                status: "active"
            }
        ]
    });

    const suspendInput = {
        userId: target.id,
        action: "suspend",
        reason: "test_moderation",
        confirm: true
    };

    await suspendUser(
        db.pool, makeRequest(), suspendInput
    );

    await restoreUser(
        db.pool, makeRequest(), makeInput()
    );

    await suspendUser(
        db.pool, makeRequest(), suspendInput
    );

    const account = db.getAccounts().find(
        row => row.id === target.id
    );

    assert.equal(account.status, "suspended");
    assert.equal(account.session_version, 3);

    assert.equal(
        db.getModerationRecords().length,
        3
    );
});

test("Failed restoration preserves previous version", async () => {

    const db = makeDatabase({
        failModeration: true,
        accounts: [
            admin,
            {
                ...target,
                session_version: 2
            }
        ]
    });

    const before = db.getAccounts();

    await assert.rejects(
        () => restoreUser(
            db.pool,
            makeRequest(),
            makeInput()
        )
    );

    assert.deepEqual(db.getAccounts(), before);

    assert.equal(
        db.getModerationRecords().length,
        0
    );
});
