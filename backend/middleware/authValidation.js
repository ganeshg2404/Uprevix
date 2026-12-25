const {
    body,
    validationResult
} = require("express-validator");

// ========================================
// REGISTRATION VALIDATION
// ========================================

const registerValidation = [

    body("name")
        .isString()
        .withMessage("Name must be text")
        .bail()
        .trim()
        .isLength({ min: 2, max: 100 })
        .withMessage(
            "Name must contain 2 to 100 characters"
        ),

    body("email")
        .isString()
        .bail()
        .trim()
        .isLength({ max: 254 })
        .bail()
        .isEmail()
        .withMessage("Enter a valid email address")
        .bail()
        .customSanitizer(value => value.toLowerCase()),

    body("password")
        .isString()
        .withMessage("Password is required")
        .bail()
        .isLength({ min: 12 })
        .withMessage(
            "Password must contain at least 12 characters"
        )
        .bail()
        .custom(value => {

            if (Buffer.byteLength(value, "utf8") > 72) {

                throw new Error(
                    "Password cannot exceed 72 bytes"
                );

            }

            return true;

        })

];

// ========================================
// VALIDATION ERROR HANDLER
// ========================================

function handleValidationErrors(req, res, next) {

    const errors = validationResult(req);

    if (!errors.isEmpty()) {

        return res.status(400).json({

            success: false,

            message: "Validation failed",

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
// ========================================
// LOGIN VALIDATION
// ========================================

const loginValidation = [

    body("email")
        .isString()
        .bail()
        .trim()
        .isLength({ max: 254 })
        .bail()
        .isEmail()
        .withMessage("Enter a valid email address")
        .bail()
        .customSanitizer(value => value.toLowerCase()),

    body("password")
        .isString()
        .withMessage("Password is required")
        .bail()
        .notEmpty()
        .withMessage("Password is required")
        .bail()
        .custom(value => {

            if (Buffer.byteLength(value, "utf8") > 72) {

                throw new Error("Invalid password length");

            }

            return true;

        })

];

module.exports = {

    registerValidation,
    loginValidation,
    handleValidationErrors

};