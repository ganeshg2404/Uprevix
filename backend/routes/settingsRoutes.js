
const express = require("express");

const router = express.Router();

// ========================================
// CONTROLLERS
// ========================================

const {
    getSettings,
    updateSettings,
    resetSettings
} = require("../controllers/settingsController");

// ========================================
// AUTHENTICATION
// ========================================

const {
    requireAuth
} = require("../middleware/authMiddleware");

// ========================================
// VALIDATION
// ========================================

const {
    requireSettingsJson,
    updateSettingsValidation,
    resetSettingsValidation,
    handleSettingsValidation
} = require("../middleware/settingsValidation");

// ========================================
// SECURITY HELPERS
// ========================================

const {
    requireSettingsDemo,
    preventSettingsCache
} = require("../utils/settingsHelpers");

// ========================================
// GLOBAL ROUTE MIDDLEWARE
// ========================================

router.use(preventSettingsCache);

router.use(requireAuth);

router.use(requireSettingsDemo);

// ========================================
// LOCAL ORIGIN PROTECTION
// ========================================

const allowedOrigins = new Set([
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:5000",
    "http://127.0.0.1:5000"
]);

router.use((req, res, next) => {

    const origin = req.get("Origin");

    const fetchSite = req.get("Sec-Fetch-Site");

    if (
        (origin && !allowedOrigins.has(origin)) ||
        fetchSite === "cross-site"
    ) {

        return res.status(403).json({
            success: false,
            message: "Request origin is not allowed"
        });
    }

    next();
});

// ========================================
// GET USER SETTINGS
// GET /api/settings
// ========================================

router.get(
    "/",
    getSettings
);

// ========================================
// UPDATE USER SETTINGS
// PATCH /api/settings
// ========================================

router.patch(
    "/",
    requireSettingsJson,
    updateSettingsValidation,
    handleSettingsValidation,
    updateSettings
);

// ========================================
// RESET USER SETTINGS
// POST /api/settings/reset
// ========================================

router.post(
    "/reset",
    requireSettingsJson,
    resetSettingsValidation,
    handleSettingsValidation,
    resetSettings
);

// ========================================
// EXPORT ROUTER
// ========================================

module.exports = router;
