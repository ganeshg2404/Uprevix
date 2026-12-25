"use strict";

const assert = require("node:assert/strict");

require("dotenv").config();

const { pool } = require("../config/db");

const EXPECTED_DATABASE = "uprevix";

const EXPECTED_ACCOUNT =
    "uprevix_app@localhost";

const EXPECTED_PRIVILEGES = [
    "SELECT",
    "INSERT",
    "UPDATE",
    "DELETE"
];

let passed = 0;

function pass(message) {

    passed++;

    console.log(
        "PASS " + passed + ": " + message
    );
}

// ========================================
// LOCAL ENVIRONMENT VERIFICATION
// ========================================

function verifyEnvironment() {

    assert.equal(
        process.env.NODE_ENV,
        "development"
    );

    assert.ok(
        ["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        )
    );

    assert.equal(
        process.env.DB_NAME,
        EXPECTED_DATABASE
    );

    assert.equal(
        process.env.DB_USER,
        "uprevix_app"
    );

    pass("Local development environment verified");
}

// ========================================
// DATABASE IDENTITY
// ========================================

async function verifyIdentity(connection) {

    const [rows] = await connection.query(
        "SELECT DATABASE() AS database_name, " +
        "CURRENT_USER() AS account_name, " +
        "CURRENT_ROLE() AS active_roles"
    );

    assert.equal(rows.length, 1);

    const identity = rows[0];

    assert.equal(
        identity.database_name,
        EXPECTED_DATABASE
    );

    pass("Correct database selected");

    assert.equal(
        identity.account_name,
        EXPECTED_ACCOUNT
    );

    pass("Dedicated application account verified");

    assert.equal(
        identity.active_roles,
        "NONE"
    );

    pass("No active inherited database roles");

    console.log(
        "DATABASE: " + identity.database_name
    );

    console.log(
        "ACCOUNT: " + identity.account_name
    );
}

// ========================================
// DATABASE GRANT INSPECTION
// ========================================

async function verifyGrants(connection) {

    const [rows] = await connection.query(
        "SHOW GRANTS FOR CURRENT_USER()"
    );

    assert.ok(rows.length > 0);

    const grants = rows.map(row => {

        const values = Object.values(row);

        assert.equal(values.length, 1);

        assert.equal(
            typeof values[0],
            "string"
        );

        return values[0].trim();
    });

    pass("Database grants retrieved");

    // Do not print complete grant statements.

    const normalized = grants.map(grant =>
        grant
            .replace(/`/g, "")
            .replace(/\s+/g, " ")
            .toUpperCase()
    );

    assert.ok(
        normalized.every(grant =>
            !grant.includes("WITH GRANT OPTION")
        )
    );

    pass("No GRANT OPTION permission");

    assert.ok(
        normalized.every(grant =>
            !grant.includes("ALL PRIVILEGES")
        )
    );

    pass("No unrestricted ALL PRIVILEGES grant");

    const globalGrants = normalized.filter(
        grant => grant.includes(" ON *.* ")
    );

    assert.ok(
        globalGrants.every(grant =>
            grant.startsWith(
                "GRANT USAGE ON *.* TO "
            )
        )
    );

    pass("No global administrative privileges");

    const databaseGrants = normalized.filter(
        grant => grant.includes(
            " ON UPREVIX.* "
        )
    );

    assert.ok(databaseGrants.length > 0);

    const privileges = new Set();

    for (const grant of databaseGrants) {

        const match = grant.match(
            /^GRANT (.+) ON UPREVIX\.\* TO /
        );

        assert.ok(
            match,
            "Unexpected database grant format"
        );

        for (const privilege of
            match[1].split(",")) {

            privileges.add(
                privilege.trim()
            );
        }
    }

    assert.deepEqual(
        [...privileges].sort(),
        [...EXPECTED_PRIVILEGES].sort()
    );

    pass("Exact application CRUD privileges verified");

    const unexpectedGrants = normalized.filter(
        grant =>
            !grant.startsWith(
                "GRANT USAGE ON *.* TO "
            ) &&
            !/^GRANT .+ ON UPREVIX\.\* TO /.test(
                grant
            )
    );

    assert.equal(
        unexpectedGrants.length,
        0,
        "Unexpected additional grants detected"
    );

    pass("No additional database or role grants");

    assert.ok(
        normalized.every(grant =>
            !grant.includes(
                "UPREVIX_SESSION_TEST"
            )
        )
    );

    pass("Temporary test database grants absent");

    console.log(
        "ALLOWED PRIVILEGES: " +
        [...privileges].sort().join(", ")
    );
}

// ========================================
// DATABASE VISIBILITY
// ========================================

async function verifyDatabaseVisibility(connection) {

    const [rows] = await connection.query(
        "SHOW DATABASES"
    );

    const databases = rows.map(row =>
        String(Object.values(row)[0])
    );

    assert.ok(
        databases.includes(
            EXPECTED_DATABASE
        )
    );

    pass("Application database is visible");

    assert.ok(
        !databases.includes(
            "uprevix_session_test"
        )
    );

    pass("Temporary test database is not visible");
}

// ========================================
// READ-ONLY TABLE VERIFICATION
// ========================================

async function verifyTables(connection) {

    const [tables] = await connection.query(
        "SELECT TABLE_NAME AS table_name " +
        "FROM information_schema.TABLES " +
        "WHERE TABLE_SCHEMA = ? " +
        "AND TABLE_TYPE = 'BASE TABLE'",
        [EXPECTED_DATABASE]
    );

    assert.equal(tables.length, 15);

    const names = tables.map(
        row => row.table_name
    );

    assert.ok(names.includes("users"));

    assert.ok(
        names.includes("moderation_actions")
    );

    pass("All 15 original database tables visible");

    const [users] = await connection.query(
        "SELECT COUNT(*) AS total FROM users"
    );

    
    // Approved local development account baseline.
    // Original IDs: 1-6.
    // Additional approved account: ID 7.
    const [approvedUsers] = await connection.query(
        "SELECT id FROM users ORDER BY id"
    );

    assert.deepEqual(
        approvedUsers.map(user => Number(user.id)),
        [1, 2, 3, 4, 5, 6, 7],
        "Approved account baseline mismatch"
    );

    assert.equal(
        Number(users[0].total),
        7
    );


    pass("Original six IDs and approved account ID 7 verified");

    const [admins] = await connection.execute(
        "SELECT role, status, session_version " +
        "FROM users WHERE email = ?",
        ["admin-demo@example.com"]
    );

    assert.equal(admins.length, 1);

    assert.equal(admins[0].role, "admin");

    assert.equal(
        admins[0].status,
        "suspended"
    );

    assert.equal(
        Number(admins[0].session_version),
        1
    );

    pass("Original administrator remains suspended");

    const [moderation] = await connection.query(
        "SELECT COUNT(*) AS total " +
        "FROM moderation_actions"
    );

    assert.equal(
        Number(moderation[0].total),
        0
    );

    pass("No moderation records created");
}

// ========================================
// MAIN VERIFICATION
// ========================================

async function main() {

    let connection;

    try {

        console.log(
            "=== DATABASE PERMISSION VERIFICATION ==="
        );

        verifyEnvironment();

        connection = await pool.getConnection();

        await verifyIdentity(connection);

        await verifyGrants(connection);

        await verifyDatabaseVisibility(connection);

        await verifyTables(connection);

        assert.equal(passed, 17);

        console.log("");

        console.log(
            "TOTAL PERMISSION CHECKS: " + passed
        );

        console.log(
            "DATABASE PERMISSION VERIFICATION PASSED"
        );

    } catch (error) {

        console.error(
            "VERIFICATION FAILED:",
            error.code || error.name
        );

        process.exitCode = 1;

    } finally {

        if (connection) {

            connection.release();
        }

        await pool.end();

        console.log("DATABASE POOL CLOSED");
    }
}

main();