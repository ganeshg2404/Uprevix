const express = require("express");

const { requireAuth } = require(
    "../middleware/authMiddleware"
);

const {

    getMySkills,
    addMySkill,
    updateMySkill,
    deleteMySkill,
    getSavedSkills,
    saveSkill,
    unsaveSkill

} = require("../controllers/skillsController");

const {

    addSkillValidation,
    updateSkillValidation,
    skillIdValidation,
    handleSkillsValidation

} = require("../middleware/skillsValidation");

const router = express.Router();

// ========================================
// AUTHENTICATION
// ========================================

router.use(requireAuth);

router.use((req, res, next) => {

    res.set("Cache-Control", "no-store");

    next();

});

// ========================================
// MY SKILLS ROUTES
// ========================================

router.get(
    "/my",
    getMySkills
);

router.post(
    "/my",
    addSkillValidation,
    handleSkillsValidation,
    addMySkill
);

router.patch(
    "/my/:id",
    skillIdValidation,
    updateSkillValidation,
    handleSkillsValidation,
    updateMySkill
);

router.delete(
    "/my/:id",
    skillIdValidation,
    handleSkillsValidation,
    deleteMySkill
);

// ========================================
// SAVED SKILLS ROUTES
// ========================================

router.get(
    "/saved",
    getSavedSkills
);

router.post(
    "/saved/:id",
    skillIdValidation,
    handleSkillsValidation,
    saveSkill
);

router.delete(
    "/saved/:id",
    skillIdValidation,
    handleSkillsValidation,
    unsaveSkill
);

module.exports = router;