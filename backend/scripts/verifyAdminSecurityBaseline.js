"use strict";

require("dotenv").config();

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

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

async function main() {

    assert.ok(isLocalAdminEnvironment());

    assert.equal(
        process.env.NODE_ENV,
        "development"
    );

    pass("01 - Local development environment");

    assert.equal(
        process.env.DB_NAME,
        "uprevix"
    );

    assert.ok(
        ["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        )
    );

    pass("02 - Local database configuration");

    assert.equal(
        process.env.DB_USER,
        "uprevix_app"
    );

    pass("03 - Non-root application database account");

    assert.ok(
        typeof process.env.JWT_SECRET === "string" &&
        process.env.JWT_SECRET.length >= 64
    );

    pass("04 - JWT secret minimum length");

    const requiredFiles = [

        "config/db.js",
        "config/socket.js",

        "controllers/adminController.js",
        "controllers/adminUserController.js",
        "controllers/adminUserStatusController.js",

        "middleware/authMiddleware.js",
        "middleware/requireAdmin.js",
        "middleware/adminSecurity.js",
        "middleware/adminUserStatusValidation.js",

        "routes/adminRoutes.js",

        "services/adminUserStatusService.js",
        "services/moderationActionService.js",

        "utils/adminHelpers.js",
        "utils/adminUserStatusHelpers.js",
        "utils/adminUserStatusTransaction.js",
        "utils/socketSessionRegistry.js",
        "utils/token.js",

        "sockets/socketAuth.js",
        "sockets/messageSocket.js"
    ];

    const sourceFingerprints = {};

    for (const file of requiredFiles) {

        assert.ok(
            fs.existsSync(file),
            "Missing file: " + file
        );

        sourceFingerprints[file] =
            hash(fs.readFileSync(file));
    }

    pass("05 - All 19 required security files present");

    const baseline = JSON.parse(
        fs.readFileSync(
            "../database/session-invalidation-baseline.json",
            "utf8"
        )
    );

    assert.equal(
        baseline.database,
        "uprevix"
    );

    assert.equal(
        Object.keys(baseline.files).length,
        21
    );

    for (const [file, expected] of
        Object.entries(baseline.files)) {

        assert.equal(
            hash(fs.readFileSync(file)),
            expected,
            "Unexpected source change: " + file
        );
    }

    pass("06 - Previous 21 source fingerprints unchanged");

    await runAdminUserRead(
        pool,
        async connection => {

            const [database] =
                await connection.query(
                    "SELECT DATABASE() AS name"
                );

            assert.equal(
                database[0].name,
                "uprevix"
            );

            pass("07 - Original database identity");

            const [identity] =
                await connection.query(
                    "SELECT CURRENT_USER() AS account"
                );

            assert.equal(
                identity[0].account,
                "uprevix_app@localhost"
            );

            pass("08 - Database account identity");

            const [grants] =
                await connection.query(
                    "SHOW GRANTS"
                );

            const grantText = grants
                .map(row => Object.values(row)[0])
                .join("\n");

            assert.doesNotMatch(
                grantText,
                /ALL PRIVILEGES|WITH GRANT OPTION/i
            );

            assert.doesNotMatch(
                grantText,
                /uprevix_session_test/i
            );

            assert.doesNotMatch(
                grantText,
                /\b(CREATE|ALTER|DROP|SUPER|FILE)\b/i
            );

            pass("09 - No obvious elevated or temporary grants");

            const [tables] =
                await connection.query(
                    "SELECT TABLE_NAME " +
                    "FROM information_schema.TABLES " +
                    "WHERE TABLE_SCHEMA = DATABASE() " +
                    "AND TABLE_TYPE = 'BASE TABLE'"
                );

            assert.equal(tables.length, 15);

            const snapshot = {};

            for (const row of tables) {

                const table = row.TABLE_NAME;

                assert.match(
                    table,
                    /^[a-z_]+$/
                );

                const [records] =
                    await connection.query(
                        "SELECT * FROM " + table
                    );

                const [schema] =
                    await connection.query(
                        "SHOW CREATE TABLE " + table
                    );

                snapshot[table] = {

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

            assert.deepEqual(
                snapshot,
                baseline.tables
            );

            pass("10 - All 15 original table fingerprints unchanged");

            const [accounts] =
                await connection.query(
                    "SELECT id, email, role, status, " +
                    "session_version FROM users ORDER BY id"
                );

            assert.equal(accounts.length, 6);

            const admins = accounts.filter(
                row => row.role === "admin"
            );

            assert.equal(admins.length, 1);

            assert.equal(
                admins[0].email,
                "admin-demo@example.com"
            );

            assert.equal(
                admins[0].status,
                "suspended"
            );

            pass("11 - Original administrator remains suspended");

            const users = accounts.filter(
                row => row.role === "user"
            );

            assert.equal(users.length, 5);

            assert.ok(
                users.every(
                    row => row.status === "active"
                )
            );

            pass("12 - Five original users preserved");

            assert.ok(
                accounts.every(
                    row => row.session_version === 1
                )
            );

            pass("13 - Original session versions preserved");

            const [moderation] =
                await connection.query(
                    "SELECT COUNT(*) AS total " +
                    "FROM moderation_actions"
                );

            assert.equal(
                Number(moderation[0].total),
                0
            );

            pass("14 - Zero original moderation records");
        }
    );

    const testFiles = fs.readdirSync("tests")
        .filter(file => file.endsWith(".test.js"))
        .sort();

    assert.ok(testFiles.length > 0);

    console.log("\nAVAILABLE TEST SUITES:");

    for (const file of testFiles) {

        console.log(" - " + file);
    }

    pass("15 - Existing test inventory collected");

    const report = {

        stage: "76.5.11-A",

        createdAt: new Date().toISOString(),

        database: "uprevix",

        securityFiles: sourceFingerprints,

        previousBaselineHash: hash(
            fs.readFileSync(
                "../database/session-invalidation-baseline.json"
            )
        ),

        testFiles,

        checks
    };

    const reportPath = path.join(
        __dirname,
        "../../database/admin-security-baseline.json"
    );

    fs.writeFileSync(
        reportPath,
        JSON.stringify(report, null, 2),
        {
            flag: "wx",
            mode: 0o600
        }
    );

    pass("16 - Security baseline saved");

    console.log("==============================");

    console.log(
        checks + " SECURITY BASELINE CHECKS PASSED"
    );

    console.log(
        "SECURITY SOURCE FILES: " +
        requiredFiles.length
    );

    console.log(
        "AVAILABLE TEST SUITES: " +
        testFiles.length
    );

    console.log("ORIGINAL TABLES: 15");

    console.log("ORIGINAL USERS: 6");

    console.log("ORIGINAL MODERATION RECORDS: 0");

    console.log("==============================");
}

async function run() {

    try {

        await main();

    } finally {

        await pool.end();
    }

    console.log("PHASE A BASELINE PASSED");

    console.log("DATABASE POOL CLOSED");
}

run().catch(error => {

    console.error(
        "FAILED:",
        error.code || error.name,
        error.message
    );

    process.exitCode = 1;
});