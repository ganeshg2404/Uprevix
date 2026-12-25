"use strict";

require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const http = require("node:http");
const mysql = require("mysql2/promise");
const express = require("express");
const cookieParser = require("cookie-parser");

const {
    io: connectClient
} = require("socket.io-client");

// Isolated JWT signing key.
// Original .env remains unchanged.

process.env.JWT_SECRET =
    crypto.randomBytes(64).toString("hex");

process.env.JWT_EXPIRES_IN = "1h";

const { pool } = require("../config/db");

const {
    generateToken,
    verifyToken
} = require("../utils/token");

const {
    initializeSocket
} = require("../config/socket");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

const {
    suspendUser,
    restoreUser
} = require("../services/adminUserStatusService");

const TEST_DB = "uprevix_session_test";

const originalExecute = pool.execute;

const clients = new Set();

let testPool;
let socketServer;
let server;
let baseURL;
let checks = 0;

function pass(message) {

    checks++;

    console.log("PASS: " + message);
}

function hash(value) {

    return crypto.createHash("sha256")
        .update(value)
        .digest("hex");
}

// ========================================
// ORIGINAL DATABASE VERIFICATION
// ========================================

async function verifyOriginal() {

    const baseline = JSON.parse(
        fs.readFileSync(
            "../database/session-invalidation-baseline.json",
            "utf8"
        )
    );

    assert.equal(baseline.database, "uprevix");

    assert.equal(
        Object.keys(baseline.files).length,
        21
    );

    for (const [file, expected] of
        Object.entries(baseline.files)) {

        assert.equal(
            hash(fs.readFileSync(file)),
            expected,
            "File changed: " + file
        );
    }

    const snapshot = await runAdminUserRead(
        pool,
        async connection => {

            const [database] = await connection.query(
                "SELECT DATABASE() AS name"
            );

            assert.equal(
                database[0].name,
                "uprevix"
            );

            const [tables] = await connection.query(
                "SELECT TABLE_NAME FROM information_schema.TABLES " +
                "WHERE TABLE_SCHEMA = DATABASE() " +
                "AND TABLE_TYPE = 'BASE TABLE'"
            );

            assert.equal(tables.length, 15);

            const result = {};

            for (const row of tables) {

                const table = row.TABLE_NAME;

                assert.match(table, /^[a-z_]+$/);

                const [records] =
                    await connection.query(
                        "SELECT * FROM " + table
                    );

                const [schema] =
                    await connection.query(
                        "SHOW CREATE TABLE " + table
                    );

                result[table] = {

                    count: records.length,

                    content: hash(
                        JSON.stringify(
                            records.map(
                                row => JSON.stringify(row)
                            ).sort()
                        )
                    ),

                    schema: hash(
                        schema[0]["Create Table"]
                    )
                };
            }

            return result;
        }
    );

    assert.deepEqual(snapshot, baseline.tables);

    console.log(
        "PASS: 21 original file fingerprints unchanged"
    );

    console.log(
        "PASS: 15 original table fingerprints unchanged"
    );
}

// ========================================
// ISOLATED CONNECTION GUARD
// ========================================

async function getIsolatedConnection() {

    const connection =
        await testPool.getConnection();

    try {

        const [rows] = await connection.query(
            "SELECT DATABASE() AS name"
        );

        assert.equal(rows[0].name, TEST_DB);

        return connection;

    } catch (error) {

        connection.destroy();

        throw error;
    }
}

const isolatedPool = {

    getConnection: getIsolatedConnection
};

// ========================================
// DATABASE STATE VERIFICATION
// ========================================

async function verifyState(
    userId,
    status,
    version,
    recordCount
) {

    const connection =
        await getIsolatedConnection();

    try {

        const [users] = await connection.execute(
            "SELECT status, session_version " +
            "FROM users WHERE id = ?",
            [userId]
        );

        assert.equal(users.length, 1);

        assert.equal(users[0].status, status);

        assert.equal(
            users[0].session_version,
            version
        );

        const [records] = await connection.query(
            "SELECT action, target_user_id, admin_id " +
            "FROM moderation_actions ORDER BY id"
        );

        assert.equal(
            records.length,
            recordCount
        );

        return records;

    } finally {

        connection.release();
    }
}

// ========================================
// REAL SOCKET CONNECTION
// ========================================

function connectSocket(token) {

    return new Promise((resolve, reject) => {

        const socket = connectClient(baseURL, {

            autoConnect: false,

            forceNew: true,

            reconnection: false,

            timeout: 3000,

            transports: ["websocket"],

            extraHeaders: {

                Origin: "http://127.0.0.1:5500",

                Cookie: "uprevix_token=" + token
            }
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
                new Error("Disconnection timed out")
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

// ========================================
// REAL HTTP AUTHENTICATION
// ========================================

async function checkHTTP(token, expectedStatus) {

    const response = await fetch(
        baseURL + "/test-auth",
        {
            headers: {

                Cookie: "uprevix_token=" + token
            },

            signal: AbortSignal.timeout(5000)
        }
    );

    assert.equal(
        response.status,
        expectedStatus
    );

    const body = await response.json();

    assert.equal(
        body.success,
        expectedStatus === 200
    );

    if (expectedStatus === 200) {

        assert.equal(
            Object.hasOwn(
                body.data,
                "session_version"
            ),
            false
        );
    }

    return body;
}

// ========================================
// MAIN INTEGRATION TEST
// ========================================

async function main() {

    assert.ok(isLocalAdminEnvironment());

    assert.equal(process.env.DB_NAME, "uprevix");

    assert.equal(
        process.env.DB_USER,
        "uprevix_app"
    );

    assert.ok(
        ["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        )
    );

    await verifyOriginal();

    testPool = mysql.createPool({

        host: process.env.DB_HOST,

        port: Number(process.env.DB_PORT || 3306),

        user: process.env.DB_USER,

        password: process.env.DB_PASSWORD,

        database: TEST_DB,

        connectionLimit: 6,

        waitForConnections: true,

        connectTimeout: 10000,

        timezone: "Z",

        charset: "utf8mb4",

        serverPublicKey: fs.readFileSync(
            path.join(
                __dirname,
                "../config/mysql-public-key.pem"
            ),
            "utf8"
        )
    });

    const connection =
        await getIsolatedConnection();

    let admin;
    let target;
    let partnerId;

    try {

        const [accounts] = await connection.query(
            "SELECT id, email, role, status, " +
            "session_version FROM users ORDER BY id"
        );

        assert.equal(accounts.length, 2);

        admin = accounts.find(
            row => row.role === "admin"
        );

        target = accounts.find(
            row => row.role === "user"
        );

        assert.ok(admin);
        assert.ok(target);

        assert.equal(
            admin.email,
            "admin-demo@example.com"
        );

        assert.equal(admin.status, "active");

        assert.equal(admin.session_version, 1);

        assert.ok(
            DEMO_USER_EMAILS.includes(target.email)
        );

        await verifyState(
            target.id,
            "active",
            4,
            6
        );

        pass("01 - Phase E.3.1 starting state");

        const partnerEmail = DEMO_USER_EMAILS.find(
            email => email !== target.email
        );

        assert.ok(partnerEmail);

        const [partner] = await connection.execute(
            "INSERT INTO users " +
            "(name, email, password_hash, role, status, session_version) " +
            "VALUES (?, ?, ?, ?, ?, ?)",
            [
                "Isolated Socket Partner",
                partnerEmail,
                "ISOLATED_TEST_LOGIN_DISABLED",
                "user",
                "active",
                1
            ]
        );

        partnerId = partner.insertId;

        pass("02 - Unrelated fictional partner created");

    } finally {

        connection.release();
    }

    // Redirect only authentication SELECT queries
    // to the actual isolated MySQL database.
    // No simulated database responses.

    pool.execute = async (sql, params) => {

        assert.match(sql, /^\s*SELECT\b/i);

        assert.match(sql, /FROM\s+users\b/i);

        assert.match(sql, /session_version/i);

        assert.ok(Array.isArray(params));

        assert.equal(params.length, 1);

        const connection =
            await getIsolatedConnection();

        try {

            return await connection.execute(
                sql,
                params
            );

        } finally {

            connection.release();
        }
    };

    const app = express();

    app.use(cookieParser());

    app.get(
        "/test-auth",
        requireAuth,
        (req, res) => {

            res.json({

                success: true,

                data: req.user
            });
        }
    );

    server = http.createServer(app);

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

    pass("03 - Isolated loopback server started");

    const oldToken = generateToken(
        target.id,
        4
    );

    const partnerToken = generateToken(
        partnerId,
        1
    );

    assert.equal(
        verifyToken(oldToken).sv,
        4
    );

    await checkHTTP(oldToken, 200);

    pass("04 - Original version 4 JWT accepted by HTTP");

    const first = await connectSocket(oldToken);

    const second = await connectSocket(oldToken);

    const partner = await connectSocket(partnerToken);

    assert.ok(first.connected);

    assert.ok(second.connected);

    assert.ok(partner.connected);

    pass("05 - Three actual live sockets connected");

    const initialStatus = await requestStatus(first);

    assert.equal(initialStatus.success, true);

    assert.equal(
        initialStatus.data.connected,
        true
    );

    pass("06 - Live authenticated socket event accepted");

    const req = {

        user: {
            ...admin
        },

        socket: {
            remoteAddress: "127.0.0.1"
        },

        headers: {

            origin: "http://localhost:5000",

            "sec-fetch-site": "same-origin"
        }
    };

    const disconnected = Promise.all([
        waitForDisconnect(first),
        waitForDisconnect(second)
    ]);

    // Attach rejection handler immediately.

    disconnected.catch(() => {});

    const suspended = await suspendUser(
        isolatedPool,
        req,
        {
            userId: target.id,
            action: "suspend",
            reason: "test_moderation",
            confirm: true
        }
    );

    assert.equal(suspended.changed, true);

    let records = await verifyState(
        target.id,
        "suspended",
        5,
        7
    );

    assert.equal(records[6].action, "suspend");

    assert.equal(
        records[6].target_user_id,
        target.id
    );

    pass("07 - Actual suspension commit and version increment");

    await disconnected;

    assert.equal(first.connected, false);

    assert.equal(second.connected, false);

    pass("08 - Both stale live sockets disconnected");

    assert.equal(partner.connected, true);

    const partnerStatus =
        await requestStatus(partner);

    assert.equal(partnerStatus.success, true);

    pass("09 - Unrelated partner remains connected");

    await checkHTTP(oldToken, 401);

    pass("10 - Suspended account HTTP request rejected");

    await assert.rejects(
        () => connectSocket(oldToken),
        /Connection not allowed/i
    );

    await assert.rejects(
        () => connectSocket(
            generateToken(target.id, 5)
        ),
        /Connection not allowed/i
    );

    pass("11 - Suspended account socket reconnections rejected");

    const restored = await restoreUser(
        isolatedPool,
        req,
        {
            userId: target.id,
            action: "restore",
            reason: "review_completed",
            confirm: true
        }
    );

    assert.equal(restored.changed, true);

    records = await verifyState(
        target.id,
        "active",
        5,
        8
    );

    assert.equal(records[7].action, "restore");

    pass("12 - Restoration committed without version reset");

    await checkHTTP(oldToken, 401);

    pass("13 - Old JWT rejected by HTTP after restoration");

    await assert.rejects(
        () => connectSocket(oldToken),
        /Connection not allowed/i
    );

    pass("14 - Old JWT rejected by socket after restoration");

    const freshToken = generateToken(
        target.id,
        5
    );

    const freshHTTP = await checkHTTP(
        freshToken,
        200
    );

    assert.equal(
        freshHTTP.data.id,
        target.id
    );

    pass("15 - Fresh version 5 JWT accepted by HTTP");

    const fresh = await connectSocket(freshToken);

    assert.equal(fresh.connected, true);

    const freshStatus = await requestStatus(fresh);

    assert.equal(freshStatus.success, true);

    pass("16 - Fresh JWT and socket event accepted");

    await new Promise(
        resolve => setTimeout(resolve, 2500)
    );

    assert.equal(fresh.connected, true);

    assert.equal(partner.connected, true);

    pass("17 - Fresh and unrelated sockets survive revalidation");

    const [users] = await testPool.query(
        "SELECT id, role, status, session_version " +
        "FROM users ORDER BY id"
    );

    assert.equal(users.length, 3);

    const finalAdmin = users.find(
        row => row.id === admin.id
    );

    const finalPartner = users.find(
        row => row.id === partnerId
    );

    assert.equal(finalAdmin.status, "active");

    assert.equal(finalAdmin.session_version, 1);

    assert.equal(finalPartner.status, "active");

    assert.equal(finalPartner.session_version, 1);

    pass("18 - Unrelated accounts remain unchanged");

    console.log("==============================");

    console.log(
        checks + " LIVE INTEGRATION CHECKS PASSED"
    );

    console.log("ISOLATED USERS: 3");

    console.log("ISOLATED MODERATION RECORDS: 8");

    console.log("TARGET STATUS: ACTIVE");

    console.log("TARGET SESSION VERSION: 5");

    console.log("==============================");
}

// ========================================
// RESOURCE CLEANUP
// ========================================

async function run() {

    try {

        await main();

    } finally {

        try {

            for (const socket of clients) {

                socket.disconnect();
            }

            clients.clear();

            if (socketServer) {

                await new Promise(resolve => {

                    socketServer.close(resolve);
                });

            } else if (server?.listening) {

                await new Promise(resolve => {

                    server.close(resolve);
                });
            }

        } finally {

            pool.execute = originalExecute;

            try {

                await verifyOriginal();

            } finally {

                try {

                    if (testPool) {

                        await testPool.end();
                    }

                } finally {

                    await pool.end();
                }
            }
        }
    }

    console.log("PHASE E.3.2 PASSED");

    console.log("SOCKETS AND DATABASE POOLS CLOSED");
}

run().catch(error => {

    console.error(
        "FAILED:",
        error.code || error.name,
        error.message
    );

    process.exitCode = 1;
});