const express = require("express");

const router = express.Router();

// ========================================
// CONTROLLER IMPORTS
// ========================================

const {
    getNotifications,
    getUnreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
    deleteAllNotifications
} = require("../controllers/notificationController");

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
    listNotificationsValidation,
    markNotificationReadValidation,
    deleteNotificationValidation,
    handleNotificationValidation
} = require("../middleware/notificationValidation");

// ========================================
// SECURITY HELPERS
// ========================================

const {
    requireNotificationDemo,
    preventNotificationCache
} = require("../utils/notificationHelpers");

// ========================================
// GLOBAL ROUTE MIDDLEWARE
// ========================================

router.use(preventNotificationCache);

router.use(requireAuth);

router.use(requireNotificationDemo);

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
            message: "Request origin not allowed"
        });
    }

    next();
});

// ========================================
// GET ALL NOTIFICATIONS
// ========================================

router.get(
    "/",
    listNotificationsValidation,
    handleNotificationValidation,
    getNotifications
);

// ========================================
// GET UNREAD NOTIFICATION COUNT
// ========================================

router.get(
    "/unread-count",
    getUnreadNotificationCount
);

// ========================================
// MARK ALL NOTIFICATIONS AS READ
// ========================================

router.patch(
    "/read-all",
    markAllNotificationsRead
);

// ========================================
// MARK SINGLE NOTIFICATION AS READ
// ========================================

router.patch(
    "/:id/read",
    markNotificationReadValidation,
    handleNotificationValidation,
    markNotificationRead
);

// ========================================
// DELETE ALL NOTIFICATIONS
// ========================================

router.delete(
    "/all",

    (req, res, next) => {

        if (!req.is("application/json")) {

            return res.status(415).json({
                success: false,
                message: "JSON request body required"
            });
        }

        next();
    },

    deleteAllNotifications
);

// ========================================
// DELETE SINGLE NOTIFICATION
// ========================================

router.delete(
    "/:id",
    deleteNotificationValidation,
    handleNotificationValidation,
    deleteNotification
);

// ========================================
// EXPORT ROUTER
// ========================================

module.exports = router;