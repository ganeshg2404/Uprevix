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
    validateSuspensionInput,
    createSuspensionResult,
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
    status: "active",
    session_version: 1

};

function makeRequest(user = admin) {

    return {

        user: { ...user },

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {}

    };

}

function makeInput(overrides = {}) {

    return {

        userId: 1,
        action: "suspend",
        reason: "test_moderation",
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
                        account => account.id === params[0]
                    ).map(
                        account => ({ ...account })
                    )

                ];

            }

            if (sql.startsWith("UPDATE users")) {

                events.push("update");

                assert.ok(sql.includes("WHERE id = ?"));

                assert.ok(sql.includes("AND email = ?"));

                assert.ok(sql.includes("AND role = ?"));

                assert.ok(sql.includes("AND status = ?"));

                assert.deepEqual(params, [

                    "suspended",
                    target.id,
                    target.email,
                    "user",
                    "active",
                    accounts.find(
                        row => row.id === target.id
                    ).session_version

                ]);

                if (options.failUpdate) {

                    throw new Error(
                        "Simulated update failure"
                    );

                }

                if (
                    options.affectedRows !== undefined
                ) {

                    return [{
                        affectedRows: options.affectedRows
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
                        account => account.id === params[0]
                    ).map(
                        account => ({ ...account })
                    )

                ];

            }

            throw new Error("Unexpected SQL query");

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

            moderationRecords =
                moderationSnapshot.map(row => [...row]);

            if (snapshot) {

                accounts = snapshot.map(
                    account => ({ ...account })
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

    const pool = {

        async getConnection() {

            events.push("acquire");

            return connection;

        }

    };

    return {

        pool,

        events,

        getModerationRecords() {
            return moderationRecords.map(row => [...row]);
        },

        getAccounts() {

            return accounts.map(
                account => ({ ...account })
            );

        }

    };

}

// ========================================
// INPUT VALIDATION
// ========================================

test("Valid suspension input accepted", () => {

    const result = validateSuspensionInput(
        makeInput()
    );

    assert.deepEqual(result, makeInput());

    assert.ok(Object.isFrozen(result));

});

const invalidInputs = [

    null,
    undefined,
    [],
    {},
    makeInput({ userId: 0 }),
    makeInput({ userId: "1" }),
    makeInput({ userId: -1 }),
    makeInput({ userId: 4294967296 }),
    makeInput({ action: "restore" }),
    makeInput({ action: "delete" }),
    makeInput({ reason: "unknown" }),
    makeInput({ reason: "review_completed" }),
    makeInput({ confirm: false }),
    makeInput({ confirm: "true" }),
    makeInput({ role: "admin" }),
    makeInput({ status: "deleted" })

];

invalidInputs.forEach((input, index) => {

    test("Invalid suspension input " + index, () => {

        assert.throws(

            () => validateSuspensionInput(input),

            expectError(
                "STATUS_INVALID_INPUT",
                400
            )

        );

    });

});

// ========================================
// SAFE RESPONSE TESTS
// ========================================

test("Changed suspension response", () => {

    assert.deepEqual(

        createSuspensionResult(1, true),

        {

            userId: 1,
            action: "suspend",
            previousStatus: "active",
            status: "suspended",
            changed: true

        }

    );

});

test("Unchanged suspension response", () => {

    assert.deepEqual(

        createSuspensionResult(1, false),

        {

            userId: 1,
            action: "suspend",
            previousStatus: "suspended",
            status: "suspended",
            changed: false

        }

    );

});

test("Invalid response arguments rejected", () => {

    assert.throws(

        () => createSuspensionResult("1", true),

        TypeError

    );

    assert.throws(

        () => createSuspensionResult(1, "true"),

        TypeError

    );

});

// ========================================
// SUCCESSFUL SUSPENSION
// ========================================

test("Active fictional user suspended", async () => {

    const db = makeDatabase();

    const result = await suspendUser(

        db.pool,
        makeRequest(),
        makeInput()

    );

    assert.equal(result.status, "suspended");

    assert.equal(result.previousStatus, "active");

    assert.equal(result.changed, true);

    assert.equal(

        db.getAccounts().find(
            account => account.id === 1
        ).status,

        "suspended"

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

test("Admin account remains unchanged", async () => {

    const db = makeDatabase();

    await suspendUser(

        db.pool,
        makeRequest(),
        makeInput()

    );

    assert.deepEqual(

        db.getAccounts().find(
            account => account.id === 100
        ),

        admin

    );

});

test("Unrelated accounts remain unchanged", async () => {

    const unrelated = {

        id: 2,
        email: DEMO_USER_EMAILS[1],
        role: "user",
        status: "active"

    };

    const db = makeDatabase({

        accounts: [
            admin,
            target,
            unrelated
        ]

    });

    await suspendUser(

        db.pool,
        makeRequest(),
        makeInput()

    );

    assert.deepEqual(

        db.getAccounts().find(
            account => account.id === 2
        ),

        unrelated

    );

});

test("Private fields excluded from response", async () => {

    const db = makeDatabase({

        accounts: [

            admin,

            {
                ...target,
                password_hash: "fictional-private-value"
            }

        ]

    });

    const result = await suspendUser(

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

    assert.ok(!Object.hasOwn(result, "email"));

    assert.ok(!Object.hasOwn(result, "reason"));

});

// ========================================
// IDEMPOTENCY
// ========================================

test("Already suspended user causes no update", async () => {

    const db = makeDatabase({

        accounts: [

            admin,

            {
                ...target,
                status: "suspended"
            }

        ]

    });

    const result = await suspendUser(

        db.pool,
        makeRequest(),
        makeInput()

    );

    assert.equal(result.changed, false);

    assert.equal(result.status, "suspended");

    assert.ok(!db.events.includes("update"));

    assert.ok(db.events.includes("commit"));

});

test("Repeated suspension updates only once", async () => {

    const db = makeDatabase();

    const first = await suspendUser(

        db.pool,
        makeRequest(),
        makeInput()

    );

    const second = await suspendUser(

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
// AUTHORIZATION TESTS
// ========================================

test("Normal user cannot suspend accounts", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => suspendUser(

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

test("Suspended admin cannot suspend accounts", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => suspendUser(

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

test("Admin cannot suspend own account", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => suspendUser(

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

test("Cross-site suspension rejected", async () => {

    const db = makeDatabase();

    const req = makeRequest();

    req.headers["sec-fetch-site"] = "cross-site";

    await assert.rejects(

        () => suspendUser(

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

test("Invalid input never acquires connection", async () => {

    const db = makeDatabase();

    await assert.rejects(

        () => suspendUser(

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

    test("Unavailable target " + index, async () => {

        const db = makeDatabase({

            accounts: account

                ? [admin, account]

                : [admin]

        });

        await assert.rejects(

            () => suspendUser(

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

test("Database admin status rechecked", async () => {

    const db = makeDatabase({

        accounts: [

            {
                ...admin,
                status: "suspended"
            },

            target

        ]

    });

    await assert.rejects(

        () => suspendUser(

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

for (const affectedRows of [

    0, 2, null, "1"

]) {

    test("Invalid affectedRows: " + affectedRows, async () => {

        const db = makeDatabase({
            affectedRows
        });

        const before = db.getAccounts();

        await assert.rejects(

            () => suspendUser(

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

    [{ ...target, status: "active" }],

    [{ ...target, id: 999, status: "suspended" }],

    [{ ...target, role: "admin", status: "suspended" }],

    [{
        ...target,
        email: "unknown@example.com",
        status: "suspended"
    }],

    [
        { ...target, status: "suspended" },
        { ...target, status: "suspended" }
    ]

];

invalidVerificationRows.forEach((rows, index) => {

    test("Invalid post-update result " + index, async () => {

        const db = makeDatabase({

            verificationRows: rows

        });

        const before = db.getAccounts();

        await assert.rejects(

            () => suspendUser(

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

            () => suspendUser(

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

// ATOMIC MODERATION INTEGRATION TESTS

test("Successful action records once", async () => {
    const db = makeDatabase();
    const result = await suspendUser(
        db.pool, makeRequest(), makeInput()
    );
    assert.equal(result.changed, true);
    assert.equal(db.getModerationRecords().length, 1);
    assert.ok(db.events.indexOf("moderation") <
        db.events.indexOf("commit"));
});

test("Repeated action does not duplicate records", async () => {
    const db = makeDatabase();
    await suspendUser(
        db.pool, makeRequest(), makeInput()
    );
    const second = await suspendUser(
        db.pool, makeRequest(), makeInput()
    );
    assert.equal(second.changed, false);
    assert.equal(db.getModerationRecords().length, 1);
});

test("Moderation insertion failure rolls back status", async () => {
    const db = makeDatabase({ failModeration: true });
    const before = db.getAccounts();
    await assert.rejects(
        suspendUser(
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
        suspendUser(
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
        suspendUser(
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
        suspendUser(
            db.pool, makeRequest(), makeInput()
        )
    );
    assert.equal(db.getModerationRecords().length, 0);
    assert.ok(!db.events.includes("moderation"));
});


// SESSION INVALIDATION REGRESSION

test("Suspension increments session version exactly once", async () => {

    const db = makeDatabase();

    await suspendUser(
        db.pool, makeRequest(), makeInput()
    );

    assert.equal(
        db.getAccounts().find(
            row => row.id === target.id
        ).session_version,
        2
    );

    const repeated = await suspendUser(
        db.pool, makeRequest(), makeInput()
    );

    assert.equal(repeated.changed, false);

    assert.equal(
        db.getAccounts().find(
            row => row.id === target.id
        ).session_version,
        2
    );

    assert.equal(db.getModerationRecords().length, 1);
});

for (const options of [
    { failModeration: true },
    { moderationAffectedRows: 0 },
    { failVerification: true },
    { failUpdate: true },
    { failCommit: true }
]) {

    test(
        "Session rollback: " + Object.keys(options)[0],
        async () => {

            const db = makeDatabase(options);

            const before = db.getAccounts();

            await assert.rejects(
                () => suspendUser(
                    db.pool,
                    makeRequest(),
                    makeInput()
                )
            );

            assert.deepEqual(
                db.getAccounts(),
                before
            );

            assert.equal(
                db.getModerationRecords().length,
                0
            );
        }
    );
}

for (const version of [
    0,
    null,
    "1",
    4294967295
]) {

    test(
        "Invalid session version rejected: " +
            String(version),
        async () => {

            const db = makeDatabase({
                accounts: [
                    admin,
                    {
                        ...target,
                        session_version: version
                    }
                ]
            });

            const before = db.getAccounts();

            await assert.rejects(
                () => suspendUser(
                    db.pool,
                    makeRequest(),
                    makeInput()
                ),
                expectError(
                    "STATUS_SESSION_VERSION_INVALID",
                    500
                )
            );

            assert.deepEqual(
                db.getAccounts(),
                before
            );

            assert.ok(
                !db.events.includes("update")
            );

            assert.equal(
                db.getModerationRecords().length,
                0
            );
        }
    );
}

test("Incorrect post-update version causes rollback", async () => {

    const db = makeDatabase({
        verificationRows: [{
            ...target,
            status: "suspended",
            session_version: 1
        }]
    });

    const before = db.getAccounts();

    await assert.rejects(
        () => suspendUser(
            db.pool,
            makeRequest(),
            makeInput()
        ),
        expectError(
            "STATUS_VERIFICATION_FAILED",
            500
        )
    );

    assert.deepEqual(db.getAccounts(), before);

    assert.equal(
        db.getModerationRecords().length,
        0
    );
});
