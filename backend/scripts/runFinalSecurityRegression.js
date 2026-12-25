
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const assert = require("node:assert/strict");

const ROOT = path.resolve(__dirname, "..");

// ========================================
// REGRESSION INVENTORY
// ========================================

const REGRESSION_FILES = [

    "tests/adminFinalPrivacyRegression.test.js",
    "tests/adminControllerErrorPrivacy.test.js",
    "tests/adminHttpPrivacy.test.js",
    "tests/adminPrivacyRegression.test.js",
    "tests/adminRollbackFailure.test.js",
    "tests/adminConcurrentOperations.test.js",
    "tests/adminTransactionIntegrity.test.js",
    "tests/adminRequestRegression.test.js",
    "tests/adminMalformedRequest.test.js",
    "tests/adminOriginSecurity.test.js",
    "tests/adminInputSecurity.test.js",
    "tests/adminAuthenticationRegression.test.js",
    "tests/cookieSecurity.test.js",
    "tests/adminAuthorizationSecurity.test.js",
    "tests/jwtSecurity.test.js",
    "tests/httpSessionInvalidation.test.js"
];

const CONTROLLER_FILES = [

    "tests/adminUserController.test.js",
    "tests/adminUserStatusController.test.js"
];

const VERIFICATION_FILES = [

    "scripts/verifyDatabasePermissions.js",
    "scripts/verifySessionInvalidationFinal.js"
];

const results = [];

// ========================================
// OUTPUT HELPERS
// ========================================

function heading(title) {

    console.log("\n========================================");
    console.log(title);
    console.log("========================================");
}

function runNode(label, args) {

    heading(label);

    const started = Date.now();

    const result = spawnSync(
        process.execPath,
        args,
        {
            cwd: ROOT,
            encoding: "utf8",
            maxBuffer: 32 * 1024 * 1024,
            timeout: 300000,
            env: {
                ...process.env,
                FORCE_COLOR: "0"
            }
        }
    );

    if (result.stdout) {

        process.stdout.write(result.stdout);
    }

    if (result.stderr) {

        process.stderr.write(result.stderr);
    }

    if (result.error) {

        throw result.error;
    }

    assert.equal(
        result.status,
        0,
        `${label} failed`
    );

    const duration = Date.now() - started;

    console.log(
        `PASS: ${label} (${duration} ms)`
    );

    results.push({
        label,
        status: "PASS",
        duration
    });

    return result.stdout || "";
}

// ========================================
// TEST SUMMARY VERIFICATION
// ========================================

function readCount(output, field) {

    const expression = new RegExp(
        `^# ${field}\\s+(\\d+)\\s*$`,
        "m"
    );

    const match = output.match(expression);

    assert.ok(
        match,
        `Missing test summary field: ${field}`
    );

    return Number(match[1]);
}

function verifyTestSummary(output, expected) {

    const summary = {

        tests: readCount(output, "tests"),
        pass: readCount(output, "pass"),
        fail: readCount(output, "fail"),
        cancelled: readCount(output, "cancelled"),
        skipped: readCount(output, "skipped"),
        todo: readCount(output, "todo")
    };

    assert.equal(summary.tests, expected);
    assert.equal(summary.pass, expected);
    assert.equal(summary.fail, 0);
    assert.equal(summary.cancelled, 0);
    assert.equal(summary.skipped, 0);
    assert.equal(summary.todo, 0);

    console.log("\nVERIFIED TEST SUMMARY");

    console.log(JSON.stringify(summary, null, 2));

    return summary;
}

// ========================================
// FILE INVENTORY
// ========================================

function verifyInventory() {

    heading("F.1 - FILE INVENTORY");

    const files = [

        ...REGRESSION_FILES,
        ...CONTROLLER_FILES,
        ...VERIFICATION_FILES
    ];

    assert.equal(
        new Set(files).size,
        files.length,
        "Duplicate file detected"
    );

    for (const file of files) {

        const absolutePath =
            path.join(ROOT, file);

        assert.ok(
            fs.existsSync(absolutePath),
            `Missing required file: ${file}`
        );

        assert.ok(
            fs.statSync(absolutePath).isFile(),
            `Invalid file: ${file}`
        );

        console.log(`PASS: ${file}`);
    }

    console.log(
        `REQUIRED FILES VERIFIED: ${files.length}`
    );

    return files;
}

// ========================================
// SYNTAX VERIFICATION
// ========================================

function verifySyntax(files) {

    heading("F.1 - SYNTAX VERIFICATION");

    for (const file of files) {

        const result = spawnSync(

            process.execPath,

            ["--check", file],

            {
                cwd: ROOT,
                encoding: "utf8",
                timeout: 30000
            }
        );

        if (result.error) {

            throw result.error;
        }

        if (result.stderr) {

            process.stderr.write(result.stderr);
        }

        assert.equal(
            result.status,
            0,
            `Syntax failure: ${file}`
        );

        console.log(`PASS: ${file}`);
    }

    console.log(
        `SYNTAX CHECKS PASSED: ${files.length}`
    );
}

// ========================================
// MAIN SECURITY REGRESSION
// ========================================

function main() {

    heading("UPREVIX FINAL SECURITY REGRESSION");

    console.log(`Backend: ${ROOT}`);
    console.log(`Node: ${process.version}`);

    const files = verifyInventory();

    verifySyntax(files);

    // ------------------------------------
    // F.1 COMPLETE COMBINED REGRESSION
    // ------------------------------------

    const regressionOutput = runNode(

        "F.1 - COMPLETE COMBINED REGRESSION",

        [

            "--test",
            "--test-concurrency=1",
            "--test-reporter=tap",

            ...REGRESSION_FILES
        ]
    );

    const regressionSummary =
        verifyTestSummary(
            regressionOutput,
            439
        );

    // ------------------------------------
    // F.2 CONTROLLER REGRESSION
    // ------------------------------------

    const controllerOutput = runNode(

        "F.2 - EXISTING CONTROLLER REGRESSION",

        [

            "--test",
            "--test-concurrency=1",
            "--test-reporter=tap",

            ...CONTROLLER_FILES
        ]
    );

    const controllerSummary =
        verifyTestSummary(
            controllerOutput,
            119
        );

    // ------------------------------------
    // F.3 DATABASE PERMISSIONS
    // ------------------------------------

    runNode(

        "F.3 - DATABASE PERMISSION VERIFICATION",

        [
            "scripts/verifyDatabasePermissions.js"
        ]
    );

    // ------------------------------------
    // F.3 SESSION AND ORIGINAL INTEGRITY
    // ------------------------------------

    runNode(

        "F.3 - FINAL SESSION INTEGRITY",

        [

            "scripts/verifySessionInvalidationFinal.js",

            "--after-cleanup"
        ]
    );

    // ------------------------------------
    // EXECUTION SUMMARY
    // ------------------------------------

    heading("FINAL REGRESSION EXECUTION SUMMARY");

    console.log(
        `COMBINED TESTS: ${regressionSummary.tests}`
    );

    console.log(
        `COMBINED PASSED: ${regressionSummary.pass}`
    );

    console.log(
        `COMBINED FAILED: ${regressionSummary.fail}`
    );

    console.log(
        `CONTROLLER TESTS: ${controllerSummary.tests}`
    );

    console.log(
        `CONTROLLER PASSED: ${controllerSummary.pass}`
    );

    console.log(
        `CONTROLLER FAILED: ${controllerSummary.fail}`
    );

    console.log(
        `FILES VERIFIED: ${files.length}`
    );

    console.log(
        `SYNTAX CHECKS PASSED: ${files.length}`
    );

    console.log("\nVERIFICATION STAGES:");

    for (const result of results) {

        console.log(
            `${result.status}: ${result.label}`
        );
    }

    console.log(
        "\nPHASE F.1-F.3 EXECUTION PASSED"
    );

    console.log(
        "F.4 SECURITY FINGERPRINT VERIFICATION PENDING"
    );

    console.log(
        "F.5 FINAL ACCEPTANCE PENDING"
    );
}

// ========================================
// FAIL-CLOSED EXECUTION
// ========================================

try {

    main();

} catch (error) {

    console.error(
        "\nFINAL SECURITY REGRESSION FAILED"
    );

    console.error(error.message);

    process.exitCode = 1;
}
