
const express = require("express");

const router = express.Router();

// Import session controllers
const {
    bookSession,
    getSessions,
    rescheduleSession,
    cancelSession,
    completeSession,
    getSessionStats
} = require("../controllers/sessionController");

// Import validation middleware
const {
    bookSessionValidation,
    sessionIdValidation,
    rescheduleSessionValidation,
    listSessionValidation,
    handleSessionValidation
} = require("../middleware/sessionValidation");

// Import authentication middleware
const {
    requireAuth
} = require("../middleware/authMiddleware");

// Import session security helpers
const {
    requireSessionDemo,
    preventSessionCache
} = require("../utils/sessionHelpers");


// =====================================
// COMMON SECURITY MIDDLEWARE
// =====================================

router.use(preventSessionCache);

router.use(requireAuth);

router.use(requireSessionDemo);


// =====================================
// GET SESSION STATISTICS
// =====================================

router.get(
    "/stats",
    getSessionStats
);


// =====================================
// GET ALL SESSIONS
// =====================================

router.get(
    "/",
    listSessionValidation,
    handleSessionValidation,
    getSessions
);


// =====================================
// BOOK NEW SESSION
// =====================================

router.post(
    "/",
    bookSessionValidation,
    handleSessionValidation,
    bookSession
);


// =====================================
// RESCHEDULE SESSION
// =====================================

router.patch(
    "/:id/reschedule",
    rescheduleSessionValidation,
    handleSessionValidation,
    rescheduleSession
);


// =====================================
// CANCEL SESSION
// =====================================

router.patch(
    "/:id/cancel",
    sessionIdValidation,
    handleSessionValidation,
    cancelSession
);


// =====================================
// COMPLETE SESSION
// =====================================

router.patch(
    "/:id/complete",
    sessionIdValidation,
    handleSessionValidation,
    completeSession
);


// Export router
module.exports = router;
