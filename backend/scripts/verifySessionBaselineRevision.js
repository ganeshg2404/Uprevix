
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

const backend = path.resolve(__dirname, "..");
const database = path.resolve(backend, "../database");

const originalPath = path.join(
    database,
    "session-invalidation-baseline.json"
);

const revisionPath = path.join(
    database,
    "session-invalidation-baseline-revision-01.json"
);

const auditPath = path.join(
    database,
    "session-invalidation-revision-01-audit.json"
);

const verifierPath = path.join(
    __dirname,
    "verifySessionInvalidationFinal.js"
);

const target = "tests/sessionInvalidation.test.js";

const oldHash =
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const approvedHash =
    "7b371e4d3d7a83071ce1bd6676e02028732b97268c23c894c5c498027168acff";

function hash(value) {
    return crypto
        .createHash("sha256")
        .update(value)
        .digest("hex");
}

function main() {

    process.chdir(backend);

    const originalBytes = fs.readFileSync(originalPath);
    const revisionBytes = fs.readFileSync(revisionPath);
    const verifierBytes = fs.readFileSync(verifierPath);
    const auditBytes = fs.readFileSync(auditPath);

    const original = JSON.parse(originalBytes);
    const revision = JSON.parse(revisionBytes);
    const audit = JSON.parse(auditBytes);

    assert.equal(original.database, "uprevix");
    assert.equal(revision.database, "uprevix");

    assert.equal(
        audit.originalBaselineSHA256,
        hash(originalBytes)
    );

    assert.equal(
        audit.revisedBaselineSHA256,
        hash(revisionBytes)
    );

    assert.equal(audit.changedFile, target);
    assert.equal(audit.previousFingerprint, oldHash);
    assert.equal(audit.approvedFingerprint, approvedHash);

    assert.equal(original.files[target], oldHash);
    assert.equal(revision.files[target], approvedHash);

    assert.equal(Object.keys(original.files).length, 21);
    assert.equal(Object.keys(revision.files).length, 21);
    assert.equal(Object.keys(original.tables).length, 15);

    const expectedRevision = JSON.parse(
        JSON.stringify(original)
    );

    expectedRevision.files[target] = approvedHash;

    assert.deepEqual(revision, expectedRevision);

    console.log("PASS: Original baseline preserved");
    console.log("PASS: Revision audit verified");
    console.log("PASS: Only approved fingerprint revised");
    console.log("PASS: All 15 table baseline entries preserved");

    let verified = 0;

    for (const [file, expected] of
        Object.entries(revision.files)) {

        const actual = hash(
            fs.readFileSync(path.resolve(backend, file))
        );

        assert.equal(
            actual,
            expected,
            "Fingerprint mismatch: " + file
        );

        verified++;

        console.log("PASS:", file);
    }

    assert.equal(verified, 21);

    console.log("REVISED FILE FINGERPRINTS VERIFIED: 21");

    // Reuse original verifier without modifying it.
    // Only the approved baseline path is substituted.

    const source = verifierBytes.toString("utf8");

    const oldPath =
        '"../database/session-invalidation-baseline.json"';

    const newPath =
        '"../database/session-invalidation-baseline-revision-01.json"';

    assert.equal(
        source.split(oldPath).length - 1,
        1,
        "Unexpected original verifier structure"
    );

    const revisedSource = source
        .replace(oldPath, newPath)
        .replace(
            "All 21 source fingerprints unchanged",
            "All 21 approved revision fingerprints verified"
        )
        .replace(
            "ORIGINAL FILES VERIFIED: 21",
            "REVISED BASELINE FILES VERIFIED: 21"
        );

    const temporaryDirectory = fs.mkdtempSync(
        path.join(__dirname, ".revision-runtime-")
    );

    // Keep the temporary verifier in scripts so its
    // existing relative imports continue to resolve.

    const temporaryVerifier = path.join(
        __dirname,
        path.basename(temporaryDirectory) + ".js"
    );

    try {

        fs.writeFileSync(
            temporaryVerifier,
            revisedSource,
            { flag: "wx" }
        );

        const result = spawnSync(
            process.execPath,
            [temporaryVerifier, "--after-cleanup"],
            {
                cwd: backend,
                encoding: "utf8",
                timeout: 60000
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
            "Runtime integrity verification failed"
        );

        assert.ok(
            result.stdout.includes(
                "10 FINAL INTEGRITY CHECKS PASSED"
            )
        );

    } finally {

        fs.rmSync(temporaryVerifier, { force: true });
        fs.rmdirSync(temporaryDirectory);
    }

    assert.equal(
        hash(fs.readFileSync(originalPath)),
        hash(originalBytes)
    );

    assert.equal(
        hash(fs.readFileSync(revisionPath)),
        hash(revisionBytes)
    );

    assert.equal(
        hash(fs.readFileSync(verifierPath)),
        hash(verifierBytes)
    );

    assert.equal(
        hash(fs.readFileSync(auditPath)),
        hash(auditBytes)
    );

    console.log("==============================");
    console.log("ORIGINAL BASELINE PRESERVED");
    console.log("ORIGINAL VERIFIER PRESERVED");
    console.log("UNCHANGED ORIGINAL FINGERPRINTS: 20");
    console.log("APPROVED REVISIONS: 1");
    console.log("REVISED FINGERPRINTS VERIFIED: 21");
    console.log("F.3.6 RUNTIME INTEGRITY PASSED");
    console.log("==============================");
}

try {
    main();
} catch (error) {
    console.error("VERIFICATION FAILED:", error.message);
    process.exitCode = 1;
}
