
const {
    isNotificationDemoAccount,
    isValidUserId
} = require("./notificationHelpers");

// ========================================
// DEFAULT SETTINGS
// ========================================

const DEFAULT_SETTINGS = Object.freeze({
    exchangeNotifications: true,
    sessionNotifications: true,
    sessionReminders: true,
    messageNotifications: true,
    systemNotifications: true,
    reduceMotion: false
});

// ========================================
// DATABASE COLUMN MAPPING
// ========================================

const SETTINGS_COLUMNS = Object.freeze({
    exchangeNotifications: "exchange_notifications",
    sessionNotifications: "session_notifications",
    sessionReminders: "session_reminders",
    messageNotifications: "message_notifications",
    systemNotifications: "system_notifications",
    reduceMotion: "reduce_motion"
});

const SETTINGS_FIELDS = Object.freeze(
    Object.keys(SETTINGS_COLUMNS)
);

// ========================================
// LOCAL DEMO ENVIRONMENT
// ========================================

const isLocalSettingsEnvironment = () => {

    return (
        process.env.NODE_ENV === "development" &&
        ["localhost", "127.0.0.1"].includes(
            process.env.DB_HOST
        ) &&
        process.env.DB_NAME === "uprevix"
    );
};

// ========================================
// SETTINGS ACCESS MIDDLEWARE
// ========================================

const requireSettingsDemo = (req, res, next) => {

    const localAddresses = [
        "127.0.0.1",
        "::1",
        "::ffff:127.0.0.1"
    ];

    if (
        !isLocalSettingsEnvironment() ||
        !localAddresses.includes(
            req.socket?.remoteAddress
        ) ||
        !isValidUserId(Number(req.user?.id)) ||
        !isNotificationDemoAccount(req.user)
    ) {
        return res.status(403).json({
            success: false,
            message: "Settings are restricted to local demo accounts"
        });
    }

    next();
};

// ========================================
// PREVENT SETTINGS CACHING
// ========================================

const preventSettingsCache = (req, res, next) => {

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    next();
};

// ========================================
// VALIDATE SETTINGS OBJECT
// ========================================

const isValidSettingsPayload = (payload) => {

    if (
        !payload ||
        typeof payload !== "object" ||
        Array.isArray(payload)
    ) {
        return false;
    }

    const keys = Object.keys(payload);

    if (
        keys.length === 0 ||
        keys.length > SETTINGS_FIELDS.length
    ) {
        return false;
    }

    return keys.every((key) => {

        return (
            SETTINGS_FIELDS.includes(key) &&
            typeof payload[key] === "boolean"
        );
    });
};

// ========================================
// FORMAT DATABASE SETTINGS
// ========================================

const formatSettings = (row) => {

    if (!row) {
        return null;
    }

    const settings = {};

    for (const field of SETTINGS_FIELDS) {

        const value = row[SETTINGS_COLUMNS[field]];

        if (
            ![0, 1, false, true, "0", "1"].includes(value)
        ) {
            throw new Error("Invalid stored settings value");
        }

        settings[field] = Number(value) === 1;
    }

    return {
        ...settings,
        updatedAt: row.updated_at ?? null
    };
};

// ========================================
// GET USER SETTINGS
// ========================================

const getUserSettings = async (
    db,
    userId,
    lock = false
) => {

    if (
        !isLocalSettingsEnvironment() ||
        !isValidUserId(userId) ||
        typeof lock !== "boolean"
    ) {
        return null;
    }

    const [rows] = await db.execute(
        `SELECT
            user_id,
            exchange_notifications,
            session_notifications,
            session_reminders,
            message_notifications,
            system_notifications,
            reduce_motion,
            updated_at
         FROM user_settings
         WHERE user_id = ?
         LIMIT 1
         ${lock ? "FOR UPDATE" : ""}`,
        [userId]
    );

    return rows.length
        ? formatSettings(rows[0])
        : null;
};

// ========================================
// BUILD SAFE UPDATE QUERY
// ========================================

const buildSettingsUpdate = (payload) => {

    if (!isValidSettingsPayload(payload)) {
        throw new Error("Invalid settings payload");
    }

    const assignments = [];
    const values = [];

    for (const field of SETTINGS_FIELDS) {

        if (
            Object.prototype.hasOwnProperty.call(
                payload,
                field
            )
        ) {
            assignments.push(
                `${SETTINGS_COLUMNS[field]} = ?`
            );

            values.push(
                payload[field] ? 1 : 0
            );
        }
    }

    return {
        assignments: assignments.join(", "),
        values
    };
};

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {
    DEFAULT_SETTINGS,
    SETTINGS_COLUMNS,
    SETTINGS_FIELDS,
    isLocalSettingsEnvironment,
    requireSettingsDemo,
    preventSettingsCache,
    isValidSettingsPayload,
    formatSettings,
    getUserSettings,
    buildSettingsUpdate
};
