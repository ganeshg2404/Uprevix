
const {
    beginWriteTransaction,
    isRetryableTransactionError
} = require("../utils/transactionHelpers");


const { pool } = require("../config/db");

const {
    DEFAULT_SETTINGS,
    isLocalSettingsEnvironment,
    getUserSettings,
    isValidSettingsPayload,
    buildSettingsUpdate
} = require("../utils/settingsHelpers");

const {
    isNotificationDemoAccount,
    isValidUserId
} = require("../utils/notificationHelpers");

// ========================================
// GET USER SETTINGS
// GET /api/settings
// ========================================

const getSettings = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent caching of private settings

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo protection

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
        !isValidUserId(userId) ||
        !isNotificationDemoAccount(req.user)
    ) {
        return res.status(403).json({
            success: false,
            message: "Settings access is restricted"
        });
    }

    try {

        // Fetch authenticated user's settings

        const settings = await getUserSettings(
            pool,
            userId
        );

        // Handle missing settings

        if (!settings) {

            return res.status(404).json({
                success: false,
                message: "User settings not found"
            });
        }

        // Return settings

        return res.status(200).json({
            success: true,
            message: "Settings fetched successfully",
            data: settings
        });

    } catch (error) {

        console.error(
            "Get settings error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch settings"
        });
    }
};

// ========================================
// MODULE EXPORTS
// ========================================

// ========================================
// UPDATE USER SETTINGS
// PATCH /api/settings
// ========================================

const updateSettings = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo protection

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
        !isValidUserId(userId) ||
        !isNotificationDemoAccount(req.user)
    ) {
        return res.status(403).json({
            success: false,
            message: "Settings access is restricted"
        });
    }

    // Require JSON content type

    if (!req.is("application/json")) {

        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    // Validate settings payload

    if (!isValidSettingsPayload(req.body)) {

        return res.status(400).json({
            success: false,
            message: "Invalid settings payload"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Verify and lock authenticated account

        const [users] = await connection.execute(
            `SELECT id, email, role, status
             FROM users
             WHERE id = ?
             LIMIT 1
             FOR UPDATE`,
            [userId]
        );

        if (
            !users.length ||
            !isNotificationDemoAccount(users[0])
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Settings access is restricted"
            });
        }

        // Lock current settings

        const currentSettings = await getUserSettings(
            connection,
            userId,
            true
        );

        if (!currentSettings) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "User settings not found"
            });
        }

        // Identify changed preferences only

        const changedSettings = {};

        for (const field of Object.keys(req.body)) {

            if (
                currentSettings[field] !== req.body[field]
            ) {
                changedSettings[field] = req.body[field];
            }
        }

        // No changes required

        if (
            Object.keys(changedSettings).length === 0
        ) {

            await connection.commit();

            return res.status(200).json({
                success: true,
                message: "Settings are already up to date",
                updated: false,
                data: currentSettings
            });
        }

        // Build safe SQL update

        const {
            assignments,
            values
        } = buildSettingsUpdate(changedSettings);

        // Update authenticated user's settings

        const [result] = await connection.execute(
            `UPDATE user_settings
             SET ${assignments}
             WHERE user_id = ?`,
            [...values, userId]
        );

        if (result.affectedRows !== 1) {

            throw new Error(
                "Settings update failed"
            );
        }

        // Fetch updated settings

        const updatedSettings = await getUserSettings(
            connection,
            userId
        );

        if (!updatedSettings) {

            throw new Error(
                "Updated settings not found"
            );
        }

        // Commit database transaction

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Settings updated successfully",
            updated: true,
            data: updatedSettings
        });

    } catch (error) {

        if (connection) {

            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error(
                    "Settings rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }


        if (isRetryableTransactionError(error)) {
            return res.status(409).json({
                success: false,
                message: "Database conflict. Please retry."
            });
        }

        console.error(
            "Update settings error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to update settings"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// ========================================
// RESET USER SETTINGS
// POST /api/settings/reset
// ========================================

const resetSettings = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo protection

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
        !isValidUserId(userId) ||
        !isNotificationDemoAccount(req.user)
    ) {
        return res.status(403).json({
            success: false,
            message: "Settings access is restricted"
        });
    }

    // Require JSON content type

    if (!req.is("application/json")) {

        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    // Require explicit confirmation

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length !== 1 ||
        req.body.confirm !== true
    ) {

        return res.status(400).json({
            success: false,
            message: "Settings reset requires confirm: true"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Verify and lock authenticated account

        const [users] = await connection.execute(
            `SELECT id, email, role, status
             FROM users
             WHERE id = ?
             LIMIT 1
             FOR UPDATE`,
            [userId]
        );

        if (
            !users.length ||
            !isNotificationDemoAccount(users[0])
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Settings access is restricted"
            });
        }

        // Lock current settings

        const currentSettings = await getUserSettings(
            connection,
            userId,
            true
        );

        if (!currentSettings) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "User settings not found"
            });
        }

        // Check whether settings are already default

        const changedSettings = {};

        for (const field of Object.keys(DEFAULT_SETTINGS)) {

            if (
                currentSettings[field] !==
                DEFAULT_SETTINGS[field]
            ) {
                changedSettings[field] =
                    DEFAULT_SETTINGS[field];
            }
        }

        // No changes required

        if (
            Object.keys(changedSettings).length === 0
        ) {

            await connection.commit();

            return res.status(200).json({
                success: true,
                message: "Settings are already at default values",
                updated: false,
                data: currentSettings
            });
        }

        // Build safe reset query

        const {
            assignments,
            values
        } = buildSettingsUpdate(changedSettings);

        // Restore default preferences

        const [result] = await connection.execute(
            `UPDATE user_settings
             SET ${assignments}
             WHERE user_id = ?`,
            [...values, userId]
        );

        if (result.affectedRows !== 1) {

            throw new Error(
                "Settings reset failed"
            );
        }

        // Fetch restored settings

        const restoredSettings = await getUserSettings(
            connection,
            userId
        );

        if (!restoredSettings) {

            throw new Error(
                "Restored settings not found"
            );
        }

        // Commit transaction

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Settings reset successfully",
            updated: true,
            data: restoredSettings
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Settings reset rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }


        if (isRetryableTransactionError(error)) {
            return res.status(409).json({
                success: false,
                message: "Database conflict. Please retry."
            });
        }

        console.error(
            "Reset settings error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to reset settings"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


module.exports = {
    getSettings,
    updateSettings,
    resetSettings
};