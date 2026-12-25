
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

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

const target = "tests/sessionInvalidation.test.js";

const originalFingerprint =
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const approvedFingerprint =
    "7b371e4d3d7a83071ce1bd6676e02028732b97268c23c894c5c498027168acff";

function hash(value) {
    return crypto
        .createHash("sha256")
        .update(value)
        .digest("hex");
}

function main() {

    assert.ok(
        process.argv.includes("--approved"),
        "Explicit revision approval required"
    );

    const originalBytes = fs.readFileSync(originalPath);
    const originalHash = hash(originalBytes);
    const original = JSON.parse(originalBytes.toString("utf8"));

    assert.equal(original.database, "uprevix");
    assert.equal(Object.keys(original.files).length, 21);
    assert.equal(Object.keys(original.tables).length, 15);

    assert.equal(
        original.files[target],
        originalFingerprint
    );

    let unchanged = 0;
    let reviewed = 0;

    for (const [file, expected] of
        Object.entries(original.files)) {

        const actual = hash(
            fs.readFileSync(path.resolve(backend, file))
        );

        if (file === target) {

            assert.equal(actual, approvedFingerprint);

            reviewed++;

            console.log("REVIEWED:", file);

        } else {

            assert.equal(
                actual,
                expected,
                "Unexpected modification: " + file
            );

            unchanged++;

            console.log("UNCHANGED:", file);
        }
    }

    assert.equal(unchanged, 20);
    assert.equal(reviewed, 1);

    const revised = JSON.parse(
        JSON.stringify(original)
    );

    revised.files[target] = approvedFingerprint;

    assert.deepEqual(
        revised.tables,
        original.tables
    );

    const restored = JSON.parse(
        JSON.stringify(revised)
    );

    restored.files[target] = originalFingerprint;

    assert.deepEqual(restored, original);

    const revisionBytes = JSON.stringify(
        revised,
        null,
        4
    ) + "\n";

    const audit = {
        project: "Uprevix",
        phase: "76.5.11-F.3.5",
        revision: 1,
        createdAt: new Date().toISOString(),
        authorization: "Explicit owner approval",
        reason: "Previously empty session test file now contains reviewed regression tests",
        historicalAuthorizationVerified: false,
        originalBaselineSHA256: originalHash,
        revisedBaselineSHA256: hash(revisionBytes),
        changedFile: target,
        previousFingerprint: originalFingerprint,
        approvedFingerprint,
        unchangedFileFingerprints: unchanged,
        revisedFileFingerprints: reviewed,
        unchangedTableBaselineEntries: 15,
        runtimeIntegrityVerified: false
    };

    assert.ok(!fs.existsSync(revisionPath),
        "Revision already exists");

    assert.ok(!fs.existsSync(auditPath),
        "Audit already exists");

    fs.writeFileSync(
        revisionPath,
        revisionBytes,
        { flag: "wx" }
    );

    fs.writeFileSync(
        auditPath,
        JSON.stringify(audit, null, 4) + "\n",
        { flag: "wx" }
    );

    assert.equal(
        hash(fs.readFileSync(originalPath)),
        originalHash
    );

    console.log("==============================");
    console.log("ORIGINAL BASELINE PRESERVED");
    console.log("UNCHANGED FILE FINGERPRINTS: 20");
    console.log("APPROVED FINGERPRINT REVISIONS: 1");
    console.log("TABLE BASELINE ENTRIES PRESERVED: 15");
    console.log("REVISION AND AUDIT CREATED");
    console.log("RUNTIME INTEGRITY: PENDING");
    console.log("==============================");
}

try {
    main();
} catch (error) {
    console.error("REVISION FAILED:", error.message);
    process.exitCode = 1;
}
