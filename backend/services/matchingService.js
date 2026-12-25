const { pool } = require("../config/db");

const {
    calculateMatch
} = require("../utils/matchingAlgorithm");

const {
    isValidUserId,
    isNotificationDemoAccount
} = require("../utils/notificationHelpers");

const {
    isLocalSettingsEnvironment
} = require("../utils/settingsHelpers");

async function fetchSkillMatches(userId) {

    if (
        !isLocalSettingsEnvironment() ||
        !isValidUserId(userId)
    ) {
        throw new Error("Matching access restricted");
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        const [accounts] = await connection.execute(
            `SELECT id, email, role, status
             FROM users
             WHERE id = ?`,
            [userId]
        );

        if (
            accounts.length !== 1 ||
            !isNotificationDemoAccount(accounts[0])
        ) {
            throw new Error("Account unavailable");
        }

        // Current user's skills

        const [mySkills] = await connection.execute(
            `SELECT
                us.skill_id AS skillId,
                s.name,
                s.category,
                us.skill_type AS type,
                us.skill_level AS level

             FROM user_skills us

             JOIN skills s
                ON s.id = us.skill_id

             WHERE us.user_id = ?`,
            [userId]
        );

        if (mySkills.length === 0) {

            await connection.commit();

            return [];
        }

        // Eligible partners

        const [partners] = await connection.execute(
            `SELECT
                u.id,
                u.name,
                p.headline,
                p.experience

             FROM users u

             LEFT JOIN profiles p
                ON p.user_id = u.id

             WHERE u.id <> ?

             AND u.status = 'active'
             AND u.role = 'user'

             AND u.email IN (?, ?, ?, ?, ?)

             AND NOT EXISTS (
                SELECT 1 FROM blocked_users b
                WHERE
                    (b.user_id = ?
                     AND b.blocked_user_id = u.id)
                OR
                    (b.user_id = u.id
                     AND b.blocked_user_id = ?)
             )

             AND NOT EXISTS (
                SELECT 1 FROM hidden_users h
                WHERE
                    (h.user_id = ?
                     AND h.hidden_user_id = u.id)
                OR
                    (h.user_id = u.id
                     AND h.hidden_user_id = ?)
             )

             ORDER BY u.id`,

            [
                userId,

                "test@example.com",
                "partner-a@example.com",
                "partner-b@example.com",
                "partner-c@example.com",
                "partner-d@example.com",

                userId,
                userId,
                userId,
                userId
            ]
        );

        if (partners.length === 0) {

            await connection.commit();

            return [];
        }

        // Fetch partner skills

        const partnerIds = partners.map(
            partner => partner.id
        );

        const placeholders = partnerIds
            .map(() => "?")
            .join(",");

        const [partnerSkills] =
            await connection.execute(

                `SELECT
                    us.user_id AS userId,
                    us.skill_id AS skillId,
                    s.name,
                    s.category,
                    us.skill_type AS type,
                    us.skill_level AS level

                 FROM user_skills us

                 JOIN skills s
                    ON s.id = us.skill_id

                 WHERE us.user_id IN (` +
                    placeholders + ")",

                partnerIds
            );

        // Group partner skills

        const skillsByUser = new Map();

        for (const skill of partnerSkills) {

            const id = Number(skill.userId);

            if (!skillsByUser.has(id)) {

                skillsByUser.set(id, []);
            }

            skillsByUser.get(id).push(skill);
        }

        // Reuse existing matching algorithm

        const matches = partners.map(partner => {

            const skills =
                skillsByUser.get(
                    Number(partner.id)
                ) || [];

            const result = calculateMatch(
                mySkills,
                skills
            );

            return {

                id: partner.id,
                name: partner.name,
                headline: partner.headline,
                experience: partner.experience,

                matchPercentage:
                    result.matchPercentage,

                matchType:
                    result.matchType,

                isMutual:
                    result.isMutual,

                learningMatches:
                    result.learningMatches,

                teachingMatches:
                    result.teachingMatches,

                totalMatchingSkills:
                    result.totalMatchingSkills
            };
        }).filter(match =>
            match.totalMatchingSkills > 0
        );

        await connection.commit();

        return matches;

    } catch (error) {

        if (connection) {

            try {
                await connection.rollback();
            } catch {
                console.error(
                    "Matching rollback failed"
                );
            }
        }

        throw error;

    } finally {

        if (connection) {
            connection.release();
        }
    }
}

function sortMatches(matches, sort = "highest") {

    const result = [...matches];

    switch (sort) {

        case "lowest":

            result.sort((a, b) =>
                a.matchPercentage -
                    b.matchPercentage ||
                a.id - b.id
            );

            break;

        case "name":

            result.sort((a, b) =>
                a.name.localeCompare(b.name) ||
                a.id - b.id
            );

            break;

        default:

            result.sort((a, b) =>
                b.matchPercentage -
                    a.matchPercentage ||
                b.totalMatchingSkills -
                    a.totalMatchingSkills ||
                a.id - b.id
            );

            break;
    }

    return result;
}

module.exports = {
    fetchSkillMatches,
    sortMatches
};