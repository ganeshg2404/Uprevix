"use strict";

require("dotenv").config();

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const {
    spawnSync
} = require("node:child_process");

const { pool } = require("../config/db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    runAdminUserRead
} = require("../controllers/adminUserController");

// ========================================
// CONFIGURATION
// ========================================

const mode = process.argv[2];

const baselineFile = path.join(
    os.tmpdir(),
    "uprevix-moderation-migration-baseline.json"
);

const originalTables = [

    "users",
    "profiles",
    "skills",
    "user_skills",
    "saved_skills",
    "exchange_requests",
    "sessions",
    "conversations",
    "messages",
    "notifications",
    "user_settings",
    "blocked_users",
    "hidden_users",
    "reports"

];

const suites = [

    "adminUserFinal.test.js",
    "adminUserRegression.test.js",
    "adminUserFailure.test.js",
    "adminUserIndependent.test.js",
    "adminUserHttp.test.js",
    "adminUserSecurity.test.js",
    "adminUserRoutes.test.js",
    "adminUserController.test.js",
    "adminUserDetails.test.js",
    "adminUserFilters.test.js",
    "adminUserService.test.js",
    "adminUserValidation.test.js",
    "adminUser.test.js",
    "admin.test.js",
    "adminStatistics.test.js",
    "adminStatisticsService.test.js",
    "adminSkillsExchangeStatistics.test.js",
    "adminSessionStatistics.test.js",
    "adminReportStatistics.test.js",
    "adminStatisticsController.test.js",
    "adminStatisticsRoutes.test.js",
    "adminStatisticsHttp.test.js",
    "adminStatisticsIndependent.test.js",
    "adminStatisticsFailure.test.js",
    "adminUserStatus.test.js",
    "adminUserStatusValidation.test.js",
    "adminUserStatusTransaction.test.js",
    "adminUserSuspension.test.js",
    "adminUserRestoration.test.js"

];

const sourceFiles = [

    "app.js",
    "routes/adminRoutes.js",
    "controllers/adminController.js",
    "controllers/adminUserController.js",
    "services/adminStatisticsService.js",
    "services/adminUserService.js",
    "middleware/adminSecurity.js",
    "middleware/authMiddleware.js",
    "middleware/requireAdmin.js",
    "middleware/adminUserValidation.js",
    "utils/adminHelpers.js",
    "utils/adminUserHelpers.js",
    "utils/adminStatisticsHelpers.js",
    "controllers/adminUserStatusController.js",
    "services/adminUserStatusService.js",
    "middleware/adminUserStatusValidation.js",
    "utils/adminUserStatusHelpers.js",
    "tests/adminUserStatus.integration.test.js",
    "utils/adminUserStatusTransaction.js",
    "services/moderationActionService.js",
    "tests/moderationAction.test.js",
    "../database/migration_076_5_7.sql",
    "scripts/verifyModerationMigration.js",

    ...suites.map(file => "tests/" + file)

];

let passed = 0;

function check(label, condition) {

    assert.ok(condition, label);

    passed++;

    console.log(
        "TEST " + passed +
        " - " + label + ": PASS"
    );

}

function hash(value) {

    return crypto
        .createHash("sha256")
        .update(value)
        .digest("hex");

}

// ========================================
// SOURCE FILE FINGERPRINTS
// ========================================

function fileSnapshot() {

    const result = {};

    for (const file of sourceFiles) {

        result[file] = hash(
            fs.readFileSync(file)
        );

    }

    return result;

}

// ========================================
// DATABASE CONTENT AND SCHEMA SNAPSHOT
// ========================================

async function databaseSnapshot() {

    return runAdminUserRead(

        pool,

        async connection => {

            const result = {};

            for (const table of originalTables) {

                const [rows] =
                    await connection.query(
                        "SELECT * FROM " + table
                    );

                const [schema] =
                    await connection.query(
                        "SHOW CREATE TABLE " + table
                    );

                const definition =
                    schema[0]["Create Table"];

                assert.equal(
                    typeof definition,
                    "string"
                );

                result[table] = {

                    count: rows.length,

                    contentHash: hash(

                        JSON.stringify(

                            rows.map(
                                row => JSON.stringify(row)
                            ).sort()

                        )

                    ),

                    schemaHash: hash(definition)

                };

            }

            return result;

        }

    );

}

// ========================================
// DATABASE INVENTORY
// ========================================

async function getTables() {

    const [rows] = await pool.query(

        "SELECT TABLE_NAME, ENGINE " +
        "FROM information_schema.TABLES " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND TABLE_TYPE = 'BASE TABLE' " +
        "ORDER BY TABLE_NAME"

    );

    return rows;

}

async function verifyAccounts() {

    const [accounts] = await pool.query(

        "SELECT id, email, role, status " +
        "FROM users ORDER BY id"

    );

    const admins = accounts.filter(
        row => row.role === "admin"
    );

    const users = accounts.filter(
        row => row.role === "user"
    );

    check(
        "Exactly six accounts",
        accounts.length === 6
    );

    check(

        "Exactly one designated admin",

        admins.length === 1 &&

        admins[0].email ===
            "admin-demo@example.com"

    );

    check(

        "Actual admin remains suspended",

        admins[0].status === "suspended"

    );

    check(

        "Exactly five normal users",

        users.length === 5

    );

    check(

        "All five fictional users active",

        users.every(row =>

            DEMO_USER_EMAILS.includes(row.email) &&

            row.status === "active"

        )

    );

    check(

        "No NULL account states",

        accounts.every(row =>

            row.role !== null &&

            row.status !== null

        )

    );

}

// ========================================
// BEFORE MIGRATION
// ========================================

async function captureBaseline() {

    const tables = await getTables();

    check(
        "Exactly 14 existing tables",
        tables.length === 14
    );

    check(

        "Original table inventory verified",

        originalTables.every(table =>

            tables.some(
                row => row.TABLE_NAME === table
            )

        )

    );

    check(

        "Moderation table does not exist",

        !tables.some(

            row =>
                row.TABLE_NAME ===
                    "moderation_actions"

        )

    );

    await verifyAccounts();

    const baseline = {

        database: await databaseSnapshot(),

        files: fileSnapshot()

    };

    check(

        "All 14 database fingerprints captured",

        Object.keys(baseline.database).length === 14

    );

    check(

        "All 52 file fingerprints captured",

        Object.keys(baseline.files).length === 52

    );

    fs.writeFileSync(

        baselineFile,

        JSON.stringify(baseline, null, 2),

        {
            mode: 0o600,
            flag: "wx"
        }

    );

    console.log("==============================");

    console.log("PRE-MIGRATION BASELINE SAVED");

    console.log("ALL 14 ORIGINAL TABLES VERIFIED");

    console.log("ALL 52 FILE FINGERPRINTS CAPTURED");

    console.log("ACTUAL ADMIN REMAINS SUSPENDED");

    console.log("READY FOR SQL MIGRATION");

    console.log("==============================");

}

// ========================================
// NEW TABLE VERIFICATION
// ========================================

async function verifyModerationTable() {

    const tables = await getTables();

    check(
        "Exactly 15 database tables",
        tables.length === 15
    );

    check(

        "Original 14 tables preserved",

        originalTables.every(table =>

            tables.some(
                row => row.TABLE_NAME === table
            )

        )

    );

    const moderation = tables.find(

        row =>
            row.TABLE_NAME === "moderation_actions"

    );

    check(
        "Moderation action table exists",
        Boolean(moderation)
    );

    check(
        "Moderation table uses InnoDB",
        moderation.ENGINE === "InnoDB"
    );

    const [columns] = await pool.query(

        "SELECT COLUMN_NAME, COLUMN_TYPE, " +
        "IS_NULLABLE, COLUMN_DEFAULT, EXTRA " +
        "FROM information_schema.COLUMNS " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND TABLE_NAME = 'moderation_actions' " +
        "ORDER BY ORDINAL_POSITION"

    );

    console.log("MODERATION TABLE COLUMNS");

    console.table(columns);

    const expectedColumns = {

        id: "bigint unsigned",

        admin_id: "int unsigned",

        target_user_id: "int unsigned",

        action: "enum('suspend','restore')",

        previous_status:
            "enum('active','suspended')",

        new_status:
            "enum('active','suspended')",

        reason: "varchar(100)",

        created_at: "timestamp(6)"

    };

    check(
        "Exactly eight columns",
        columns.length === 8
    );

    for (const [name, type] of
        Object.entries(expectedColumns)) {

        const column = columns.find(
            row => row.COLUMN_NAME === name
        );

        check(
            name + ": exists",
            Boolean(column)
        );

        const actualType = column.COLUMN_TYPE
            .replace(
                /^(bigint|int)\(\d+\)/,
                "$1"
            );

        check(
            name + ": correct data type",
            actualType === type
        );

        check(
            name + ": NOT NULL",
            column.IS_NULLABLE === "NO"
        );

    }

    const id = columns.find(
        row => row.COLUMN_NAME === "id"
    );

    check(
        "ID auto increment verified",
        id.EXTRA.includes("auto_increment")
    );

    const createdAt = columns.find(

        row => row.COLUMN_NAME === "created_at"

    );

    check(

        "Automatic timestamp verified",

        /^current_timestamp\(6\)$/i.test(

            String(createdAt.COLUMN_DEFAULT)

        )

    );

    // ====================================
    // INDEX VERIFICATION
    // ====================================

    const [indexes] = await pool.query(

        "SELECT INDEX_NAME, COLUMN_NAME, " +
        "SEQ_IN_INDEX, NON_UNIQUE " +
        "FROM information_schema.STATISTICS " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND TABLE_NAME = 'moderation_actions' " +
        "ORDER BY INDEX_NAME, SEQ_IN_INDEX"

    );

    const expectedIndexes = {

        PRIMARY: ["id"],

        idx_moderation_admin: [
            "admin_id",
            "created_at"
        ],

        idx_moderation_target: [
            "target_user_id",
            "created_at"
        ],

        idx_moderation_action: [
            "action",
            "created_at"
        ],

        idx_moderation_created: [
            "created_at"
        ]

    };

    for (const [name, expected] of
        Object.entries(expectedIndexes)) {

        const actual = indexes.filter(
            row => row.INDEX_NAME === name
        );

        assert.deepEqual(

            actual.map(row => row.COLUMN_NAME),

            expected

        );

        check(
            name + ": index verified",
            true
        );

        check(

            name + ": uniqueness verified",

            actual.every(row =>

                Number(row.NON_UNIQUE) ===

                    (name === "PRIMARY" ? 0 : 1)

            )

        );

    }

    // ====================================
    // FOREIGN KEY VERIFICATION
    // ====================================

    const [foreignKeys] = await pool.query(

        "SELECT k.CONSTRAINT_NAME, " +
        "k.COLUMN_NAME, " +
        "k.REFERENCED_TABLE_NAME, " +
        "k.REFERENCED_COLUMN_NAME, " +
        "r.DELETE_RULE, r.UPDATE_RULE " +
        "FROM information_schema.KEY_COLUMN_USAGE k " +
        "JOIN information_schema.REFERENTIAL_CONSTRAINTS r " +
        "ON r.CONSTRAINT_SCHEMA = k.CONSTRAINT_SCHEMA " +
        "AND r.CONSTRAINT_NAME = k.CONSTRAINT_NAME " +
        "AND r.TABLE_NAME = k.TABLE_NAME " +
        "WHERE k.TABLE_SCHEMA = DATABASE() " +
        "AND k.TABLE_NAME = 'moderation_actions' " +
        "AND k.REFERENCED_TABLE_NAME IS NOT NULL"

    );

    console.log("MODERATION FOREIGN KEYS");

    console.table(foreignKeys);

    check(
        "Exactly two foreign keys",
        foreignKeys.length === 2
    );

    for (const column of [

        "admin_id",

        "target_user_id"

    ]) {

        const key = foreignKeys.find(
            row => row.COLUMN_NAME === column
        );

        check(

            column + ": references users.id",

            key?.REFERENCED_TABLE_NAME === "users" &&

            key?.REFERENCED_COLUMN_NAME === "id"

        );

        check(

            column + ": deletion restricted",

            ["RESTRICT", "NO ACTION"].includes(
                key.DELETE_RULE
            )

        );

        check(

            column + ": ID updates restricted",

            ["RESTRICT", "NO ACTION"].includes(
                key.UPDATE_RULE
            )

        );

    }

    // ====================================
    // CHECK CONSTRAINT VERIFICATION
    // ====================================

    const [constraints] = await pool.query(

        "SELECT CONSTRAINT_NAME, ENFORCED " +
        "FROM information_schema.TABLE_CONSTRAINTS " +
        "WHERE TABLE_SCHEMA = DATABASE() " +
        "AND TABLE_NAME = 'moderation_actions' " +
        "AND CONSTRAINT_TYPE = 'CHECK'"

    );

    console.log("MODERATION CHECK CONSTRAINTS");

    console.table(constraints);

    check(

        "Exactly three CHECK constraints",

        constraints.length === 3

    );

    for (const name of [

        "chk_moderation_distinct_users",

        "chk_moderation_reason",

        "chk_moderation_transition"

    ]) {

        const constraint = constraints.find(

            row => row.CONSTRAINT_NAME === name

        );

        check(

            name + ": exists and enforced",

            constraint?.ENFORCED === "YES"

        );

    }

    const [count] = await pool.query(

        "SELECT COUNT(*) AS total " +
        "FROM moderation_actions"

    );

    check(

        "Moderation table initially empty",

        Number(count[0].total) === 0

    );

}

// ========================================
// PERMANENT REGRESSION TESTS
// ========================================

function runPreviousTests() {

    for (const file of sourceFiles.filter(

        file => file.endsWith(".js")

    )) {

        const result = spawnSync(

            process.execPath,

            ["--check", file],

            {
                stdio: "inherit",
                timeout: 30000
            }

        );

        check(
            file + ": syntax verified",
            result.status === 0
        );

    }

    for (const suite of suites) {

        console.log("RUNNING: " + suite);

        const result = spawnSync(

            process.execPath,

            ["--test", "tests/" + suite],

            {
                stdio: "inherit",
                timeout: 120000
            }

        );

        check(
            suite + ": passed",
            result.status === 0
        );

    }

    check(

        "All 29 permanent test suites passed",

        suites.length === 29

    );

}

// ========================================
// HTTP SECURITY REGRESSION
// ========================================

async function request(route, headers = {}) {

    const response = await fetch(

        "http://127.0.0.1:5000" + route,

        {

            headers,

            redirect: "manual",

            signal: AbortSignal.timeout(10000)

        }

    );

    return {

        status: response.status,

        headers: response.headers,

        body: await response.json()

    };

}

async function verifyRoutes() {

    for (const route of [

        "/api/health",

        "/api/health/database"

    ]) {

        const result = await request(route);

        check(

            route + ": healthy",

            result.status === 200 &&

            result.body.success === true

        );

    }

    for (const route of [

        "/api/admin/me",

        "/api/admin/stats",

        "/api/admin/users",

        "/api/admin/users/1"

    ]) {

        const result = await request(route);

        check(

            route + ": anonymous denied",

            result.status === 401 &&

            result.body.success === false

        );

        check(

            route + ": cache protected",

            result.headers.get("cache-control")
                ?.includes("no-store") &&

            result.headers.get("cache-control")
                ?.includes("private")

        );

        const crossSite = await request(

            route,

            {

                Origin: "https://untrusted.example",

                "Sec-Fetch-Site": "cross-site"

            }

        );

        check(

            route + ": cross-site denied",

            crossSite.status === 403

        );

    }

    const protectedPaths = [

        "/api/auth/me",
        "/api/dashboard/stats",
        "/api/dashboard/matches",
        "/api/dashboard/sessions",
        "/api/dashboard/exchanges",
        "/api/dashboard/activity",
        "/api/dashboard/profile-completion",
        "/api/profile/me",
        "/api/profile/completion",
        "/api/skills/my",
        "/api/skills/saved",
        "/api/matches",
        "/api/exchanges",
        "/api/sessions",
        "/api/messages/conversations",
        "/api/messages/unread-count",
        "/api/notifications",
        "/api/notifications/unread-count",
        "/api/settings",
        "/api/privacy/blocked",
        "/api/privacy/hidden"

    ];

    for (const route of protectedPaths) {

        const result = await request(route);

        check(

            route + ": authentication preserved",

            result.status === 401 &&

            result.body.success === false

        );

    }

    const skills = await request("/api/skills");

    check(

        "Public skills catalogue preserved",

        skills.status === 200

    );

}

// ========================================
// AFTER MIGRATION
// ========================================

async function verifyMigration() {

    const baseline = JSON.parse(

        fs.readFileSync(
            baselineFile,
            "utf8"
        )

    );

    await verifyModerationTable();

    await verifyAccounts();

    runPreviousTests();

    await verifyRoutes();

    await verifyAccounts();

    const after = await databaseSnapshot();

    for (const table of originalTables) {

        assert.deepEqual(

            after[table],

            baseline.database[table]

        );

        check(

            table + ": schema and contents unchanged",

            true

        );

    }

    const filesAfter = fileSnapshot();

    assert.deepEqual(

        filesAfter,

        baseline.files

    );

    check(
        "All 52 file fingerprints unchanged",
        true
    );

    await verifyModerationTable();

    console.log("==============================");

    console.log(

        "ALL " + passed +

        " INTEGRATION CHECKS PASSED"

    );

    console.log("ALL 15 DATABASE TABLES VERIFIED");

    console.log("MODERATION ACTION TABLE CREATED");

    console.log("ALL EIGHT COLUMNS VERIFIED");

    console.log("PRIMARY KEY AND FOUR INDEXES VERIFIED");

    console.log("BOTH FOREIGN KEYS VERIFIED");

    console.log("ALL THREE CHECK CONSTRAINTS ENFORCED");

    console.log("ZERO MODERATION ACTION RECORDS");

    console.log("ALL 29 PREVIOUS TEST SUITES PASSED");

    console.log("ALL FIVE DEMO USERS PRESERVED");

    console.log("ALL 21 PROTECTED USER APIS VERIFIED");

    console.log("PREVIOUS ADMIN ROUTES PRESERVED");

    console.log("ACTUAL ADMIN REMAINS SUSPENDED");

    console.log("ALL 52 FILE FINGERPRINTS UNCHANGED");

    console.log("ALL 14 ORIGINAL TABLE SCHEMAS UNCHANGED");

    console.log("ALL 14 ORIGINAL TABLE CONTENTS UNCHANGED");

    console.log("STEP 76.5.7 PHASE B COMPLETED");

    console.log("==============================");

}

// ========================================
// MAIN
// ========================================

async function main() {

    check(

        "Valid verification mode",

        ["before", "after"].includes(mode)

    );

    check(

        "Local development environment",

        isLocalAdminEnvironment()

    );

    const [database] = await pool.query(

        "SELECT DATABASE() AS name"

    );

    check(

        "Correct database selected",

        database[0].name === "uprevix"

    );

    check(

        "All 52 required files listed",

        new Set(sourceFiles).size === 52

    );

    if (mode === "before") {

        await captureBaseline();

    } else {

        await verifyMigration();

    }

}

main()

    .catch(error => {

        console.error(

            "FAILED CODE:",

            error.code || error.name

        );

        console.error(

            "FAILED REASON:",

            error.message

        );

        process.exitCode = 1;

    })

    .finally(async () => {

        await pool.end();

        console.log("DATABASE POOL CLOSED");

    });