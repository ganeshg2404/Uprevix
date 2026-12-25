
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const BACKEND = path.resolve(__dirname, "..");
const DATABASE = path.resolve(BACKEND, "../database");

const ORIGINAL = path.join(
    DATABASE,
    "admin-security-baseline.json"
);

const REVISION = path.join(
    DATABASE,
    "admin-security-baseline-revision-01.json"
);

const AUDIT = path.join(
    DATABASE,
    "admin-security-revision-01-audit.json"
);

const APPROVED_FILE = "routes/adminRoutes.js";

const ORIGINAL_HASH =
    "85c0b5ae07e468c7effd4ed51abd54665a6a749e6723f521f762c4b9d61998f3";

const APPROVED_HASH =
    "cd57ba71b968f88bc97196e14779200a747836b357a59a0c2dfdc130ce42d27e";

function sha256(file) {
    return crypto
        .createHash("sha256")
        .update(fs.readFileSync(file))
        .digest("hex");
}

function main() {

    console.log("========================================");
    console.log("F.4.10 ADMIN SECURITY BASELINE REVISION");
    console.log("========================================");

    assert.ok(
        fs.existsSync(ORIGINAL),
        "Original admin security baseline missing"
    );

    const originalHash = sha256(ORIGINAL);

    const baseline = JSON.parse(
        fs.readFileSync(ORIGINAL, "utf8")
    );

    assert.equal(
        baseline.database,
        "uprevix",
        "Unexpected database"
    );

    assert.ok(
        baseline.securityFiles &&
        typeof baseline.securityFiles === "object" &&
        !Array.isArray(baseline.securityFiles),
        "Invalid security fingerprint structure"
    );

    const entries = Object.entries(
        baseline.securityFiles
    );

    assert.equal(
        entries.length,
        19,
        "Unexpected security fingerprint count"
    );

    assert.equal(
        baseline.securityFiles[APPROVED_FILE],
        ORIGINAL_HASH,
        "Original route fingerprint mismatch"
    );

    let unchanged = 0;
    let approved = 0;

    for (const [file, expected] of entries) {

        const absolute = path.resolve(
            BACKEND,
            file
        );

        assert.ok(
            fs.existsSync(absolute),
            `Missing security file: ${file}`
        );

        const actual = sha256(absolute);

        if (file === APPROVED_FILE) {

            assert.equal(
                actual,
                APPROVED_HASH,
                "Route differs from approved implementation"
            );

            approved++;

            console.log(
                `APPROVED REVISION: ${file}`
            );

        } else {

            assert.equal(
                actual,
                expected,
                `Unexpected security change: ${file}`
            );

            unchanged++;

            console.log(
                `UNCHANGED: ${file}`
            );
        }
    }

    assert.equal(unchanged, 18);
    assert.equal(approved, 1);

    const revision = JSON.parse(
        JSON.stringify(baseline)
    );

    revision.securityFiles[APPROVED_FILE] =
        APPROVED_HASH;

    const timestamp = new Date().toISOString();

    revision.revisionMetadata = {
        revision: 1,
        phase: "F.4.10",
        createdAt: timestamp,
        originalBaseline: path.basename(ORIGINAL),
        originalBaselineSha256: originalHash,
        approvedChanges: [
            {
                file: APPROVED_FILE,
                previousSha256: ORIGINAL_HASH,
                approvedSha256: APPROVED_HASH,
                authorization: "Explicit user approval"
            }
        ],
        unchangedSecurityFiles: unchanged,
        unexpectedChanges: 0
    };

    const revisionContent =
        JSON.stringify(revision, null, 4) + "\n";

    const revisionHash = crypto
        .createHash("sha256")
        .update(revisionContent)
        .digest("hex");

    const audit = {
        phase: "F.4.10",
        timestamp,
        originalBaseline: path.basename(ORIGINAL),
        originalBaselineSha256: originalHash,
        revisedBaseline: path.basename(REVISION),
        revisedBaselineSha256: revisionHash,
        approvedFile: APPROVED_FILE,
        originalFingerprint: ORIGINAL_HASH,
        approvedFingerprint: APPROVED_HASH,
        unchangedSecurityFingerprints: unchanged,
        approvedRevisions: approved,
        unexpectedChanges: 0,
        originalBaselinePreserved: true,
        runtimeAcceptance: "PENDING"
    };

    assert.ok(
        !fs.existsSync(REVISION),
        "Revision already exists; overwrite refused"
    );

    assert.ok(
        !fs.existsSync(AUDIT),
        "Audit already exists; overwrite refused"
    );

    let revisionCreated = false;
    let auditCreated = false;

    try {

        fs.writeFileSync(
            REVISION,
            revisionContent,
            { flag: "wx" }
        );

        revisionCreated = true;

        fs.writeFileSync(
            AUDIT,
            JSON.stringify(audit, null, 4) + "\n",
            { flag: "wx" }
        );

        auditCreated = true;

        assert.equal(
            sha256(ORIGINAL),
            originalHash,
            "Original baseline changed"
        );

        assert.equal(
            sha256(REVISION),
            revisionHash,
            "Revision integrity mismatch"
        );

    } catch (error) {

        if (auditCreated) {
            fs.unlinkSync(AUDIT);
        }

        if (revisionCreated) {
            fs.unlinkSync(REVISION);
        }

        throw error;
    }

    console.log("========================================");
    console.log("ORIGINAL BASELINE PRESERVED");
    console.log("TOTAL SECURITY FINGERPRINTS: 19");
    console.log("UNCHANGED SECURITY FINGERPRINTS: 18");
    console.log("APPROVED FINGERPRINT REVISIONS: 1");
    console.log("UNEXPECTED FINGERPRINT CHANGES: 0");
    console.log("REVISION AND AUDIT CREATED");
    console.log("FINAL SECURITY ACCEPTANCE: PENDING");
    console.log("F.4.10 BASELINE REVISION PASSED");
    console.log("========================================");
}

try {

    main();

} catch (error) {

    console.error(
        "F.4.10 FAILED:",
        error.message
    );

    process.exitCode = 1;
}
