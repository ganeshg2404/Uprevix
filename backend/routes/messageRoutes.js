const express = require("express");

const router = express.Router();

// ========================================
// IMPORT CONTROLLERS
// ========================================

const {
    createConversation,
    getConversations,
    sendMessage,
    getMessages,
    markMessagesRead,
    getUnreadCount
} = require("../controllers/messageController");

// ========================================
// IMPORT AUTHENTICATION
// ========================================

const {
    requireAuth
} = require("../middleware/authMiddleware");

// ========================================
// IMPORT VALIDATION
// ========================================

const {
    createConversationValidation,
    listConversationsValidation,
    sendMessageValidation,
    getMessagesValidation,
    markMessagesReadValidation,
    handleMessageValidation
} = require("../middleware/messageValidation");

// ========================================
// IMPORT SECURITY HELPERS
// ========================================

const {
    requireMessagingDemo,
    preventMessageCache
} = require("../utils/messageHelpers");

// ========================================
// GLOBAL MESSAGING MIDDLEWARE
// ========================================

router.use(preventMessageCache);

router.use(requireAuth);

router.use(requireMessagingDemo);

// ========================================
// CREATE CONVERSATION
// ========================================

router.post(
    "/conversations",
    createConversationValidation,
    handleMessageValidation,
    createConversation
);

// ========================================
// GET ALL CONVERSATIONS
// ========================================

router.get(
    "/conversations",
    listConversationsValidation,
    handleMessageValidation,
    getConversations
);

// ========================================
// GET UNREAD MESSAGE COUNT
// ========================================

router.get(
    "/unread-count",
    getUnreadCount
);

// ========================================
// GET MESSAGE HISTORY
// ========================================

router.get(
    "/conversations/:id/messages",
    getMessagesValidation,
    handleMessageValidation,
    getMessages
);

// ========================================
// SEND MESSAGE
// ========================================

router.post(
    "/conversations/:id/messages",
    sendMessageValidation,
    handleMessageValidation,
    sendMessage
);

// ========================================
// MARK MESSAGES AS READ
// ========================================

router.patch(
    "/conversations/:id/read",
    markMessagesReadValidation,
    handleMessageValidation,
    markMessagesRead
);

// ========================================
// EXPORT ROUTER
// ========================================

module.exports = router;