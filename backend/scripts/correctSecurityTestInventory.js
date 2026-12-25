"use strict";

const fs = require("node:fs");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const report = JSON.parse(
    fs.readFileSync(
        "../database/admin-security-coverage.json",
        "utf8"
    )
);

const excluded = [
    "admin.integration.test.js",
    "moderation.test.js",
    "adminUser.integration.test.js",
    "adminUserStatus.integration.test.js",
    "sessionInvalidation.test.js"
];

function hash(value) {
    return crypto.createHash("sha256")
        .update(value)
        .digest("hex");
}

const files = fs.readdirSync("tests")
    .filter(file => file.endsWith(".test.js"))
    .sort();

assert.equal(files.length, 53);

console.log("PASS: Original inventory verified");

for (const file of excluded) {

    const buffer = fs.readFileSync(
        "tests/" + file
    );

    const original = report.inventory.find(
        item => item.file === file
    );

    assert.ok(original);

    assert.equal(
        hash(buffer),
        original.fingerprint
    );

    const source = buffer.toString("utf8");

    assert.doesNotMatch(
        source,
        /\b(?:test|it|describe)\s*\(/
    );

    assert.doesNotMatch(
        source,
        /\bassert\b/
    );

    if (file === "sessionInvalidation.test.js") {

        assert.equal(buffer.length, 0);

    } else {

        assert.match(
            source,
            /Implementation pending/i
        );
    }

    console.log("PASS: Excluded " + file);
}

assert.equal(
    hash(fs.readFileSync(
        "tests/admin.integration.test.js"
    )),
    hash(fs.readFileSync(
        "tests/moderation.test.js"
    ))
);

console.log("PASS: Duplicate placeholder verified");

const candidates = files.filter(
    file => !excluded.includes(file)
);

assert.equal(candidates.length, 48);

const relevantCandidates = report.inventory.filter(
    item => !excluded.includes(item.file)
);

const corrected = {

    stage: "76.5.11-A.3",

    createdAt: new Date().toISOString(),

    originalFileCount: files.length,

    excludedFileCount: excluded.length,

    candidateFileCount: candidates.length,

    relevantCandidateCount:
        relevantCandidates.length,

    excludedFiles: excluded,

    candidateFiles: candidates,

    relevantCandidates,

    limitations: [
        "Candidate suites require assertion inspection",
        "No runtime tests executed",
        "Existing source files preserved"
    ]
};

const destination =
    "../database/admin-security-corrected-inventory.json";

fs.writeFileSync(
    destination,
    JSON.stringify(corrected, null, 2),
    {
        flag: "wx",
        mode: 0o600
    }
);

assert.deepEqual(
    JSON.parse(fs.readFileSync(destination, "utf8")),
    corrected
);

console.log("PASS: Corrected inventory saved");

console.log("==============================");
console.log("ORIGINAL TEST FILES: 53");
console.log("EXCLUDED FILES: 5");
console.log("CANDIDATE TEST SUITES: 48");
console.log(
    "RELEVANT CANDIDATES: " +
    relevantCandidates.length
);
console.log("EXISTING FILES MODIFIED: 0");
console.log("DATABASE WRITES: 0");
console.log("PHASE A.3 PASSED");
console.log("==============================");
