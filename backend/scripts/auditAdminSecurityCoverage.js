"use strict";

const fs = require("node:fs");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");

const baselinePath =
    "../database/admin-security-baseline.json";

const baseline = JSON.parse(
    fs.readFileSync(baselinePath, "utf8")
);

function hash(value) {

    return crypto.createHash("sha256")
        .update(value)
        .digest("hex");
}

function verifySyntax(file) {

    const result = spawnSync(
        process.execPath,
        ["--check", file],
        {
            encoding: "utf8"
        }
    );

    assert.equal(
        result.status,
        0,
        "Syntax verification failed: " + file
    );
}

assert.equal(
    baseline.stage,
    "76.5.11-A"
);

assert.equal(
    baseline.database,
    "uprevix"
);

assert.equal(
    Object.keys(baseline.securityFiles).length,
    19
);

console.log("PASS: Security baseline verified");

// ========================================
// SOURCE INTEGRITY AND SYNTAX
// ========================================

for (const [file, expected] of
    Object.entries(baseline.securityFiles)) {

    assert.equal(
        hash(fs.readFileSync(file)),
        expected,
        "Source changed: " + file
    );

    verifySyntax(file);
}

console.log("PASS: All 19 security source files unchanged");

console.log("PASS: All 19 security source syntax checks");

// ========================================
// TEST INVENTORY
// ========================================

const testFiles = fs.readdirSync("tests")
    .filter(file => file.endsWith(".test.js"))
    .sort();

assert.deepEqual(
    testFiles,
    baseline.testFiles
);

console.log("PASS: Test inventory unchanged");

const relevantFiles = testFiles.filter(file =>
    /admin|moderation|sessionInvalidation|socket/i
        .test(file)
);

assert.ok(relevantFiles.length > 0);

const inventory = [];

for (const file of relevantFiles) {

    const location = "tests/" + file;

    verifySyntax(location);

    const source = fs.readFileSync(
        location,
        "utf8"
    );

    const titles = [];

    const pattern =
        /\btest\s*\(\s*(["'`])([^"'`\r\n]+)\1\s*,/g;

    for (const match of source.matchAll(pattern)) {

        titles.push(match[2]);
    }

    inventory.push({

        file,

        fingerprint: hash(source),

        declaredTestTitles: titles.length,

        titles
    });
}

console.log("PASS: Relevant test syntax checks");

// ========================================
// COVERAGE CLASSIFICATION
// ========================================

const categories = [

    {
        name: "Authentication",
        pattern: /jwt|token|authentication|expired|session version/i
    },

    {
        name: "Authorization",
        pattern: /admin|authorization|role|permission|forbidden/i
    },

    {
        name: "Request security",
        pattern: /origin|content.type|cross.site|validation|invalid input/i
    },

    {
        name: "Account protection",
        pattern: /self|target|deleted|eligible|suspended/i
    },

    {
        name: "Transaction safety",
        pattern: /transaction|rollback|commit|atomic/i
    },

    {
        name: "Concurrency",
        pattern: /concurren|deadlock|lock|race|simultaneous/i
    },

    {
        name: "Idempotency",
        pattern: /idempoten|duplicate|repeat|unchanged|no.op/i
    },

    {
        name: "Socket security",
        pattern: /socket|disconnect|revalidation/i
    },

    {
        name: "Response privacy",
        pattern: /privacy|sensitive|expos|password|private|leak/i
    },

    {
        name: "Error handling",
        pattern: /failure|error|unavailable|reject/i
    },

    {
        name: "Environment restrictions",
        pattern: /environment|local|production|loopback/i
    }
];

const coverage = categories.map(category => {

    const matches = [];

    for (const suite of inventory) {

        for (const title of suite.titles) {

            if (category.pattern.test(title)) {

                matches.push({

                    file: suite.file,

                    title
                });
            }
        }
    }

    return {

        category: category.name,

        candidateTests: matches.length,

        matches
    };
});

console.log("PASS: Coverage candidates classified");

// ========================================
// DISPLAY AUDIT RESULTS
// ========================================

console.log("\nSECURITY TEST INVENTORY");

for (const suite of inventory) {

    console.log(
        suite.file +
        " : " +
        suite.declaredTestTitles +
        " declared test titles"
    );
}

console.log("\nCOVERAGE CANDIDATES");

for (const category of coverage) {

    console.log(
        category.category +
        " : " +
        category.candidateTests
    );
}

const totalTitles = inventory.reduce(
    (sum, suite) =>
        sum + suite.declaredTestTitles,
    0
);

// ========================================
// SAVE LOCAL AUDIT REPORT
// ========================================

const report = {

    stage: "76.5.11-A.2",

    createdAt: new Date().toISOString(),

    method: "Static test-title inventory",

    limitations: [
        "Test titles are not proof of assertion coverage",
        "Dynamic and nested tests may not be counted",
        "Categories can overlap",
        "No tests were executed"
    ],

    securitySourceFiles: 19,

    totalTestSuites: testFiles.length,

    relevantTestSuites: relevantFiles.length,

    totalDeclaredTitles: totalTitles,

    inventory,

    coverage
};

const reportPath =
    "../database/admin-security-coverage.json";

fs.writeFileSync(
    reportPath,
    JSON.stringify(report, null, 2),
    {
        flag: "wx",
        mode: 0o600
    }
);

const saved = JSON.parse(
    fs.readFileSync(reportPath, "utf8")
);

assert.deepEqual(saved, report);

console.log("PASS: Coverage report saved and verified");

console.log("==============================");

console.log("SECURITY SOURCE FILES: 19");

console.log(
    "TOTAL TEST SUITES: " +
    testFiles.length
);

console.log(
    "RELEVANT TEST SUITES: " +
    relevantFiles.length
);

console.log(
    "DECLARED TEST TITLES: " +
    totalTitles
);

console.log(
    "COVERAGE CATEGORIES: " +
    coverage.length
);

console.log("DATABASE WRITES: 0");

console.log("STATIC COVERAGE INVENTORY PASSED");

console.log("==============================");
