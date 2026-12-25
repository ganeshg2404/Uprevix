const {
    body,
    param,
    validationResult
} = require("express-validator");

// ========================================
// ALLOWED VALUES
// ========================================

const skillTypes = [
    "learning",
    "teaching"
];

const skillLevels = [
    "beginner",
    "intermediate",
    "advanced"
];

// ========================================
// ALLOWED FIELDS
// ========================================

function validateFields(allowed) {

    return body().custom(value => {

        if (
            !value ||
            typeof value !== "object" ||
            Array.isArray(value)
        ) {
            throw new Error("Invalid skill data");
        }

        const keys = Object.keys(value);

        if (!keys.length) {
            throw new Error("No skill data provided");
        }

        if (keys.some(key => !allowed.includes(key))) {
            throw new Error("Unsupported skill field");
        }

        return true;

    });

}

// ========================================
// ADD SKILL VALIDATION
// ========================================

const addSkillValidation = [

    validateFields(["skillId", "type", "level"]),

    body("skillId")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid skill ID")
        .toInt(),

    body("type")
        .isString()
        .bail()
        .isIn(skillTypes)
        .withMessage("Invalid skill type"),

    body("level")
        .isString()
        .bail()
        .isIn(skillLevels)
        .withMessage("Invalid skill level")

];

// ========================================
// UPDATE SKILL VALIDATION
// ========================================

const updateSkillValidation = [

    validateFields(["type", "level"]),

    body("type")
        .optional()
        .isString()
        .bail()
        .isIn(skillTypes)
        .withMessage("Invalid skill type"),

    body("level")
        .optional()
        .isString()
        .bail()
        .isIn(skillLevels)
        .withMessage("Invalid skill level")

];

// ========================================
// ID VALIDATION
// ========================================

const skillIdValidation = [

    param("id")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid skill ID")
        .toInt()

];

// ========================================
// VALIDATION ERROR HANDLER
// ========================================

function handleSkillsValidation(req, res, next) {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

        return res.status(400).json({

            success: false,

            message: "Skill validation failed",

            errors: errors.array({
                onlyFirstError: true
            }).map(error => ({

                field: error.path,
                message: error.msg

            }))

        });

    }

    next();

}

module.exports = {

    addSkillValidation,
    updateSkillValidation,
    skillIdValidation,
    handleSkillsValidation

};