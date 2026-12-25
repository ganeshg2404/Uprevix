function calculateMatch(currentUserSkills, partnerSkills) {
    const myLearning = currentUserSkills.filter(
        skill => skill.type === "learning"
    );

    const myTeaching = currentUserSkills.filter(
        skill => skill.type === "teaching"
    );

    const partnerLearning = partnerSkills.filter(
        skill => skill.type === "learning"
    );

    const partnerTeaching = partnerSkills.filter(
        skill => skill.type === "teaching"
    );

    // Skills I can learn from the partner
    const learningMatches = myLearning.filter(mySkill =>
        partnerTeaching.some(
            partnerSkill =>
                Number(partnerSkill.skillId) ===
                Number(mySkill.skillId)
        )
    );

    // Skills I can teach the partner
    const teachingMatches = myTeaching.filter(mySkill =>
        partnerLearning.some(
            partnerSkill =>
                Number(partnerSkill.skillId) ===
                Number(mySkill.skillId)
        )
    );

    // Learning match score
    const learningScore = myLearning.length > 0
        ? (learningMatches.length / myLearning.length) * 50
        : 0;

    // Teaching match score
    const teachingScore = myTeaching.length > 0
        ? (teachingMatches.length / myTeaching.length) * 50
        : 0;

    // Final match percentage
    const matchPercentage = Math.round(
        learningScore + teachingScore
    );

    // Check whether both users benefit
    const isMutual =
        learningMatches.length > 0 &&
        teachingMatches.length > 0;

    let matchType = "none";

    if (isMutual) {
        matchType = "mutual";
    } else if (learningMatches.length > 0) {
        matchType = "learning";
    } else if (teachingMatches.length > 0) {
        matchType = "teaching";
    }

    return {
        matchPercentage,
        matchType,
        isMutual,
        learningMatches,
        teachingMatches,
        totalMatchingSkills:
            learningMatches.length + teachingMatches.length
    };
}

module.exports = {
    calculateMatch
};