
const {
    body,
    param,
    query,
    validationResult
} = require("express-validator");

const {
    isValidPrivacyTarget
} = require("../utils/privacyHelpers");

// ========================================
// VALIDATE TARGET USER ID
// ========================================

const isValidTargetId = (value) => {

    if (
        typeof value !== "string" ||
        !/^[1-9][0-9]{0,9}$/.test(value)
    ) {
        return false;
    }

    const id = Number(value);

    return (
        Number.isSafeInteger(id) &&
        id > 0 &&
        id <= 4294967295
    );
};

// ========================================
// TARGET ID VALIDATION
// ========================================

const targetIdValidation = [

    param("targetId")
        .custom(isValidTargetId)
        .withMessage("Invalid target user ID")
];

// ========================================
// PAGINATION VALIDATION
// ========================================

const privacyPaginationValidation = [

    query("page")
        .optional()
        .isString()
        .withMessage("Invalid page")
        .bail()
        .isInt({
            min: 1,
            max: 10000
        })
        .withMessage("Page must be between 1 and 10000"),

    query("limit")
        .optional()
        .isString()
        .withMessage("Invalid limit")
        .bail()
        .isInt({
            min: 1,
            max: 100
        })
        .withMessage("Limit must be between 1 and 100")
];

// ========================================
// EMPTY REQUEST BODY VALIDATION
// ========================================

const emptyPrivacyBodyValidation = [

    body()
        .custom((value) => {

            if (value === undefined) {
                return true;
            }

            if (
                !value ||
                typeof value !== "object" ||
                Array.isArray(value) ||
                Object.keys(value).length !== 0
            ) {
                throw new Error(
                    "Unexpected request body fields"
                );
            }

            return true;
        })
];

// ========================================
// LIST PRIVACY RECORDS VALIDATION
// ========================================

const listPrivacyValidation = [
    ...privacyPaginationValidation
];

// ========================================
// BLOCK USER VALIDATION
// ========================================

const blockUserValidation = [
    ...targetIdValidation,
    ...emptyPrivacyBodyValidation
];

// ========================================
// UNBLOCK USER VALIDATION
// ========================================

const unblockUserValidation = [
    ...targetIdValidation,
    ...emptyPrivacyBodyValidation
];

// ========================================
// HIDE USER VALIDATION
// ========================================

const hideUserValidation = [
    ...targetIdValidation,
    ...emptyPrivacyBodyValidation
];

// ========================================
// UNHIDE USER VALIDATION
// ========================================

const unhideUserValidation = [
    ...targetIdValidation,
    ...emptyPrivacyBodyValidation
];

// ========================================
// PREVENT SELF TARGETING
// ========================================

const preventSelfTargeting = (req, res, next) => {

    const userId = Number(req.user?.id);
    const targetId = Number(req.params.targetId);

    if (!isValidPrivacyTarget(userId, targetId)) {

        return res.status(400).json({
            success: false,
            message: "Invalid privacy target"
        });
    }

    next();
};

// ========================================
// HANDLE VALIDATION ERRORS
// ========================================

const handlePrivacyValidation = (req, res, next) => {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

        return res.status(400).json({
            success: false,
            message: "Validation failed",

            errors: errors.array({
                onlyFirstError: true
            }).map((error) => ({
                field: error.path || "body",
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
    isValidTargetId,
    targetIdValidation,
    privacyPaginationValidation,
    emptyPrivacyBodyValidation,
    listPrivacyValidation,
    blockUserValidation,
    unblockUserValidation,
    hideUserValidation,
    unhideUserValidation,
    preventSelfTargeting,
    handlePrivacyValidation
};
