const {
    isLocalSettingsEnvironment
} = require("./settingsHelpers");

const {
    isNotificationDemoAccount,
    isValidUserId
} = require("./notificationHelpers");

const DEMO_ACCOUNTS = new Set([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);

const LOCAL_ADDRESSES = new Set([
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1"
]);

// ========================================
// CHECK DEMO ACCOUNT
// ========================================

const isDemoAccount = (user) => {
    return Boolean(
        user &&
        user.role === "user" &&
        user.status === "active" &&
        DEMO_ACCOUNTS.has(user.email)
    );
};

// ========================================
// LOCAL MESSAGING RESTRICTION
// ========================================

const requireMessagingDemo = (req, res, next) => {

    const userId = Number(req.user?.id);

    const allowed =
        isLocalSettingsEnvironment() &&
        ["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket?.remoteAddress) &&
        isValidUserId(userId) &&
        isNotificationDemoAccount(req.user);

    if (!allowed) {

        return res.status(403).json({
            success: false,
            message: "Messaging access is restricted"
        });
    }

    return next();
};

// ========================================
// PREVENT PRIVATE RESPONSE CACHING
// ========================================

const preventMessageCache = (req, res, next) => {
    res.setHeader(
    "Cache-Control",
    "no-store, private"
);
    res.setHeader("Pragma", "no-cache");

    next();
};

// ========================================
// CHECK PARTICIPANT ACCOUNTS
// ========================================

const areDemoParticipants = async (
    db,
    senderId,
    receiverId
) => {
    const [users] = await db.execute(
        `SELECT id, email, role, status
         FROM users
         WHERE id IN (?, ?)`,
        [senderId, receiverId]
    );

    return (
        users.length === 2 &&
        users.every(isDemoAccount)
    );
};

// ========================================
// VERIFY ACCEPTED EXCHANGE
// ========================================

const getAcceptedExchange = async (
    db,
    exchangeId,
    userId
) => {
    const [rows] = await db.execute(
        `SELECT
            id,
            sender_id,
            receiver_id,
            learn_skill_id,
            teach_skill_id,
            status
         FROM exchange_requests
         WHERE id = ?
         AND status = 'accepted'
         AND (
             sender_id = ?
             OR receiver_id = ?
         )
         LIMIT 1`,
        [exchangeId, userId, userId]
    );

    if (rows.length === 0) {
        return null;
    }

    const exchange = rows[0];

    const allowed = await areDemoParticipants(
        db,
        exchange.sender_id,
        exchange.receiver_id
    );

    return allowed ? exchange : null;
};

// ========================================
// VERIFY CONVERSATION OWNERSHIP
// ========================================

const getConversationAccess = async (
    db,
    conversationId,
    userId
) => {
    const [rows] = await db.execute(
        `SELECT
            c.id AS conversation_id,
            c.exchange_id,
            er.sender_id,
            er.receiver_id,
            er.learn_skill_id,
            er.teach_skill_id,
            er.status AS exchange_status
         FROM conversations c
         INNER JOIN exchange_requests er
            ON er.id = c.exchange_id
         WHERE c.id = ?
         AND er.status = 'accepted'
         AND (
             er.sender_id = ?
             OR er.receiver_id = ?
         )
         LIMIT 1`,
        [conversationId, userId, userId]
    );

    if (rows.length === 0) {
        return null;
    }

    const conversation = rows[0];

    const allowed = await areDemoParticipants(
        db,
        conversation.sender_id,
        conversation.receiver_id
    );

    return allowed ? conversation : null;
};

// ========================================
// IDENTIFY CONVERSATION PARTNER
// ========================================

const getPartnerId = (conversation, userId) => {
    const currentUserId = Number(userId);
    const senderId = Number(conversation.sender_id);
    const receiverId = Number(conversation.receiver_id);

    if (currentUserId === senderId) {
        return receiverId;
    }

    if (currentUserId === receiverId) {
        return senderId;
    }

    return null;
};

// ========================================
// BLOCKED AND HIDDEN USER CHECK
// ========================================

const hasPrivacyRestriction = async (
    db,
    userId,
    partnerId
) => {
    const [blocked] = await db.execute(
        `SELECT 1
         FROM blocked_users
         WHERE
            (user_id = ? AND blocked_user_id = ?)
            OR
            (user_id = ? AND blocked_user_id = ?)
         LIMIT 1`,
        [userId, partnerId, partnerId, userId]
    );

    if (blocked.length > 0) {
        return true;
    }

    const [hidden] = await db.execute(
        `SELECT 1
         FROM hidden_users
         WHERE
            (user_id = ? AND hidden_user_id = ?)
            OR
            (user_id = ? AND hidden_user_id = ?)
         LIMIT 1`,
        [userId, partnerId, partnerId, userId]
    );

    return hidden.length > 0;
};

// ========================================
// EXPORT HELPERS
// ========================================

module.exports = {
    isDemoAccount,
    requireMessagingDemo,
    preventMessageCache,
    areDemoParticipants,
    getAcceptedExchange,
    getConversationAccess,
    getPartnerId,
    hasPrivacyRestriction
};