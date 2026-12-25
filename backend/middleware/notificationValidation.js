const {
    param,
    query,
    validationResult
} = require("express-validator");

const {
    NOTIFICATION_CATEGORIES
} = require("../utils/notificationHelpers");

// ========================================
// VALID NOTIFICATION ID
// ========================================

const MAX_NOTIFICATION_ID =
    18446744073709551615n;

const isValidNotificationId = (value) => {

    if (
        typeof value !== "string" ||
        !/^[1-9][0-9]{0,19}$/.test(value)
    ) {
        return false;
    }

    return BigInt(value) <= MAX_NOTIFICATION_ID;
};

// ========================================
// NOTIFICATION ID VALIDATION
// ========================================

const notificationIdValidation = [

    param("id")
        .custom(isValidNotificationId)
        .withMessage("Invalid notification ID")

];

// ========================================
// PAGINATION VALIDATION
// ========================================

const paginationValidation = [

    query("page")
        .optional()
        .isString()
        .bail()
        .isInt({
            min: 1,
            max: 10000
        })
        .withMessage(
            "Page must be between 1 and 10000"
        )
        .toInt(),

    query("limit")
        .optional()
        .isString()
        .bail()
        .isInt({
            min: 1,
            max: 100
        })
        .withMessage(
            "Limit must be between 1 and 100"
        )
        .toInt()

];

// ========================================
// CATEGORY FILTER VALIDATION
// ========================================

const categoryValidation = [

    query("category")
        .optional()
        .isString()
        .bail()
        .isIn([
            "all",
            ...NOTIFICATION_CATEGORIES
        ])
        .withMessage(
            "Invalid notification category"
        )

];

// ========================================
// READ STATUS FILTER VALIDATION
// ========================================

const statusValidation = [

    query("status")
        .optional()
        .isString()
        .bail()
        .isIn([
            "all",
            "read",
            "unread"
        ])
        .withMessage(
            "Status must be all, read or unread"
        )

];

// ========================================
// GET NOTIFICATIONS VALIDATION
// ========================================

const listNotificationsValidation = [

    ...paginationValidation,
    ...categoryValidation,
    ...statusValidation

];

// ========================================
// MARK SINGLE NOTIFICATION AS READ
// ========================================

const markNotificationReadValidation = [

    ...notificationIdValidation

];

// ========================================
// DELETE SINGLE NOTIFICATION
// ========================================

const deleteNotificationValidation = [

    ...notificationIdValidation

];

// ========================================
// VALIDATION ERROR HANDLER
// ========================================

const handleNotificationValidation = (
    req,
    res,
    next
) => {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

        return res.status(400).json({

            success: false,

            message: "Validation failed",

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
// MODULE EXPORTS
// ========================================

module.exports = {

    isValidNotificationId,

    notificationIdValidation,

    paginationValidation,

    categoryValidation,

    statusValidation,

    listNotificationsValidation,

    markNotificationReadValidation,

    deleteNotificationValidation,

    handleNotificationValidation

};