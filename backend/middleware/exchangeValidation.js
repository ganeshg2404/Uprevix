const {
    body,
    param,
    query,
    validationResult
} = require("express-validator");


// Validate allowed request fields
function validateFields(allowedFields) {
    return (req, res, next) => {

        if (
            !req.body ||
            typeof req.body !== "object" ||
            Array.isArray(req.body)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request body"
            });
        }

        const unknownFields = Object.keys(
            req.body
        ).filter(
            field => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                success: false,
                message: "Unknown request fields",
                fields: unknownFields
            });
        }

        next();
    };
}


// Send exchange request validation
const createExchangeValidation = [

    validateFields([
        "receiverId",
        "learnSkillId",
        "teachSkillId",
        "message"
    ]),

    body("receiverId")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid receiver ID")
        .bail()
        .toInt(),

    body("learnSkillId")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid learning skill ID")
        .bail()
        .toInt(),

    body("teachSkillId")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid teaching skill ID")
        .bail()
        .toInt(),

    body("message")
        .optional()
        .isString()
        .withMessage("Message must be text")
        .bail()
        .trim()
        .isLength({ max: 500 })
        .withMessage(
            "Message cannot exceed 500 characters"
        )
];


// Validate exchange request ID
const exchangeIdValidation = [

    param("id")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid exchange request ID")
        .bail()
        .toInt()
];


// Accept or reject exchange request
const respondExchangeValidation = [

    ...exchangeIdValidation,

    validateFields(["status"]),

    body("status")
        .isString()
        .bail()
        .isIn(["accepted", "rejected"])
        .withMessage(
            "Status must be accepted or rejected"
        )
];


// Filter exchange requests
const listExchangeValidation = [

    query("direction")
        .optional()
        .isString()
        .bail()
        .isIn([
            "all",
            "incoming",
            "outgoing"
        ])
        .withMessage("Invalid request direction"),

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn([
            "all",
            "pending",
            "accepted",
            "rejected",
            "cancelled",
            "completed"
        ])
        .withMessage("Invalid request status")
];


// Handle validation errors
function handleExchangeValidation(
    req,
    res,
    next
) {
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
    createExchangeValidation,
    exchangeIdValidation,
    respondExchangeValidation,
    listExchangeValidation,
    handleExchangeValidation
};