"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const ROOT = path.resolve(__dirname, "..");
const DATABASE = path.resolve(ROOT, "../database");

// ========================================
// ORIGINAL ADMIN SECURITY BASELINE
// ========================================

const ORIGINAL_ADMIN_HASH =
    "fdf56433fbe11ae15cc201f09574096d4a630376e83718b754105efbf5c2b331";

// ========================================
// APPROVED ADMIN ROUTE REVISION
// ========================================

const APPROVED_ADMIN_FILE =
    "routes/adminRoutes.js";

const ORIGINAL_ADMIN_ROUTE_HASH =
    "85c0b5ae07e468c7effd4ed51abd54665a6a749e6723f521f762c4b9d61998f3";

const APPROVED_ADMIN_ROUTE_HASH =
    "cd57ba71b968f88bc97196e14779200a747836b357a59a0c2dfdc130ce42d27e";

// ========================================
// APPROVED SESSION TEST REVISION
// ========================================

const APPROVED_FILE =
    "tests/sessionInvalidation.test.js";

const ORIGINAL_HASH =
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const APPROVED_HASH =
    "7b371e4d3d7a83071ce1bd6676e02028732b97268c23c894c5c498027168acff";

// ========================================
// HELPER FUNCTIONS
// ========================================

function hash(file) {

    return crypto
        .createHash("sha256")
        .update(fs.readFileSync(file))
        .digest("hex");
}

function readJSON(file) {

    return JSON.parse(
        fs.readFileSync(
            path.join(DATABASE, file),
            "utf8"
        )
    );
}

// ========================================
// FINAL SECURITY VERIFICATION
// ========================================

function main() {

    console.log("================================");
    console.log("F.4 FINAL SECURITY VERIFICATION");
    console.log("================================");

    const adminPath = path.join(
        DATABASE,
        "admin-security-baseline.json"
    );

    const sessionPath = path.join(
        DATABASE,
        "session-invalidation-baseline.json"
    );

    const revisedAdminPath = path.join(
        DATABASE,
        "admin-security-baseline-revision-01.json"
    );

    // ========================================
    // VERIFY ORIGINAL BASELINES
    // ========================================

    assert.equal(
        hash(adminPath),
        ORIGINAL_ADMIN_HASH,
        "Original admin baseline changed"
    );

    const admin = readJSON(
        "admin-security-baseline.json"
    );

    const original = readJSON(
        "session-invalidation-baseline.json"
    );

    const revised = readJSON(
        "session-invalidation-baseline-revision-01.json"
    );

    const revisedAdmin = readJSON(
        "admin-security-baseline-revision-01.json"
    );

    const revisionAudit = readJSON(
        "admin-security-revision-01-audit.json"
    );

    assert.equal(admin.stage, "76.5.11-A");
    assert.equal(admin.database, "uprevix");
    assert.equal(original.database, "uprevix");
    assert.equal(revised.database, "uprevix");

    assert.equal(
        hash(sessionPath),
        admin.previousBaselineHash,
        "Original session baseline changed"
    );

    console.log(
        "PASS: Original baselines preserved"
    );

    // ========================================
    // VERIFY ADMIN REVISION AUDIT
    // ========================================

    assert.equal(
        revisionAudit.originalBaselineSha256,
        ORIGINAL_ADMIN_HASH,
        "Original admin audit hash mismatch"
    );

    assert.equal(
        hash(revisedAdminPath),
        revisionAudit.revisedBaselineSha256,
        "Revised admin baseline hash mismatch"
    );

    assert.equal(
        revisionAudit.approvedFile,
        APPROVED_ADMIN_FILE
    );

    assert.equal(
        revisionAudit.originalFingerprint,
        ORIGINAL_ADMIN_ROUTE_HASH
    );

    assert.equal(
        revisionAudit.approvedFingerprint,
        APPROVED_ADMIN_ROUTE_HASH
    );

    assert.equal(
        revisionAudit.unchangedSecurityFingerprints,
        18
    );

    assert.equal(
        revisionAudit.approvedRevisions,
        1
    );

    assert.equal(
        revisionAudit.unexpectedChanges,
        0
    );

    assert.equal(
        revisionAudit.originalBaselinePreserved,
        true
    );

    console.log(
        "PASS: Admin revision audit verified"
    );

    // ========================================
    // VERIFY ADMIN SECURITY INVENTORY
    // ========================================

    assert.equal(
        Object.keys(admin.securityFiles).length,
        19
    );

    assert.equal(
        Object.keys(revisedAdmin.securityFiles).length,
        19
    );

    assert.equal(
        admin.securityFiles[APPROVED_ADMIN_FILE],
        ORIGINAL_ADMIN_ROUTE_HASH
    );

    assert.equal(
        revisedAdmin.securityFiles[APPROVED_ADMIN_FILE],
        APPROVED_ADMIN_ROUTE_HASH
    );

    const expectedAdmin = JSON.parse(
        JSON.stringify(admin)
    );

    expectedAdmin.securityFiles[APPROVED_ADMIN_FILE] =
        APPROVED_ADMIN_ROUTE_HASH;

    assert.deepEqual(
        revisedAdmin.securityFiles,
        expectedAdmin.securityFiles,
        "Unexpected admin security fingerprint revision"
    );

    let securityCount = 0;
    let unchangedAdmin = 0;
    let approvedAdmin = 0;

    // ========================================
    // VERIFY ALL ADMIN SECURITY FILES
    // ========================================

    for (const [file, expected] of
        Object.entries(admin.securityFiles)) {

        const actual = hash(
            path.join(ROOT, file)
        );

        if (file === APPROVED_ADMIN_FILE) {

            assert.equal(
                actual,
                APPROVED_ADMIN_ROUTE_HASH,
                "Approved admin route fingerprint mismatch"
            );

            approvedAdmin++;

            console.log(
                "APPROVED ADMIN REVISION: " + file
            );

        } else {

            assert.equal(
                actual,
                expected,
                "Security fingerprint mismatch: " + file
            );

            unchangedAdmin++;

            console.log("PASS: " + file);
        }

        securityCount++;
    }

    assert.equal(securityCount, 19);
    assert.equal(unchangedAdmin, 18);
    assert.equal(approvedAdmin, 1);

    // ========================================
    // VERIFY ORIGINAL SESSION INVENTORY
    // ========================================

    assert.equal(
        Object.keys(original.files).length,
        21
    );

    assert.deepEqual(
        Object.keys(revised.files).sort(),
        Object.keys(original.files).sort(),
        "Session file inventory changed"
    );

    assert.equal(
        original.files[APPROVED_FILE],
        ORIGINAL_HASH
    );

    assert.equal(
        revised.files[APPROVED_FILE],
        APPROVED_HASH
    );

    let unchanged = 0;
    let approved = 0;

    // ========================================
    // VERIFY SESSION FILE FINGERPRINTS
    // ========================================

    for (const [file, expected] of
        Object.entries(original.files)) {

        const actual = hash(
            path.join(ROOT, file)
        );

        if (file === APPROVED_FILE) {

            assert.equal(
                actual,
                APPROVED_HASH,
                "Approved session test fingerprint mismatch"
            );

            approved++;

            console.log(
                "APPROVED SESSION REVISION: " + file
            );

        } else {

            assert.equal(
                revised.files[file],
                expected,
                "Unexpected revision: " + file
            );

            assert.equal(
                actual,
                expected,
                "Unexpected file change: " + file
            );

            unchanged++;
        }
    }

    assert.equal(unchanged, 20);
    assert.equal(approved, 1);

    // ========================================
    // VERIFY ORIGINAL DATABASE TABLE BASELINE
    // ========================================

    assert.equal(
        Object.keys(original.tables).length,
        15
    );

    assert.deepEqual(
        revised.tables,
        original.tables,
        "Table baseline changed"
    );

    // ========================================
    // VERIFY ORIGINAL TEST INVENTORY
    // ========================================

    for (const file of admin.testFiles) {

        assert.ok(
            fs.statSync(
                path.join(ROOT, "tests", file)
            ).isFile(),
            "Missing original test: " + file
        );
    }

    // ========================================
    // FINAL VERIFICATION SUMMARY
    // ========================================

    console.log("================================");

    console.log(
        "ORIGINAL SECURITY FINGERPRINTS VERIFIED:",
        securityCount
    );

    console.log(
        "UNCHANGED ADMIN SECURITY FINGERPRINTS:",
        unchangedAdmin
    );

    console.log(
        "APPROVED ADMIN REVISIONS:",
        approvedAdmin
    );

    console.log(
        "UNCHANGED PREVIOUS FINGERPRINTS:",
        unchanged
    );

    console.log(
        "APPROVED SESSION REVISIONS:",
        approved
    );

    console.log(
        "TOTAL APPROVED REVISIONS:",
        approvedAdmin + approved
    );

    console.log(
        "TABLE BASELINE ENTRIES PRESERVED: 15"
    );

    console.log(
        "ORIGINAL TEST INVENTORY PRESERVED"
    );

    console.log(
        "UNEXPECTED FINGERPRINT CHANGES: 0"
    );

    console.log(
        "ORIGINAL BASELINES PRESERVED"
    );

    console.log(
        "F.4 SECURITY FINGERPRINT VERIFICATION PASSED"
    );

    console.log("================================");
}

// ========================================
// EXECUTION
// ========================================

try {

    main();

} catch (error) {

    console.error(
        "F.4 FAILED:",
        error.message
    );

    process.exitCode = 1;
}
