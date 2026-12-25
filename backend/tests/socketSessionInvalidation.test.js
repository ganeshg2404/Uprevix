"use strict";

require("dotenv").config();

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const crypto = require("node:crypto");
const jwt = require("jsonwebtoken");

const { io: connectClient } = require("socket.io-client");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

assert.ok(
    isLocalAdminEnvironment(),
    "Local development only"
);

// Isolated signing key for this test process

process.env.JWT_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_EXPIRES_IN = "1h";

const {
    generateToken,
    verifyToken
} = require("../utils/token");

const { pool } = require("../config/db");

const {
    initializeSocket
} = require("../config/socket");

// ========================================
// FICTIONAL TEST ACCOUNTS
// ========================================

const accounts = new Map();

function resetAccounts() {

    accounts.clear();

    accounts.set(1, {
        id: 1,
        name: "Socket Test User",
        email: "test@example.com",
        role: "user",
        status: "active",
        session_version: 1
    });

    accounts.set(2, {
        id: 2,
        name: "Socket Test Partner",
        email: "partner-a@example.com",
        role: "user",
        status: "active",
        session_version: 1
    });

    accounts.set(6, {
        id: 6,
        name: "Socket Test Admin",
        email: "admin-demo@example.com",
        role: "admin",
        status: "suspended",
        session_version: 1
    });
}

let server;
let socketServer;
let baseURL;
let databaseUnavailable = false;
let queryCount = 0;

const clients = new Set();

const originalExecute = pool.execute;

// ========================================
// MOCK DATABASE
// ========================================

function installMockDatabase() {

    pool.execute = async (sql, params) => {

        queryCount++;

        if (databaseUnavailable) {

            throw new Error(
                "Simulated database unavailable"
            );
        }

        assert.match(sql, /^\s*SELECT\b/i);

        assert.match(sql, /FROM users/i);

        assert.match(sql, /session_version/i);

        assert.equal(params.length, 1);

        const account = accounts.get(
            Number(params[0])
        );

        return [
            account ? [{ ...account }] : [],
            []
        ];
    };
}

// ========================================
// SOCKET CONNECTION HELPERS
// ========================================

function connectSocket(token, options = {}) {

    return new Promise((resolve, reject) => {

        const headers = {
            Origin: options.origin ||
                "http://127.0.0.1:5500"
        };

        if (token !== null) {

            headers.Cookie =
                "uprevix_token=" + token;
        }

        const socket = connectClient(baseURL, {

            autoConnect: false,
            forceNew: true,
            reconnection: false,
            timeout: 3000,
            transports: ["websocket"],
            extraHeaders: headers
        });

        clients.add(socket);

        const timer = setTimeout(() => {

            socket.disconnect();

            reject(
                new Error("Connection timed out")
            );

        }, 5000);

        socket.once("connect", () => {

            clearTimeout(timer);

            resolve(socket);
        });

        socket.once("connect_error", error => {

            clearTimeout(timer);

            socket.disconnect();

            reject(error);
        });

        socket.connect();
    });
}

function waitForDisconnect(socket) {

    return new Promise((resolve, reject) => {

        if (!socket.connected) {

            return resolve();
        }

        const timer = setTimeout(() => {

            socket.off("disconnect", handler);

            reject(
                new Error(
                    "Automatic disconnection timed out"
                )
            );

        }, 7000);

        function handler() {

            clearTimeout(timer);

            resolve();
        }

        socket.once("disconnect", handler);
    });
}

function requestStatus(socket) {

    return new Promise((resolve, reject) => {

        socket.timeout(3000).emit(
            "demo:status",
            (error, result) => {

                if (error) {

                    return reject(error);
                }

                resolve(result);
            }
        );
    });
}

function wait(ms) {

    return new Promise(resolve => {

        setTimeout(resolve, ms);
    });
}

function legacyToken(userId) {

    return jwt.sign(
        {},
        process.env.JWT_SECRET,
        {
            subject: String(userId),
            algorithm: "HS256",
            issuer: "uprevix",
            audience: "uprevix-web",
            expiresIn: "1h"
        }
    );
}

// ========================================
// TEST SETUP
// ========================================

test.before(async () => {

    resetAccounts();

    installMockDatabase();

    server = http.createServer();

    socketServer = initializeSocket(server);

    await new Promise((resolve, reject) => {

        server.once("error", reject);

        server.listen(
            0,
            "127.0.0.1",
            resolve
        );
    });

    baseURL =
        "http://127.0.0.1:" +
        server.address().port;
});

test.beforeEach(() => {

    resetAccounts();

    databaseUnavailable = false;
});

test.afterEach(() => {

    for (const socket of clients) {

        socket.disconnect();
    }

    clients.clear();
});

test.after(async () => {

    for (const socket of clients) {

        socket.disconnect();
    }

    if (socketServer) {

        await new Promise(resolve => {

            socketServer.close(resolve);
        });
    }

    pool.execute = originalExecute;

    await pool.end();
});

// ========================================
// HANDSHAKE TESTS
// ========================================

test("01 - Valid versioned JWT accepted", async () => {

    const token = generateToken(1, 1);

    assert.equal(
        verifyToken(token).sv,
        1
    );

    const socket = await connectSocket(token);

    assert.equal(socket.connected, true);
});

test("02 - Missing JWT rejected", async () => {

    await assert.rejects(
        () => connectSocket(null),
        /Authentication required/
    );
});

test("03 - Invalid JWT rejected", async () => {

    await assert.rejects(
        () => connectSocket("invalid-test-token"),
        /authentication/i
    );
});

test("04 - Legacy JWT rejected", async () => {

    await assert.rejects(
        () => connectSocket(legacyToken(1)),
        /authentication|connection not allowed/i
    );
});

test("05 - Mismatched session version rejected", async () => {

    await assert.rejects(
        () => connectSocket(generateToken(1, 2)),
        /authentication|connection not allowed/i
    );
});

test("06 - Suspended user rejected", async () => {

    accounts.get(1).status = "suspended";

    await assert.rejects(
        () => connectSocket(generateToken(1, 1)),
        /connection not allowed/i
    );
});

test("07 - Suspended admin rejected", async () => {

    await assert.rejects(
        () => connectSocket(generateToken(6, 1)),
        /connection not allowed/i
    );
});

test("08 - Unauthorized origin rejected", async () => {

    await assert.rejects(
        () => connectSocket(
            generateToken(1, 1),
            {
                origin: "https://unauthorized.example.com"
            }
        ),
        /websocket error|connection not allowed/i
    );
});

// ========================================
// EVENT TESTS
// ========================================

test("09 - Valid demo event acknowledged", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const response = await requestStatus(socket);

    assert.equal(response.success, true);

    assert.equal(response.data.connected, true);

    assert.equal(response.data.mode, "local-demo");

    assert.equal(
        Object.hasOwn(
            response.data,
            "session_version"
        ),
        false
    );

    assert.equal(
        Object.hasOwn(
            response.data,
            "sessionVersion"
        ),
        false
    );
});

// ========================================
// AUTOMATIC DISCONNECTION
// ========================================

test("10 - Changed version disconnects idle socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    accounts.get(1).session_version = 2;

    await disconnected;

    assert.equal(socket.connected, false);
});

test("11 - Suspended account disconnects idle socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    accounts.get(1).status = "suspended";

    await disconnected;

    assert.equal(socket.connected, false);
});

test("12 - Old token rejected after restoration", async () => {

    const oldToken = generateToken(1, 1);

    const socket = await connectSocket(oldToken);

    const disconnected = waitForDisconnect(socket);

    accounts.get(1).status = "suspended";

    accounts.get(1).session_version = 2;

    await disconnected;

    accounts.get(1).status = "active";

    await assert.rejects(
        () => connectSocket(oldToken),
        /authentication|connection not allowed/i
    );
});

test("13 - Fresh version accepted after restoration", async () => {

    accounts.get(1).session_version = 2;

    const socket = await connectSocket(
        generateToken(1, 2)
    );

    assert.equal(socket.connected, true);

    const response = await requestStatus(socket);

    assert.equal(response.success, true);
});

test("14 - Unrelated socket remains connected", async () => {

    const first = await connectSocket(
        generateToken(1, 1)
    );

    const second = await connectSocket(
        generateToken(2, 1)
    );

    const disconnected = waitForDisconnect(first);

    accounts.get(1).status = "suspended";

    accounts.get(1).session_version = 2;

    await disconnected;

    assert.equal(first.connected, false);

    assert.equal(second.connected, true);

    const response = await requestStatus(second);

    assert.equal(response.success, true);
});

test("15 - Multiple sockets of invalidated user disconnect", async () => {

    const first = await connectSocket(
        generateToken(1, 1)
    );

    const second = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = Promise.all([
        waitForDisconnect(first),
        waitForDisconnect(second)
    ]);

    accounts.get(1).session_version = 2;

    await disconnected;

    assert.equal(first.connected, false);

    assert.equal(second.connected, false);
});

test("16 - Unchanged account remains connected", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    await wait(4500);

    assert.equal(socket.connected, true);
});

test("17 - Database failure disconnects socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    databaseUnavailable = true;

    await disconnected;

    assert.equal(socket.connected, false);
});

test("18 - Missing account disconnects socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    accounts.delete(1);

    await disconnected;

    assert.equal(socket.connected, false);
});

test("19 - Session recheck timer stops after disconnect", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    accounts.get(1).session_version = 2;

    await disconnected;

    await wait(500);

    const before = queryCount;

    await wait(2500);

    assert.equal(queryCount, before);
});

// COMBINED POST-COMMIT RUNTIME TESTS

const {
    runWithPostCommitInvalidation,
    disconnectStaleSessions
} = require("../utils/socketSessionRegistry");

function committedSuspension(changed = true) {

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

test("20 - Pending transaction preserves live socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    let finish;

    const pending = runWithPostCommitInvalidation(

        () => new Promise(resolve => {
            finish = resolve;
        }),

        () => 2
    );

    try {

        assert.equal(socket.connected, true);

        const response = await requestStatus(socket);

        assert.equal(response.success, true);

        assert.equal(socket.connected, true);

    } finally {

        finish(committedSuspension(false));

        await pending;
    }
});

test("21 - Successful simulated commit disconnects live socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    let directCount = 0;

    const result = await runWithPostCommitInvalidation(

        async () => {

            accounts.get(1).status = "suspended";

            accounts.get(1).session_version = 2;

            return committedSuspension();
        },

        () => 2,

        (userId, version) => {

            directCount = disconnectStaleSessions(
                userId,
                version
            );
        }
    );

    assert.equal(result.changed, true);

    assert.equal(directCount, 1);

    await disconnected;

    assert.equal(socket.connected, false);
});

test("22 - Failed transaction preserves valid live socket", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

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

    assert.equal(socket.connected, true);

    assert.equal(
        accounts.get(1).session_version,
        1
    );

    const response = await requestStatus(socket);

    assert.equal(response.success, true);
});

test("23 - Direct hook preserves unrelated user socket", async () => {

    const first = await connectSocket(
        generateToken(1, 1)
    );

    const second = await connectSocket(
        generateToken(2, 1)
    );

    const disconnected = waitForDisconnect(first);

    let directCount = 0;

    await runWithPostCommitInvalidation(

        async () => {

            accounts.get(1).status = "suspended";

            accounts.get(1).session_version = 2;

            return committedSuspension();
        },

        () => 2,

        (userId, version) => {

            directCount = disconnectStaleSessions(
                userId,
                version
            );
        }
    );

    assert.equal(directCount, 1);

    await disconnected;

    assert.equal(first.connected, false);

    assert.equal(second.connected, true);

    const response = await requestStatus(second);

    assert.equal(response.success, true);
});

test("24 - Direct hook disconnects multiple stale sockets", async () => {

    const first = await connectSocket(
        generateToken(1, 1)
    );

    const second = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = Promise.all([
        waitForDisconnect(first),
        waitForDisconnect(second)
    ]);

    let directCount = 0;

    await runWithPostCommitInvalidation(

        async () => {

            accounts.get(1).status = "suspended";

            accounts.get(1).session_version = 2;

            return committedSuspension();
        },

        () => 2,

        (userId, version) => {

            directCount = disconnectStaleSessions(
                userId,
                version
            );
        }
    );

    assert.equal(directCount, 2);

    await disconnected;

    assert.equal(first.connected, false);

    assert.equal(second.connected, false);
});

test("25 - Restoration rejects old JWT and accepts fresh JWT", async () => {

    const oldToken = generateToken(1, 1);

    const socket = await connectSocket(oldToken);

    const disconnected = waitForDisconnect(socket);

    await runWithPostCommitInvalidation(

        async () => {

            accounts.get(1).status = "suspended";

            accounts.get(1).session_version = 2;

            return committedSuspension();
        },

        () => 2
    );

    await disconnected;

    accounts.get(1).status = "active";

    await assert.rejects(
        () => connectSocket(oldToken)
    );

    const fresh = await connectSocket(
        generateToken(1, 2)
    );

    assert.equal(fresh.connected, true);

    const response = await requestStatus(fresh);

    assert.equal(response.success, true);
});

test("26 - Delayed invalidation preserves fresh session", async () => {

    accounts.get(1).session_version = 2;

    const fresh = await connectSocket(
        generateToken(1, 2)
    );

    assert.equal(
        disconnectStaleSessions(1, 2),
        0
    );

    assert.equal(fresh.connected, true);

    const response = await requestStatus(fresh);

    assert.equal(response.success, true);
});

test("27 - Repeated suspension does not trigger hook", async () => {

    let calls = 0;

    const result = await runWithPostCommitInvalidation(

        async () => committedSuspension(false),

        () => 2,

        () => {
            calls++;
        }
    );

    assert.equal(result.changed, false);

    assert.equal(calls, 0);
});

test("28 - Polling disconnects socket if direct hook fails", async () => {

    const socket = await connectSocket(
        generateToken(1, 1)
    );

    const disconnected = waitForDisconnect(socket);

    const result = await runWithPostCommitInvalidation(

        async () => {

            accounts.get(1).status = "suspended";

            accounts.get(1).session_version = 2;

            return committedSuspension();
        },

        () => 2,

        () => {

            throw new Error("Simulated hook failure");
        }
    );

    assert.equal(result.changed, true);

    await disconnected;

    assert.equal(socket.connected, false);
});
