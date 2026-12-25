
const { body, param, query, validationResult } =
    require("express-validator");

// Validate future UTC date
const validateFutureDate = (value) => {
    const utcPattern =
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;

    if (typeof value !== "string" ||
        !utcPattern.test(value)) {
        throw new Error(
            "Scheduled time must be a valid UTC date"
        );
    }

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        throw new Error("Invalid session date");
    }

    const normalized = value.includes(".")
        ? value
        : value.replace("Z", ".000Z");

    if (date.toISOString() !== normalized) {
        throw new Error("Invalid calendar date");
    }

    if (date.getTime() <= Date.now()) {
        throw new Error(
            "Session must be scheduled in the future"
        );
    }

    return true;
};

// Book session validation
const bookSessionValidation = [
    body("exchangeId")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Valid exchange ID is required")
        .toInt(),

    body("skillId")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Valid skill ID is required")
        .toInt(),

    body("scheduledAt")
        .custom(validateFutureDate),

    body("durationMinutes")
        .isInt({ min: 15, max: 120 })
        .withMessage(
            "Duration must be between 15 and 120 minutes"
        )
        .toInt(),

    body("notes")
        .optional()
        .isString()
        .withMessage("Notes must be text")
        .bail()
        .trim()
        .isLength({ max: 1000 })
        .withMessage(
            "Notes cannot exceed 1000 characters"
        )
];

// Session ID validation
const sessionIdValidation = [
    param("id")
        .isInt({ min: 1, max: 4294967295 })
        .withMessage("Invalid session ID")
        .toInt()
];

// Reschedule session validation
const rescheduleSessionValidation = [
    ...sessionIdValidation,

    body("scheduledAt")
        .custom(validateFutureDate),

    body("durationMinutes")
        .optional()
        .isInt({ min: 15, max: 120 })
        .withMessage(
            "Duration must be between 15 and 120 minutes"
        )
        .toInt()
];

// Get sessions filter validation
const listSessionValidation = [
    query("status")
        .optional()
        .isIn([
            "all",
            "upcoming",
            "completed",
            "cancelled"
        ])
        .withMessage("Invalid session status"),

    query("type")
        .optional()
        .isIn([
            "all",
            "learning",
            "teaching"
        ])
        .withMessage("Invalid session type"),

    query("search")
        .optional()
        .isString()
        .bail()
        .trim()
        .isLength({ max: 100 })
        .withMessage(
            "Search cannot exceed 100 characters"
        ),

    query("sort")
        .optional()
        .isIn([
            "earliest",
            "latest"
        ])
        .withMessage("Invalid sorting option")
];

// Handle validation errors
const handleSessionValidation = (req, res, next) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
        return res.status(400).json({
            success: false,
            message: "Session validation failed",
            errors: errors.array({
                onlyFirstError: true
            }).map((error) => ({
                field: error.path,
                message: error.msg
            }))
        });
    }

    next();
};

module.exports = {
    bookSessionValidation,
    sessionIdValidation,
    rescheduleSessionValidation,
    listSessionValidation,
    handleSessionValidation
};
