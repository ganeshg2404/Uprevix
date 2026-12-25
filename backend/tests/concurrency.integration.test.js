require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    beginWriteTransaction,
    lockParticipants,
    areLockedParticipantsEligible
} = require("../utils/transactionHelpers");

const {
    isLocalSettingsEnvironment
} = require("../utils/settingsHelpers");

const delay = ms =>
    new Promise(resolve => setTimeout(resolve, ms));

let firstId;
let secondId;

test.before(async () => {

    assert.equal(
        isLocalSettingsEnvironment(),
        true,
        "Local demo database required"
    );

    const [users] = await pool.execute(
        `SELECT id, email
         FROM users
         WHERE email IN (?, ?)
         AND role = 'user'
         AND status = 'active'
         ORDER BY id`,
        [
            "test@example.com",
            "partner-a@example.com"
        ]
    );

    assert.equal(users.length, 2);

    firstId = Number(users[0].id);
    secondId = Number(users[1].id);
});

test("01 - Local demo participants available", () => {

    assert.ok(firstId > 0);
    assert.ok(secondId > firstId);
});

test("02 - Actual MySQL participant locking", async () => {

    const connection = await pool.getConnection();

    try {

        await beginWriteTransaction(connection);

        const participants = await lockParticipants(
            connection,
            firstId,
            secondId
        );

        assert.equal(participants.length, 2);

        assert.equal(
            areLockedParticipantsEligible(participants),
            true
        );

        await connection.commit();

    } finally {

        await connection.rollback().catch(() => {});
        connection.release();
    }
});

test("03 - Reverse input preserves lock order", async () => {

    const connection = await pool.getConnection();

    try {

        await beginWriteTransaction(connection);

        const participants = await lockParticipants(
            connection,
            secondId,
            firstId
        );

        assert.deepEqual(
            participants.map(user => Number(user.id)),
            [firstId, secondId]
        );

    } finally {

        await connection.rollback().catch(() => {});
        connection.release();
    }
});

async function verifyConcurrentLock(releaseMethod) {

    let first;
    let second;
    let pending;
    let acquired = false;

    try {

        first = await pool.getConnection();
        second = await pool.getConnection();

        await beginWriteTransaction(first);
        await beginWriteTransaction(second);

        await lockParticipants(
            first,
            firstId,
            secondId
        );

        pending = lockParticipants(
            second,
            secondId,
            firstId
        ).then(
            participants => {
                acquired = true;
                return { participants };
            },
            error => ({ error })
        );

        await delay(300);

        assert.equal(
            acquired,
            false,
            "Second transaction must wait"
        );

        await first[releaseMethod]();

        const result = await pending;

        if (result.error) {
            throw result.error;
        }

        assert.equal(acquired, true);

        assert.equal(
            areLockedParticipantsEligible(
                result.participants
            ),
            true
        );

        await second.commit();

    } finally {

        if (first) {
            await first.rollback().catch(() => {});
        }

        if (pending) {
            await pending;
        }

        if (second) {
            await second.rollback().catch(() => {});
            second.release();
        }

        if (first) {
            first.release();
        }
    }
}

test("04 - Second transaction waits until commit", async () => {

    await verifyConcurrentLock("commit");
});

test("05 - Rollback releases participant locks", async () => {

    await verifyConcurrentLock("rollback");
});

test.after(async () => {

    await pool.end();
});