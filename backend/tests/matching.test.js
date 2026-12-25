const test = require("node:test");
const assert = require("node:assert/strict");

const {
    calculateMatch
} = require("../utils/matchingAlgorithm");

const mySkills = [
    {
        skillId: 1,
        name: "Python",
        type: "learning"
    },
    {
        skillId: 2,
        name: "JavaScript",
        type: "teaching"
    }
];

// Test 1: Mutual match
test("Mutual match returns 100%", () => {
    const partnerSkills = [
        { skillId: 1, type: "teaching" },
        { skillId: 2, type: "learning" }
    ];

    const result = calculateMatch(
        mySkills, partnerSkills
    );

    assert.equal(result.matchPercentage, 100);
    assert.equal(result.matchType, "mutual");
    assert.equal(result.isMutual, true);
    assert.equal(result.totalMatchingSkills, 2);
});

// Test 2: Learning match
test("Learning match returns 50%", () => {
    const partnerSkills = [
        { skillId: 1, type: "teaching" }
    ];

    const result = calculateMatch(
        mySkills, partnerSkills
    );

    assert.equal(result.matchPercentage, 50);
    assert.equal(result.matchType, "learning");
    assert.equal(result.isMutual, false);
});

// Test 3: Teaching match
test("Teaching match returns 50%", () => {
    const partnerSkills = [
        { skillId: 2, type: "learning" }
    ];

    const result = calculateMatch(
        mySkills, partnerSkills
    );

    assert.equal(result.matchPercentage, 50);
    assert.equal(result.matchType, "teaching");
    assert.equal(result.isMutual, false);
});

// Test 4: No match
test("Incompatible skills return 0%", () => {
    const partnerSkills = [
        { skillId: 99, type: "teaching" }
    ];

    const result = calculateMatch(
        mySkills, partnerSkills
    );

    assert.equal(result.matchPercentage, 0);
    assert.equal(result.matchType, "none");
    assert.equal(result.totalMatchingSkills, 0);
});

// Test 5: Empty skills
test("Empty skills return 0% without errors", () => {
    const result = calculateMatch([], []);

    assert.equal(result.matchPercentage, 0);
    assert.equal(result.isMutual, false);
    assert.equal(result.matchType, "none");
});

// Test 6: Same skill type
test("Same skill types do not match", () => {
    const partnerSkills = [
        { skillId: 1, type: "learning" },
        { skillId: 2, type: "teaching" }
    ];

    const result = calculateMatch(
        mySkills, partnerSkills
    );

    assert.equal(result.matchPercentage, 0);
    assert.equal(result.matchType, "none");
});