const express = require("express");

const {
    getMatches
} = require("../controllers/matchingController");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const {
    matchingValidation,
    handleMatchingValidation
} = require("../middleware/matchingValidation");

const router = express.Router();

// Protect all matching routes
router.use(requireAuth);

// Prevent caching of private matching data
router.use((req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
});

// Allow only local fictional test accounts
router.use((req, res, next) => {
    if (
        process.env.NODE_ENV !== "development" ||
        !req.user.email.endsWith("@example.com")
    ) {
        return res.status(403).json({
            success: false,
            message: "Matching is currently in demo mode"
        });
    }

    next();
});

// Get skill matches
router.get(
    "/",
    matchingValidation,
    handleMatchingValidation,
    getMatches
);

module.exports = router;