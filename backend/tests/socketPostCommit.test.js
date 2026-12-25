"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const {
    registerSessionSocket,
    disconnectStaleSessions,
    runWithPostCommitInvalidation
} = require("../utils/socketSessionRegistry");

function makeSocket() {

    const socket = new EventEmitter();

    socket.connected = true;
    socket.disconnectCount = 0;

    socket.disconnect = function (force) {

        assert.equal(force, true);

        this.connected = false;
        this.disconnectCount++;

        this.emit("disconnect");
    };

    return socket;
}

function suspension(changed = true) {

    return {
        userId: 1,
        action: "suspend",
        previousStatus: changed
            ? "active"
            : "suspended",
        status: "suspended",
        changed
    };
}

test("01 - Registered stale socket disconnected", () => {

    const socket = makeSocket();

    registerSessionSocket(101, 1, socket);

    assert.equal(
        disconnectStaleSessions(101, 2),
        1
    );

    assert.equal(socket.connected, false);
});

test("02 - Multiple stale sockets disconnected", () => {

    const first = makeSocket();
    const second = makeSocket();

    registerSessionSocket(102, 1, first);
    registerSessionSocket(102, 1, second);

    assert.equal(
        disconnectStaleSessions(102, 2),
        2
    );

    assert.equal(first.connected, false);
    assert.equal(second.connected, false);
});

test("03 - Unrelated user remains connected", () => {

    const first = makeSocket();
    const second = makeSocket();

    registerSessionSocket(103, 1, first);
    registerSessionSocket(104, 1, second);

    disconnectStaleSessions(103, 2);

    assert.equal(first.connected, false);
    assert.equal(second.connected, true);

    second.disconnect(true);
});

test("04 - Fresh version preserved", () => {

    const oldSocket = makeSocket();
    const freshSocket = makeSocket();

    registerSessionSocket(105, 1, oldSocket);
    registerSessionSocket(105, 2, freshSocket);

    assert.equal(
        disconnectStaleSessions(105, 2),
        1
    );

    assert.equal(oldSocket.connected, false);
    assert.equal(freshSocket.connected, true);

    freshSocket.disconnect(true);
});

test("05 - Newer version preserved", () => {

    const socket = makeSocket();

    registerSessionSocket(106, 3, socket);

    assert.equal(
        disconnectStaleSessions(106, 2),
        0
    );

    assert.equal(socket.connected, true);

    socket.disconnect(true);
});

test("06 - Disconnected socket removed from registry", () => {

    const socket = makeSocket();

    registerSessionSocket(107, 1, socket);

    socket.disconnect(true);

    assert.equal(
        disconnectStaleSessions(107, 2),
        0
    );

    assert.equal(socket.disconnectCount, 1);
});

test("07 - Missing user safely ignored", () => {

    assert.equal(
        disconnectStaleSessions(108, 2),
        0
    );
});

test("08 - Invalid session identity rejected", () => {

    assert.throws(
        () => registerSessionSocket(
            0, 1, makeSocket()
        )
    );

    assert.throws(
        () => disconnectStaleSessions(1, 0)
    );

    assert.throws(
        () => disconnectStaleSessions(1, "2")
    );
});

test("09 - Invalidation happens after transaction resolves", async () => {

    const events = [];

    const result =
        await runWithPostCommitInvalidation(

            async () => {

                events.push("transaction");
                events.push("commit");

                return suspension();
            },

            () => 2,

            (userId, version) => {

                assert.equal(userId, 1);
                assert.equal(version, 2);

                events.push("invalidate");
            }
        );

    assert.deepEqual(events, [
        "transaction",
        "commit",
        "invalidate"
    ]);

    assert.deepEqual(result, suspension());
});

test("10 - Pending transaction does not disconnect", async () => {

    let finish;

    let invalidated = false;

    const pending = runWithPostCommitInvalidation(

        () => new Promise(resolve => {

            finish = resolve;
        }),

        () => 2,

        () => {

            invalidated = true;
        }
    );

    assert.equal(invalidated, false);

    finish(suspension());

    await pending;

    assert.equal(invalidated, true);
});

test("11 - Failed transaction does not invalidate", async () => {

    let invalidated = false;

    await assert.rejects(

        () => runWithPostCommitInvalidation(

            async () => {

                throw new Error("Simulated rollback");
            },

            () => 2,

            () => {

                invalidated = true;
            }
        ),

        /Simulated rollback/
    );

    assert.equal(invalidated, false);
});

test("12 - Idempotent suspension does not invalidate again", async () => {

    let invalidated = false;

    const result =
        await runWithPostCommitInvalidation(

            async () => suspension(false),

            () => 2,

            () => {

                invalidated = true;
            }
        );

    assert.equal(result.changed, false);
    assert.equal(invalidated, false);
});

test("13 - Restoration does not invalidate", async () => {

    let invalidated = false;

    const result =
        await runWithPostCommitInvalidation(

            async () => ({
                userId: 1,
                action: "restore",
                status: "active",
                changed: true
            }),

            () => 2,

            () => {

                invalidated = true;
            }
        );

    assert.equal(result.action, "restore");
    assert.equal(invalidated, false);
});

test("14 - Hook failure preserves committed result", async () => {

    const result =
        await runWithPostCommitInvalidation(

            async () => suspension(),

            () => 2,

            () => {

                throw new Error("Simulated hook failure");
            }
        );

    assert.deepEqual(result, suspension());
});

test("15 - Session version not exposed in response", async () => {

    const result =
        await runWithPostCommitInvalidation(

            async () => suspension(),

            () => 2,

            () => {}
        );

    assert.equal(
        Object.hasOwn(result, "session_version"),
        false
    );

    assert.equal(
        Object.hasOwn(result, "sessionVersion"),
        false
    );
});