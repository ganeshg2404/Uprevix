const { pool } = require("../config/db");


// ========================================
// PARSE INTERESTS
// ========================================

function parseInterests(value) {

    try {

        const interests = typeof value === "string"
            ? JSON.parse(value)
            : value;

        return Array.isArray(interests)
            ? interests
            : [];

    } catch {

        return [];

    }

}

// ========================================
// PROFILE COMPLETION
// ========================================

function calculateCompletion(profile) {

    const fields = {

        name: Boolean(profile.name?.trim()),

        headline: Boolean(profile.headline?.trim()),

        bio: Boolean(profile.bio?.trim()),

        experience: Boolean(profile.experience?.trim()),

        goal: Boolean(profile.goal?.trim()),

        availability: Boolean(profile.availability?.trim()),

        interests: profile.interests.length > 0,

        learningSkills: profile.learningSkills.length > 0,

        teachingSkills: profile.teachingSkills.length > 0

    };

    const completed = Object.values(fields)
        .filter(Boolean).length;

    const total = Object.keys(fields).length;

    return {

        percentage: Math.round(
            (completed / total) * 100
        ),

        completedFields: completed,

        totalFields: total,

        missingFields: Object.keys(fields)
            .filter(key => !fields[key])

    };

}

// ========================================
// FETCH PROFILE DATA
// ========================================

async function fetchProfile(userId, db = pool) {

    const [rows] = await db.execute(

        `SELECT
            u.id,
            u.name,
            u.email,
            u.created_at,
            p.headline,
            p.bio,
            p.avatar_url,
            p.experience,
            p.learning_goal,
            p.availability,
            p.interests,
            p.updated_at

         FROM users u

         LEFT JOIN profiles p
            ON p.user_id = u.id

         WHERE u.id = ?
            AND u.status = 'active'

         LIMIT 1`,

        [userId]

    );

    if (rows.length === 0) {

        return null;

    }

    const user = rows[0];

    // Fetch learning and teaching skills

    const [skills] = await db.execute(

        `SELECT
            us.id,
            us.skill_id,
            s.name,
            s.category,
            us.skill_type,
            us.skill_level

         FROM user_skills us

         INNER JOIN skills s
            ON s.id = us.skill_id

         WHERE us.user_id = ?

         ORDER BY s.name ASC`,

        [userId]

    );

    const profile = {

        id: user.id,

        name: user.name,

        email: user.email,

        headline: user.headline || "",

        bio: user.bio || "",

        avatarUrl: user.avatar_url || null,

        experience: user.experience || "",

        goal: user.learning_goal || "",

        availability: user.availability || "",

        interests: parseInterests(user.interests),

        learningSkills: skills
            .filter(skill =>
                skill.skill_type === "learning"
            )
            .map(skill => ({

                id: skill.id,

                skillId: skill.skill_id,

                name: skill.name,

                category: skill.category,

                level: skill.skill_level

            })),

        teachingSkills: skills
            .filter(skill =>
                skill.skill_type === "teaching"
            )
            .map(skill => ({

                id: skill.id,

                skillId: skill.skill_id,

                name: skill.name,

                category: skill.category,

                level: skill.skill_level

            })),

        createdAt: user.created_at,

        updatedAt: user.updated_at

    };

    profile.completion = calculateCompletion(profile);

    return profile;

}

// ========================================
// GET CURRENT USER PROFILE
// ========================================

async function getMyProfile(req, res) {

    try {

        const profile = await fetchProfile(req.user.id);

        if (!profile) {

            return res.status(404).json({

                success: false,
                message: "Profile not found"

            });

        }

        return res.status(200).json({

            success: true,
            profile

        });

    } catch (error) {

        console.error(
            "Fetch profile error:",
            error.code || error.name
        );

        return res.status(500).json({

            success: false,
            message: "Unable to retrieve profile"

        });

    }

}

// ========================================
// UPDATE CURRENT USER PROFILE
// ========================================

async function updateMyProfile(req, res) {

    const userId = req.user.id;

    let connection;

    let transactionStarted = false;

    try {

        connection = await pool.getConnection();

        await connection.beginTransaction();

        transactionStarted = true;

        // Lock the user record during update

        const [users] = await connection.execute(

            `SELECT id FROM users
             WHERE id = ?
             AND status = 'active'
             FOR UPDATE`,

            [userId]

        );

        if (users.length === 0) {

            await connection.rollback();

            transactionStarted = false;

            return res.status(404).json({

                success: false,
                message: "Account unavailable"

            });

        }

        // Ensure profile exists

        await connection.execute(

            `INSERT INTO profiles
                (user_id, interests)

             VALUES (?, JSON_ARRAY())

             ON DUPLICATE KEY UPDATE
                user_id = user_id`,

            [userId]

        );

        // Update user name separately

        if (req.body.name !== undefined) {

            await connection.execute(

                `UPDATE users
                 SET name = ?
                 WHERE id = ?`,

                [req.body.name, userId]

            );

        }

        // Allowed profile columns

        const fieldMap = {

            headline: "headline",

            bio: "bio",

            experience: "experience",

            goal: "learning_goal",

            availability: "availability",

            interests: "interests"

        };

        const updates = [];

        const values = [];

        for (const [field, column] of
            Object.entries(fieldMap)) {

            if (req.body[field] === undefined) {

                continue;

            }

            updates.push(`${column} = ?`);

            if (field === "interests") {

                const interests = [
                    ...new Set(req.body.interests)
                ];

                values.push(JSON.stringify(interests));

            } else {

                values.push(req.body[field]);

            }

        }

        if (updates.length > 0) {

            values.push(userId);

            await connection.execute(

                `UPDATE profiles

                 SET ${updates.join(", ")}

                 WHERE user_id = ?`,

                values

            );

        }

        const profile = await fetchProfile(
            userId,
            connection
        );

        await connection.commit();

        transactionStarted = false;

        return res.status(200).json({

            success: true,

            message: "Profile updated successfully",

            profile

        });

    } catch (error) {

        if (connection && transactionStarted) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Profile rollback error:",
                    rollbackError.code
                );

            }

        }

        console.error(
            "Update profile error:",
            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message: "Unable to update profile"

        });

    } finally {

        if (connection) {

            connection.release();

        }

    }

}

// ========================================
// GET PROFILE COMPLETION
// ========================================

async function getProfileCompletion(req, res) {

    try {

        const profile = await fetchProfile(req.user.id);

        if (!profile) {

            return res.status(404).json({

                success: false,
                message: "Profile not found"

            });

        }

        return res.status(200).json({

            success: true,

            completion: profile.completion

        });

    } catch (error) {

        console.error(
            "Profile completion error:",
            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message: "Unable to calculate completion"

        });

    }

}

module.exports = {
    getMyProfile,
    updateMyProfile,
    getProfileCompletion,
    fetchProfile,
    calculateCompletion
};