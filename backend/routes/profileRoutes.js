const express = require("express");

const {

    getMyProfile,
    updateMyProfile,
    getProfileCompletion

} = require("../controllers/profileController");

const {

    requireAuth

} = require("../middleware/authMiddleware");

const {

    profileValidation,
    handleProfileValidation

} = require("../middleware/profileValidation");

const router = express.Router();

// ========================================
// PROTECT ALL PROFILE ROUTES
// ========================================

router.use(requireAuth);

router.use((req, res, next) => {

    res.set("Cache-Control", "no-store");

    next();

});

// ========================================
// PROFILE ROUTES
// ========================================

router.get(

    "/me",
    getMyProfile

);

router.patch(

    "/me",
    profileValidation,
    handleProfileValidation,
    updateMyProfile

);

router.get(

    "/completion",
    getProfileCompletion

);

module.exports = router;