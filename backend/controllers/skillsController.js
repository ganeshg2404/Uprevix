const { pool } = require("../config/db");

// ========================================
// ERROR HANDLER
// ========================================

function handleError(res, error) {

    if (error.code === "ER_DUP_ENTRY") {

        return res.status(409).json({

            success: false,
            message: "Skill already exists"

        });

    }

    if (error.code === "ER_NO_REFERENCED_ROW_2") {

        return res.status(404).json({

            success: false,
            message: "Referenced record not found"

        });

    }

    console.error(
        "Skills API error:",
        error.code || error.name
    );

    return res.status(500).json({

        success: false,
        message: "Unable to process skill request"

    });

}

// ========================================
// FETCH MY SKILLS
// ========================================

async function getMySkills(req, res) {

    try {

        const [skills] = await pool.execute(

            `SELECT
                us.id,
                us.skill_id AS skillId,
                s.name,
                s.category,
                s.description,
                us.skill_type AS type,
                us.skill_level AS level,
                us.created_at AS createdAt

             FROM user_skills us

             INNER JOIN skills s
                ON s.id = us.skill_id

             WHERE us.user_id = ?

             ORDER BY s.name ASC`,

            [req.user.id]

        );

        const learningSkills = skills.filter(
            skill => skill.type === "learning"
        );

        const teachingSkills = skills.filter(
            skill => skill.type === "teaching"
        );

        return res.status(200).json({

            success: true,

            total: skills.length,

            learningCount: learningSkills.length,

            teachingCount: teachingSkills.length,

            learningSkills,

            teachingSkills

        });

    } catch (error) {

        return handleError(res, error);

    }

}

// ========================================
// ADD SKILL
// ========================================

async function addMySkill(req, res) {

    const userId = req.user.id;

    const { skillId, type, level } = req.body;

    try {

        const [skills] = await pool.execute(

            `SELECT id, name, category
             FROM skills
             WHERE id = ?
             LIMIT 1`,

            [skillId]

        );

        if (!skills.length) {

            return res.status(404).json({

                success: false,
                message: "Skill not found"

            });

        }

        const [result] = await pool.execute(

            `INSERT INTO user_skills
                (user_id, skill_id, skill_type, skill_level)

             VALUES (?, ?, ?, ?)`,

            [userId, skillId, type, level]

        );

        return res.status(201).json({

            success: true,

            message: "Skill added successfully",

            skill: {

                id: result.insertId,

                skillId,

                name: skills[0].name,

                category: skills[0].category,

                type,

                level

            }

        });

    } catch (error) {

        return handleError(res, error);

    }

}

// ========================================
// UPDATE SKILL
// ========================================

async function updateMySkill(req, res) {

    const userId = req.user.id;

    const skillRecordId = req.params.id;

    try {

        const updates = [];
        const values = [];

        if (req.body.type !== undefined) {

            updates.push("skill_type = ?");

            values.push(req.body.type);

        }

        if (req.body.level !== undefined) {

            updates.push("skill_level = ?");

            values.push(req.body.level);

        }

        if (!updates.length) {

            return res.status(400).json({

                success: false,
                message: "No changes provided"

            });

        }

        values.push(skillRecordId, userId);

        const [result] = await pool.execute(

            `UPDATE user_skills

             SET ${updates.join(", ")}

             WHERE id = ?
                AND user_id = ?`,

            values

        );

        if (!result.affectedRows) {

            return res.status(404).json({

                success: false,
                message: "Skill record not found"

            });

        }

        return res.status(200).json({

            success: true,
            message: "Skill updated successfully"

        });

    } catch (error) {

        return handleError(res, error);

    }

}

// ========================================
// DELETE SKILL
// ========================================

async function deleteMySkill(req, res) {

    try {

        const [result] = await pool.execute(

            `DELETE FROM user_skills

             WHERE id = ?
                AND user_id = ?`,

            [req.params.id, req.user.id]

        );

        if (!result.affectedRows) {

            return res.status(404).json({

                success: false,
                message: "Skill record not found"

            });

        }

        return res.status(200).json({

            success: true,
            message: "Skill removed successfully"

        });

    } catch (error) {

        return handleError(res, error);

    }

}

// ========================================
// GET SAVED SKILLS
// ========================================

async function getSavedSkills(req, res) {

    try {

        const [skills] = await pool.execute(

            `SELECT
                s.id,
                s.name,
                s.category,
                s.description,
                ss.created_at AS savedAt

             FROM saved_skills ss

             INNER JOIN skills s
                ON s.id = ss.skill_id

             WHERE ss.user_id = ?

             ORDER BY ss.created_at DESC`,

            [req.user.id]

        );

        return res.status(200).json({

            success: true,

            total: skills.length,

            data: skills

        });

    } catch (error) {

        return handleError(res, error);

    }

}

// ========================================
// SAVE SKILL
// ========================================

async function saveSkill(req, res) {

    try {

        const skillId = req.params.id;

        const [skills] = await pool.execute(

            `SELECT id
             FROM skills
             WHERE id = ?`,

            [skillId]

        );

        if (!skills.length) {

            return res.status(404).json({

                success: false,
                message: "Skill not found"

            });

        }

        try {

            await pool.execute(

                `INSERT INTO saved_skills
                    (user_id, skill_id)

                 VALUES (?, ?)`,

                [req.user.id, skillId]

            );

        } catch (error) {

            if (error.code !== "ER_DUP_ENTRY") {

                throw error;

            }

        }

        return res.status(200).json({

            success: true,

            message: "Skill saved successfully",

            skillId,

            saved: true

        });

    } catch (error) {

        return handleError(res, error);

    }

}

// ========================================
// UNSAVE SKILL
// ========================================

async function unsaveSkill(req, res) {

    try {

        await pool.execute(

            `DELETE FROM saved_skills

             WHERE user_id = ?
                AND skill_id = ?`,

            [req.user.id, req.params.id]

        );

        return res.status(200).json({

            success: true,

            message: "Skill removed from saved list",

            saved: false

        });

    } catch (error) {

        return handleError(res, error);

    }

}

module.exports = {

    getMySkills,
    addMySkill,
    updateMySkill,
    deleteMySkill,
    getSavedSkills,
    saveSkill,
    unsaveSkill

};