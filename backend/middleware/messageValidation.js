const {
    body,
    param,
    query,
    validationResult
} = require("express-validator");

// ========================================
// REJECT UNKNOWN BODY FIELDS
// ========================================

const allowBodyFields = (allowedFields) => {
    return (req, res, next) => {
        const requestBody = req.body ?? {};

        if (
            typeof requestBody !== "object" ||
            Array.isArray(requestBody)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid request body"
            });
        }

        const unknownFields = Object.keys(
            requestBody
        ).filter(
            field => !allowedFields.includes(field)
        );

        if (unknownFields.length > 0) {
            return res.status(400).json({
                success: false,
                message: "Unknown request fields"
            });
        }

        next();
    };
};

// ========================================
// CREATE CONVERSATION VALIDATION
// ========================================

const createConversationValidation = [
    allowBodyFields(["exchangeId"]),

    body("exchangeId")
        .isInt({
            min: 1,
            max: 4294967295
        })
        .withMessage("Valid exchange ID is required")
        .bail()
        .toInt()
];

// ========================================
// CONVERSATION ID VALIDATION
// ========================================

const conversationIdValidation = [
    param("id")
        .isInt({
            min: 1,
            max: 4294967295
        })
        .withMessage("Invalid conversation ID")
        .bail()
        .toInt()
];

// ========================================
// SEND MESSAGE VALIDATION
// ========================================

const sendMessageValidation = [
    allowBodyFields(["message"]),

    ...conversationIdValidation,

    body("message")
        .isString()
        .withMessage("Message must be a string")
        .bail()
        .trim()
        .notEmpty()
        .withMessage("Message cannot be empty")
        .bail()
        .isLength({
            min: 1,
            max: 1000
        })
        .withMessage(
            "Message must contain 1 to 1000 characters"
        )
];

// ========================================
// PAGINATION VALIDATION
// ========================================

const paginationValidation = [
    query("page")
        .optional()
        .isInt({
            min: 1,
            max: 10000
        })
        .withMessage("Invalid page number")
        .bail()
        .toInt(),

    query("limit")
        .optional()
        .isInt({
            min: 1,
            max: 100
        })
        .withMessage(
            "Limit must be between 1 and 100"
        )
        .bail()
        .toInt()
];

// ========================================
// CONVERSATION LIST VALIDATION
// ========================================

const listConversationsValidation = [
    ...paginationValidation,

    query("search")
        .optional()
        .isString()
        .withMessage("Search must be a string")
        .bail()
        .trim()
        .isLength({
            max: 100
        })
        .withMessage(
            "Search cannot exceed 100 characters"
        )
];

// ========================================
// MESSAGE HISTORY VALIDATION
// ========================================

const getMessagesValidation = [
    ...conversationIdValidation,
    ...paginationValidation
];

// ========================================
// MARK MESSAGES AS READ VALIDATION
// ========================================

const markMessagesReadValidation = [
    allowBodyFields([]),
    ...conversationIdValidation
];

// ========================================
// VALIDATION ERROR HANDLER
// ========================================

const handleMessageValidation = (
    req,
    res,
    next
) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            message: "Messaging validation failed",
            errors: errors.array({
                onlyFirstError: true
            }).map(error => ({
                field: error.path || error.param,
                message: error.msg
            }))
        });
    }

    next();
};

// ========================================
// EXPORT VALIDATION FUNCTIONS
// ========================================

module.exports = {
    createConversationValidation,
    conversationIdValidation,
    sendMessageValidation,
    paginationValidation,
    listConversationsValidation,
    getMessagesValidation,
    markMessagesReadValidation,
    handleMessageValidation
};