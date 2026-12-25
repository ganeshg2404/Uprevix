"use strict";

const express = require("express");

const {
    adminSecurity
} = require("../middleware/adminSecurity");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const {
    requireAdmin
} = require("../middleware/requireAdmin");

const {
    getCurrentAdmin,
    getAdminDashboardStatistics
} = require("../controllers/adminController");

const {
    getUsers,
    getUserDetails
} = require("../controllers/adminUserController");

const {
    validateSuspendUser,
    validateRestoreUser
} = require("../middleware/adminUserStatusValidation");

const {
    suspendUserController,
    restoreUserController
} = require("../controllers/adminUserStatusController");

const router = express.Router();

// ========================================
// ADMIN SECURITY MIDDLEWARE
// ========================================

router.use(adminSecurity);

router.use(requireAuth);

router.use(requireAdmin);

// ========================================
// CURRENT ADMIN ACCOUNT
// ========================================

router.get(
    "/me",
    getCurrentAdmin
);

// ========================================
// ADMIN DASHBOARD STATISTICS
// ========================================

router.get(
    "/stats",
    getAdminDashboardStatistics
);
// ========================================
// STEP 76.4.8
// ADMIN USER MANAGEMENT ROUTES
// ========================================

// List, search, filter and paginate users.

router.get("/users", getUsers);

// Fetch restricted individual user details.

router.get("/users/:id", getUserDetails);
// ========================================
// UNKNOWN ADMIN ENDPOINT
// ========================================

// ========================================
// ADMIN USER STATUS MANAGEMENT
// ========================================

router.patch(
    "/users/:id/suspend",
    validateSuspendUser,
    suspendUserController
);

router.patch(
    "/users/:id/restore",
    validateRestoreUser,
    restoreUserController
);

router.use((req, res) => {

    return res.status(404).json({

        success: false,

        message: "Admin endpoint not found"

    });

});

module.exports = router;