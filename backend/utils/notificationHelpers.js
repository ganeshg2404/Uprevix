const { pool } = require("../config/db");

// ========================================
// NOTIFICATION CATEGORIES
// ========================================

const NOTIFICATION_CATEGORIES = Object.freeze([
    "exchange",
    "session",
    "message",
    "system"
]);

// ========================================
// LOCAL DEMO ACCOUNTS
// ========================================

const DEMO_EMAILS = Object.freeze([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);

const isNotificationDemoAccount = (user) => {

    return Boolean(
        user &&
        user.role === "user" &&
        user.status === "active" &&
        DEMO_EMAILS.includes(user.email)
    );
};

// ========================================
// VALIDATE USER ID
// ========================================

const isValidUserId = (id) => {

    return (
        Number.isSafeInteger(id) &&
        id > 0 &&
        id <= 4294967295
    );
};

// ========================================
// LOCAL DEMO ACCESS MIDDLEWARE
// ========================================

const requireNotificationDemo = (req, res, next) => {

    const localAddresses = [
        "127.0.0.1",
        "::1",
        "::ffff:127.0.0.1"
    ];

    if (
        process.env.NODE_ENV !== "development" ||
        !localAddresses.includes(
            req.socket.remoteAddress
        ) ||
        !isNotificationDemoAccount(req.user)
    ) {
        return res.status(403).json({
            success: false,
            message: "Notifications are restricted to local demo accounts"
        });
    }

    next();
};

// ========================================
// PREVENT NOTIFICATION CACHING
// ========================================

const preventNotificationCache = (req, res, next) => {

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    next();
};

// ========================================
// CHECK NOTIFICATION PREFERENCES
// ========================================

const isNotificationEnabled = async (
    db,
    userId,
    category,
    isReminder = false
) => {

    if (
        !isValidUserId(userId) ||
        !NOTIFICATION_CATEGORIES.includes(category)
    ) {
        return false;
    }

    if (isReminder && category !== "session") {
        return false;
    }

    const [rows] = await db.execute(
        `SELECT
            exchange_notifications,
            session_notifications,
            session_reminders,
            message_notifications,
            system_notifications
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1`,
        [userId]
    );

    if (!rows.length) {
        return false;
    }

    const settings = rows[0];

    const preferences = {
        exchange: settings.exchange_notifications,
        session: settings.session_notifications,
        message: settings.message_notifications,
        system: settings.system_notifications
    };

    if (Number(preferences[category]) !== 1) {
        return false;
    }

    if (
        isReminder &&
        Number(settings.session_reminders) !== 1
    ) {
        return false;
    }

    return true;
};

// ========================================
// CHECK RECIPIENT
// ========================================

const getNotificationRecipient = async (db, userId) => {

    if (!isValidUserId(userId)) {
        return null;
    }

    const [rows] = await db.execute(
        `SELECT id, email, role, status
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [userId]
    );

    const user = rows[0];

    if (!isNotificationDemoAccount(user)) {
        return null;
    }

    return user;
};

// ========================================
// CHECK PRIVACY RESTRICTIONS
// ========================================

const hasNotificationPrivacyRestriction = async (
    db,
    userId,
    actorId
) => {

    if (
        !isValidUserId(userId) ||
        !isValidUserId(actorId)
    ) {
        return true;
    }

    if (userId === actorId) {
        return true;
    }

    const [rows] = await db.execute(
        `SELECT
            EXISTS (
                SELECT 1
                FROM blocked_users
                WHERE
                    (user_id = ? AND blocked_user_id = ?)
                    OR
                    (user_id = ? AND blocked_user_id = ?)
            ) AS is_blocked,

            EXISTS (
                SELECT 1
                FROM hidden_users
                WHERE
                    (user_id = ? AND hidden_user_id = ?)
                    OR
                    (user_id = ? AND hidden_user_id = ?)
            ) AS is_hidden`,
        [
            userId, actorId,
            actorId, userId,
            userId, actorId,
            actorId, userId
        ]
    );

    return (
        Number(rows[0].is_blocked) === 1 ||
        Number(rows[0].is_hidden) === 1
    );
};

// ========================================
// CREATE NOTIFICATION
// ========================================

const createNotificationInTransaction = async (
    {
        userId,
        actorId = null,
        category,
        title,
        message,
        isReminder = false
    },
    db
) => {

    // Local development only

    if (process.env.NODE_ENV !== "development") {
        return null;
    }

    if (
        !["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        ) ||
        process.env.DB_NAME !== "uprevix"
    ) {
        return null;
    }

    // Validate notification data

    if (
        !isValidUserId(userId) ||
        !NOTIFICATION_CATEGORIES.includes(category) ||
        typeof title !== "string" ||
        typeof message !== "string" ||
        typeof isReminder !== "boolean"
    ) {
        return null;
    }

    if (isReminder && category !== "session") {
        return null;
    }

    // Use generic message alerts
    // Never store private chat text in notifications

    const cleanTitle = category === "message"
        ? "New message"
        : title.trim();

    const cleanMessage = category === "message"
        ? "You have a new message from your exchange partner."
        : message.trim();

    if (
        !cleanTitle ||
        cleanTitle.length > 150 ||
        !cleanMessage ||
        cleanMessage.length > 500
    ) {
        return null;
    }

    // Verify recipient

    const recipient = await getNotificationRecipient(
        db,
        userId
    );

    if (!recipient) {
        return null;
    }

    // Actor required for user-generated events

    if (category !== "system" && actorId === null) {
        return null;
    }

    // Verify actor and privacy restrictions

    if (actorId !== null) {

        const actor = await getNotificationRecipient(
            db,
            actorId
        );

        if (!actor) {
            return null;
        }

        const restricted =
            await hasNotificationPrivacyRestriction(
                db,
                userId,
                actorId
            );

        if (restricted) {
            return null;
        }
    }

    // Check notification preferences

    const enabled = await isNotificationEnabled(
        db,
        userId,
        category,
        isReminder
    );

    if (!enabled) {
        return null;
    }

    // Save notification

    await db.execute(
        `INSERT INTO notifications (
            user_id,
            category,
            title,
            message,
            is_read
        )
        VALUES (?, ?, ?, ?, 0)`,
        [
            userId,
            category,
            cleanTitle,
            cleanMessage
        ]
    );

    return {
        success: true,
        userId,
        category
    };
};

// ========================================
// MODULE EXPORTS
// ========================================


const createNotification = async (payload, db = pool) => {

    // Existing caller owns the transaction.
    // Never commit or release its connection here.

    if (db !== pool) {
        return createNotificationInTransaction(payload, db);
    }

    if (
        process.env.NODE_ENV !== "development" ||
        !["localhost", "127.0.0.1"].includes(process.env.DB_HOST) ||
        process.env.DB_NAME !== "uprevix"
    ) {
        return null;
    }

    if (!payload || !isValidUserId(payload.userId)) {
        return null;
    }

    const actorId = payload.actorId ?? null;

    if (
        actorId !== null &&
        (!isValidUserId(actorId) || actorId === payload.userId)
    ) {
        return null;
    }

    if (payload.category !== "system" && actorId === null) {
        return null;
    }

    // Lazy import avoids circular dependency.

    const {
        beginWriteTransaction,
        lockParticipants,
        areLockedParticipantsEligible
    } = require("./transactionHelpers");

    const connection = await pool.getConnection();

    try {

        await beginWriteTransaction(connection);

        if (actorId !== null) {

            const participants = await lockParticipants(
                connection,
                payload.userId,
                actorId
            );

            if (!areLockedParticipantsEligible(participants)) {
                await connection.rollback();
                return null;
            }

        } else {

            const [users] = await connection.execute(
                "SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
                [payload.userId]
            );

            if (
                users.length !== 1 ||
                !isNotificationDemoAccount(users[0])
            ) {
                await connection.rollback();
                return null;
            }
        }

        const result =
            await createNotificationInTransaction(
                payload,
                connection
            );

        await connection.commit();

        return result;

    } catch (error) {

        await connection.rollback().catch(() => {});
        throw error;

    } finally {

        connection.release();
    }
};


module.exports = {
    NOTIFICATION_CATEGORIES,
    isNotificationDemoAccount,
    isValidUserId,
    requireNotificationDemo,
    preventNotificationCache,
    isNotificationEnabled,
    getNotificationRecipient,
    hasNotificationPrivacyRestriction,
    createNotification
};