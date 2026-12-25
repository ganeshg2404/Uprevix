const {
    query,
    validationResult
} = require("express-validator");

const matchingValidation = [

    query("search")
        .optional()
        .isString()
        .withMessage("Search must be text")
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage("Search is too long"),

    query("type")
        .optional()
        .isIn([
            "all",
            "mutual",
            "learning",
            "teaching"
        ])
        .withMessage("Invalid match type"),

    query("minScore")
        .optional()
        .isInt({ min: 0, max: 100 })
        .withMessage("Score must be between 0 and 100")
        .toInt(),

    query("sort")
        .optional()
        .isIn([
            "highest",
            "lowest",
            "name"
        ])
        .withMessage("Invalid sorting option")
];

function handleMatchingValidation(req, res, next) {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            errors: errors.array().map(error => ({
                field: error.path,
                message: error.msg
            }))
        });
    }

    next();
}

module.exports = {
    matchingValidation,
    handleMatchingValidation
};