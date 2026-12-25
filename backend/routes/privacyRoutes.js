
const express = require("express");

const router = express.Router();

// ========================================
// CONTROLLERS
// ========================================

const {
    getBlockedUsers,
    blockUser,
    unblockUser,
    getHiddenProfiles,
    hideProfile,
    unhideProfile
} = require("../controllers/privacyController");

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
    listPrivacyValidation,
    blockUserValidation,
    unblockUserValidation,
    hideUserValidation,
    unhideUserValidation,
    preventSelfTargeting,
    handlePrivacyValidation
} = require("../middleware/privacyValidation");

const {
    requireSettingsJson
} = require("../middleware/settingsValidation");

// ========================================
// SECURITY HELPERS
// ========================================

const {
    requirePrivacyDemo,
    preventPrivacyCache
} = require("../utils/privacyHelpers");

// ========================================
// GLOBAL ROUTE MIDDLEWARE
// ========================================

router.use(preventPrivacyCache);

router.use(requireAuth);

router.use(requirePrivacyDemo);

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
// GET BLOCKED USERS
// GET /api/privacy/blocked
// ========================================

router.get(
    "/blocked",
    listPrivacyValidation,
    handlePrivacyValidation,
    getBlockedUsers
);

// ========================================
// BLOCK USER
// POST /api/privacy/blocked/:targetId
// ========================================

router.post(
    "/blocked/:targetId",
    requireSettingsJson,
    blockUserValidation,
    handlePrivacyValidation,
    preventSelfTargeting,
    blockUser
);

// ========================================
// UNBLOCK USER
// DELETE /api/privacy/blocked/:targetId
// ========================================

router.delete(
    "/blocked/:targetId",
    requireSettingsJson,
    unblockUserValidation,
    handlePrivacyValidation,
    preventSelfTargeting,
    unblockUser
);

// ========================================
// GET HIDDEN PROFILES
// GET /api/privacy/hidden
// ========================================

router.get(
    "/hidden",
    listPrivacyValidation,
    handlePrivacyValidation,
    getHiddenProfiles
);

// ========================================
// HIDE PROFILE
// POST /api/privacy/hidden/:targetId
// ========================================

router.post(
    "/hidden/:targetId",
    requireSettingsJson,
    hideUserValidation,
    handlePrivacyValidation,
    preventSelfTargeting,
    hideProfile
);

// ========================================
// UNHIDE PROFILE
// DELETE /api/privacy/hidden/:targetId
// ========================================

router.delete(
    "/hidden/:targetId",
    requireSettingsJson,
    unhideUserValidation,
    handlePrivacyValidation,
    preventSelfTargeting,
    unhideProfile
);

// ========================================
// EXPORT ROUTER
// ========================================

module.exports = router;
