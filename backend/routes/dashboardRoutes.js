const express = require("express");

const {

    getDashboardStats,

    getDashboardMatches,

    getDashboardSessions,

    getDashboardExchanges,

    getDashboardActivity,

    getDashboardProfileCompletion

} = require("../controllers/dashboardController");

const {

    requireAuth

} = require("../middleware/authMiddleware");

const {

    preventDashboardCache,

    requireDashboardDemo

} = require("../utils/dashboardHelpers");

const {

    validateDashboardOrigin,

    validateDashboardQuery

} = require("../middleware/dashboardValidation");

const router = express.Router();

// ========================================
// DASHBOARD SECURITY
// ========================================

router.use(preventDashboardCache);

router.use(requireAuth);

router.use(requireDashboardDemo);

router.use(validateDashboardOrigin);

router.use(validateDashboardQuery);

// ========================================
// DASHBOARD ROUTES
// ========================================

// Default dashboard statistics

router.get(

    "/",

    getDashboardStats

);

// Dashboard statistics

router.get(

    "/stats",

    getDashboardStats

);

// Recommended skill matches

router.get(

    "/matches",

    getDashboardMatches

);

// Upcoming sessions

router.get(

    "/sessions",

    getDashboardSessions

);

// Recent exchange requests

router.get(

    "/exchanges",

    getDashboardExchanges

);

// Recent activity

router.get(

    "/activity",

    getDashboardActivity

);

// Profile completion

router.get(

    "/profile-completion",

    getDashboardProfileCompletion

);

module.exports = router;