const express = require("express");

const {
    createExchangeRequest,
    getExchangeRequests,
    respondExchangeRequest,
    cancelExchangeRequest
} = require("../controllers/exchangeController");

const {
    createExchangeValidation,
    exchangeIdValidation,
    respondExchangeValidation,
    listExchangeValidation,
    handleExchangeValidation
} = require("../middleware/exchangeValidation");

const {
    requireAuth
} = require("../middleware/authMiddleware");

const {
    requireExchangeDemo,
    preventExchangeCache
} = require("../utils/exchangeHelpers");


const router = express.Router();


// Apply security middleware to all exchange routes
router.use(preventExchangeCache);

router.use(requireAuth);

router.use(requireExchangeDemo);


// Get incoming and outgoing exchange requests
router.get(
    "/",
    listExchangeValidation,
    handleExchangeValidation,
    getExchangeRequests
);


// Send exchange request
router.post(
    "/",
    createExchangeValidation,
    handleExchangeValidation,
    createExchangeRequest
);


// Accept or reject exchange request
router.patch(
    "/:id/respond",
    respondExchangeValidation,
    handleExchangeValidation,
    respondExchangeRequest
);


// Cancel exchange request
router.patch(
    "/:id/cancel",
    exchangeIdValidation,
    handleExchangeValidation,
    cancelExchangeRequest
);


module.exports = router;