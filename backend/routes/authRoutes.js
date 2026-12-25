const express = require("express");

const rateLimit = require("express-rate-limit");

const {

    registerUser,
    loginUser,
    logoutUser,
    getCurrentUser

} = require("../controllers/authController");

const {

    registerValidation,
    loginValidation,
    handleValidationErrors

} = require("../middleware/authValidation");

const {

    requireAuth

} = require("../middleware/authMiddleware");

const router = express.Router();

// ========================================
// REGISTRATION RATE LIMIT
// ========================================

const registerLimiter = rateLimit({

    windowMs: 15 * 60 * 1000,

    limit: 10,

    standardHeaders: "draft-7",

    legacyHeaders: false,

    message: {

        success: false,

        message: "Too many registration attempts. Try again later."

    }

});

// ========================================
// LOGIN RATE LIMIT
// ========================================

const loginLimiter = rateLimit({

    windowMs: 15 * 60 * 1000,

    limit: 10,

    standardHeaders: "draft-7",

    legacyHeaders: false,

    skipSuccessfulRequests: true,

    message: {

        success: false,

        message: "Too many login attempts. Try again later."

    }

});

// ========================================
// AUTH ROUTES
// ========================================

router.post(

    "/register",
    registerLimiter,
    registerValidation,
    handleValidationErrors,
    registerUser

);

router.post(

    "/login",
    loginLimiter,
    loginValidation,
    handleValidationErrors,
    loginUser

);

router.post(

    "/logout",
    logoutUser

);

router.get(

    "/me",
    requireAuth,
    getCurrentUser

);

module.exports = router;