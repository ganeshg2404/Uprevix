require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    createNotification
} = require("../utils/notificationHelpers");

function mockDatabase(options = {}) {

    const inserts = [];

    const users = [
        {
            id: 1,
            email: "test@example.com",
            role: "user",
            status: "active"
        },
        {
            id: 2,
            email: "partner-a@example.com",
            role: "user",
            status: "active"
        }
    ];

    const settings = {
        exchange_notifications: 1,
        session_notifications: 1,
        session_reminders: 1,
        message_notifications: 1,
        system_notifications: 1,
        ...options.settings
    };

    const db = {

        async execute(sql, params) {

            if (sql.includes("FROM users")) {

                const user = users.find(
                    item => item.id === params[0]
                );

                if (!user) {
                    return [[]];
                }

                if (
                    options.inactiveUser === user.id
                ) {
                    return [[{
                        ...user,
                        status: "suspended"
                    }]];
                }

                return [[user]];
            }

            if (
                sql.includes("FROM blocked_users") &&
                sql.includes("FROM hidden_users")
            ) {

                assert.deepEqual(
                    params,
                    [1, 2, 2, 1, 1, 2, 2, 1]
                );

                assert.match(
                    sql,
                    /user_id = \? AND blocked_user_id = \?/
                );

                assert.match(
                    sql,
                    /user_id = \? AND hidden_user_id = \?/
                );

                const pairs = [
                    [params[0], params[1]],
                    [params[2], params[3]]
                ];

                const hiddenPairs = [
                    [params[4], params[5]],
                    [params[6], params[7]]
                ];

                const matches = (records, pairs) =>
                    records.some(record =>
                        pairs.some(pair =>
                            pair[0] === record[0] &&
                            pair[1] === record[1]
                        )
                    );

                return [[{
                    is_blocked: Number(
                        matches(
                            options.blocked || [],
                            pairs
                        )
                    ),
                    is_hidden: Number(
                        matches(
                            options.hidden || [],
                            hiddenPairs
                        )
                    )
                }]];
            }

            if (sql.includes("FROM user_settings")) {

                if (options.missingSettings) {
                    return [[]];
                }

                return [[settings]];
            }

            if (
                sql.includes("INSERT INTO notifications")
            ) {

                inserts.push(params);

                return [{
                    affectedRows: 1,
                    insertId: 1
                }];
            }

            throw new Error("Unexpected SQL query");
        }
    };

    return { db, inserts };
}

const notification = {

    userId: 1,
    actorId: 2,
    category: "exchange",
    title: "Demo notification",
    message: "Demo notification message"
};

test("01 - Local demo environment", () => {

    assert.equal(
        process.env.NODE_ENV,
        "development"
    );

    assert.ok(
        ["localhost", "127.0.0.1"]
            .includes(process.env.DB_HOST)
    );

    assert.equal(
        process.env.DB_NAME,
        "uprevix"
    );
});

async function expectSuppressed(options, changes = {}) {

    const { db, inserts } =
        mockDatabase(options);

    const result = await createNotification(
        {
            ...notification,
            ...changes
        },
        db
    );

    assert.equal(result, null);
    assert.equal(inserts.length, 0);
}

test("02 - Normal notification allowed", async () => {

    const { db, inserts } = mockDatabase();

    const result = await createNotification(
        notification,
        db
    );

    assert.equal(result?.success, true);
    assert.equal(inserts.length, 1);
});

test("03 - Recipient blocks actor", async () => {

    await expectSuppressed({
        blocked: [[1, 2]]
    });
});

test("04 - Actor blocks recipient", async () => {

    await expectSuppressed({
        blocked: [[2, 1]]
    });
});

test("05 - Recipient hides actor", async () => {

    await expectSuppressed({
        hidden: [[1, 2]]
    });
});

test("06 - Actor hides recipient", async () => {

    await expectSuppressed({
        hidden: [[2, 1]]
    });
});

test("07 - Exchange notifications disabled", async () => {

    await expectSuppressed({
        settings: {
            exchange_notifications: 0
        }
    });
});

test("08 - Session notifications disabled", async () => {

    await expectSuppressed(
        {
            settings: {
                session_notifications: 0
            }
        },
        {
            category: "session"
        }
    );
});

test("09 - Message notifications disabled", async () => {

    await expectSuppressed(
        {
            settings: {
                message_notifications: 0
            }
        },
        {
            category: "message"
        }
    );
});

test("10 - System notifications disabled", async () => {

    await expectSuppressed(
        {
            settings: {
                system_notifications: 0
            }
        },
        {
            category: "system",
            actorId: null
        }
    );
});

test("11 - Session reminders disabled", async () => {

    await expectSuppressed(
        {
            settings: {
                session_reminders: 0
            }
        },
        {
            category: "session",
            isReminder: true
        }
    );
});

test("12 - Missing notification settings", async () => {

    await expectSuppressed({
        missingSettings: true
    });
});

test("13 - Inactive recipient", async () => {

    await expectSuppressed({
        inactiveUser: 1
    });
});

test("14 - Inactive actor", async () => {

    await expectSuppressed({
        inactiveUser: 2
    });
});

test("15 - Missing actor", async () => {

    await expectSuppressed(
        {},
        {
            actorId: null
        }
    );
});

test("16 - Self notification rejected", async () => {

    await expectSuppressed(
        {},
        {
            actorId: 1
        }
    );
});

test("17 - Private message text not stored", async () => {

    const { db, inserts } = mockDatabase();

    const result = await createNotification(
        {
            ...notification,
            category: "message",
            title: "Private title",
            message: "Private fictional chat text"
        },
        db
    );

    assert.equal(result?.success, true);
    assert.equal(inserts.length, 1);

    assert.equal(
        inserts[0][2],
        "New message"
    );

    assert.equal(
        inserts[0][3],
        "You have a new message from your exchange partner."
    );
});

test("18 - System notification without actor", async () => {

    const { db, inserts } = mockDatabase();

    const result = await createNotification(
        {
            ...notification,
            category: "system",
            actorId: null
        },
        db
    );

    assert.equal(result?.success, true);
    assert.equal(inserts.length, 1);
});

test.after(async () => {

    await pool.end();
});