const {
    body,
    validationResult
} = require("express-validator");

const allowedFields = [
    "name",
    "headline",
    "bio",
    "experience",
    "goal",
    "availability",
    "interests"
];

// ========================================
// VALIDATE PROFILE FIELDS
// ========================================

const profileValidation = [

    body().custom(value => {

        if (
            !value ||
            typeof value !== "object" ||
            Array.isArray(value)
        ) {
            throw new Error("Invalid profile data");
        }

        const fields = Object.keys(value);

        if (fields.length === 0) {
            throw new Error("No profile fields provided");
        }

        if (fields.some(field => !allowedFields.includes(field))) {
            throw new Error("Unsupported profile field");
        }

        return true;

    }),

    body("name")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage("Name must contain 2 to 100 characters"),

    body("headline")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 150 })
        .withMessage("Headline cannot exceed 150 characters"),

    body("bio")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage("Bio cannot exceed 1000 characters"),

    body("experience")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 }),

    body("goal")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 255 }),

    body("availability")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 150 }),

    body("interests")
        .optional()
        .isArray({ max: 15 })
        .withMessage("Maximum 15 interests are allowed"),

    body("interests.*")
        .isString()
        .bail()
        .trim()
        .isLength({ min: 1, max: 50 })

];

// ========================================
// VALIDATION ERROR HANDLER
// ========================================

function handleProfileValidation(req, res, next) {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

        return res.status(400).json({

            success: false,

            message: "Profile validation failed",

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

    profileValidation,
    handleProfileValidation

};