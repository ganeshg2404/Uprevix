
const { body, validationResult } = require("express-validator");

const {
    isValidSettingsPayload
} = require("../utils/settingsHelpers");

// ========================================
// UPDATE SETTINGS VALIDATION
// ========================================

const updateSettingsValidation = [

    body()
        .custom((value) => {

            if (!isValidSettingsPayload(value)) {
                throw new Error(
                    "Provide valid settings fields with boolean values"
                );
            }

            return true;
        })
];

// ========================================
// RESET SETTINGS VALIDATION
// ========================================

const resetSettingsValidation = [

    body()
        .custom((value) => {

            if (
                !value ||
                typeof value !== "object" ||
                Array.isArray(value) ||
                Object.keys(value).length !== 1 ||
                value.confirm !== true
            ) {
                throw new Error(
                    "Settings reset requires confirm: true"
                );
            }

            return true;
        })
];

// ========================================
// REQUIRE JSON REQUEST
// ========================================

const requireSettingsJson = (req, res, next) => {

    if (!req.is("application/json")) {

        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    next();
};

// ========================================
// HANDLE VALIDATION ERRORS
// ========================================

const handleSettingsValidation = (req, res, next) => {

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
    updateSettingsValidation,
    resetSettingsValidation,
    requireSettingsJson,
    handleSettingsValidation
};
