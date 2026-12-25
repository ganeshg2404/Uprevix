
const {
    isNotificationDemoAccount,
    isValidUserId
} = require("./notificationHelpers");

const {
    isLocalSettingsEnvironment,
    requireSettingsDemo,
    preventSettingsCache
} = require("./settingsHelpers");

// ========================================
// PRIVACY TABLE MAPPING
// ========================================

const PRIVACY_TYPES = Object.freeze({
    block: Object.freeze({
        table: "blocked_users",
        column: "blocked_user_id"
    }),

    hide: Object.freeze({
        table: "hidden_users",
        column: "hidden_user_id"
    })
});

// ========================================
// VALIDATE PRIVACY TARGET
// ========================================

const isValidPrivacyTarget = (userId, targetId) => {

    return (
        isValidUserId(userId) &&
        isValidUserId(targetId) &&
        userId !== targetId
    );
};

// ========================================
// GET PRIVACY TABLE CONFIGURATION
// ========================================

const getPrivacyConfig = (type) => {

    if (
        !Object.prototype.hasOwnProperty.call(
            PRIVACY_TYPES,
            type
        )
    ) {
        return null;
    }

    return PRIVACY_TYPES[type];
};

// ========================================
// VERIFY DEMO USER
// ========================================

const getPrivacyUser = async (db, userId) => {

    if (
        !isLocalSettingsEnvironment() ||
        !isValidUserId(userId)
    ) {
        return null;
    }

    const [rows] = await db.execute(
        `SELECT
            id,
            name,
            email,
            role,
            status
         FROM users
         WHERE id = ?
         LIMIT 1`,
        [userId]
    );

    const user = rows[0];

    if (!isNotificationDemoAccount(user)) {
        return null;
    }

    return {
        id: Number(user.id),
        name: user.name
    };
};

// ========================================
// CHECK EXISTING PRIVACY RECORD
// ========================================

const hasPrivacyRecord = async (
    db,
    userId,
    targetId,
    type
) => {

    const config = getPrivacyConfig(type);

    if (
        !isLocalSettingsEnvironment() ||
        !config ||
        !isValidPrivacyTarget(userId, targetId)
    ) {
        throw new Error("Invalid privacy request");
    }

    const [rows] = await db.execute(
        `SELECT 1
         FROM ${config.table}
         WHERE user_id = ?
         AND ${config.column} = ?
         LIMIT 1`,
        [userId, targetId]
    );

    return rows.length > 0;
};

// ========================================
// CHECK BOTH DIRECTIONS
// ========================================

const getPrivacyRestrictions = async (
    db,
    userId,
    targetId
) => {

    if (
        !isLocalSettingsEnvironment() ||
        !isValidPrivacyTarget(userId, targetId)
    ) {
        return {
            blockedByUser: false,
            blockedByTarget: false,
            hiddenByUser: false,
            hiddenByTarget: false,
            restricted: true
        };
    }

    const [rows] = await db.execute(
        `SELECT
            EXISTS (
                SELECT 1 FROM blocked_users
                WHERE user_id = ?
                AND blocked_user_id = ?
            ) AS blocked_by_user,

            EXISTS (
                SELECT 1 FROM blocked_users
                WHERE user_id = ?
                AND blocked_user_id = ?
            ) AS blocked_by_target,

            EXISTS (
                SELECT 1 FROM hidden_users
                WHERE user_id = ?
                AND hidden_user_id = ?
            ) AS hidden_by_user,

            EXISTS (
                SELECT 1 FROM hidden_users
                WHERE user_id = ?
                AND hidden_user_id = ?
            ) AS hidden_by_target`,
        [
            userId, targetId,
            targetId, userId,
            userId, targetId,
            targetId, userId
        ]
    );

    const row = rows[0];

    const result = {
        blockedByUser:
            Number(row.blocked_by_user) === 1,

        blockedByTarget:
            Number(row.blocked_by_target) === 1,

        hiddenByUser:
            Number(row.hidden_by_user) === 1,

        hiddenByTarget:
            Number(row.hidden_by_target) === 1
    };

    return {
        ...result,

        restricted:
            result.blockedByUser ||
            result.blockedByTarget ||
            result.hiddenByUser ||
            result.hiddenByTarget
    };
};

// ========================================
// CHECK INTERACTION PERMISSION
// ========================================

const canUsersInteract = async (
    db,
    userId,
    targetId
) => {

    if (
        !isLocalSettingsEnvironment() ||
        !isValidPrivacyTarget(userId, targetId)
    ) {
        return false;
    }

    const user = await getPrivacyUser(
        db,
        userId
    );

    const target = await getPrivacyUser(
        db,
        targetId
    );

    if (!user || !target) {
        return false;
    }

    const restrictions = await getPrivacyRestrictions(
        db,
        userId,
        targetId
    );

    return !restrictions.restricted;
};

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {
    PRIVACY_TYPES,
    requirePrivacyDemo: requireSettingsDemo,
    preventPrivacyCache: preventSettingsCache,
    isValidPrivacyTarget,
    getPrivacyConfig,
    getPrivacyUser,
    hasPrivacyRecord,
    getPrivacyRestrictions,
    canUsersInteract
};
