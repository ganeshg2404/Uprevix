
const { pool } = require("../config/db");

const {
    isLocalSettingsEnvironment
} = require("../utils/settingsHelpers");

const {
    isNotificationDemoAccount,
    isValidUserId
} = require("../utils/notificationHelpers");

const {
    isValidPrivacyTarget,
    hasPrivacyRecord
} = require("../utils/privacyHelpers");

const {
    beginWriteTransaction,
    lockParticipants
} = require("../utils/transactionHelpers");
// ========================================
// GET BLOCKED USERS
// GET /api/privacy/blocked
// ========================================

const getBlockedUsers = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent caching of private information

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
            message: "Privacy access is restricted"
        });
    }

    // Pagination

    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 10000 ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 100
    ) {

        return res.status(400).json({
            success: false,
            message: "Invalid pagination parameters"
        });
    }

    const offset = (page - 1) * limit;

    let connection;

    try {

        connection = await pool.getConnection();

        // Consistent database snapshot

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Count own blocked users

        const [countRows] = await connection.execute(
            `SELECT COUNT(*) AS total
             FROM blocked_users
             WHERE user_id = ?`,
            [userId]
        );

        const total = Number(countRows[0].total);

        // Fetch own blocked users

        const [rows] = await connection.execute(
            `SELECT
                b.blocked_user_id AS userId,
                u.name,
                u.email,
                u.role,
                u.status,
                b.created_at AS blockedAt
             FROM blocked_users b
             INNER JOIN users u
                ON u.id = b.blocked_user_id
             WHERE b.user_id = ?
             ORDER BY
                b.created_at DESC,
                b.blocked_user_id DESC
             LIMIT ? OFFSET ?`,
            [userId, limit, offset]
        );

        // Return minimum required information

        const blockedUsers = rows.map((row) => ({
            userId: Number(row.userId),

            name: isNotificationDemoAccount(row)
                ? row.name
                : "Unavailable account",

            blockedAt: row.blockedAt
        }));

        const totalPages = Math.ceil(total / limit);

        await connection.commit();

        return res.status(200).json({
            success: true,

            message: "Blocked users fetched successfully",

            count: blockedUsers.length,

            pagination: {
                page,
                limit,
                total,
                totalPages,
                hasNextPage: page < totalPages,
                hasPreviousPage: page > 1
            },

            data: blockedUsers
        });

    } catch (error) {

        if (connection) {

            try {
                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Privacy rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }

        console.error(
            "Get blocked users error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch blocked users"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};

// ========================================
// MODULE EXPORTS
// ========================================


// ========================================
// BLOCK USER
// POST /api/privacy/blocked/:targetId
// ========================================

const blockUser = async (req, res) => {

    const userId = Number(req.user?.id);
    const targetId = Number(req.params.targetId);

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
            message: "Privacy access is restricted"
        });
    }

    // Validate target user

    if (
        !/^[1-9][0-9]{0,9}$/.test(
            req.params.targetId || ""
        ) ||
        !isValidPrivacyTarget(userId, targetId)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid privacy target"
        });
    }

    // Require JSON content type

    if (!req.is("application/json")) {
        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    // Reject unexpected request body

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length !== 0
    ) {
        return res.status(400).json({
            success: false,
            message: "Unexpected request body fields"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Lock both accounts in consistent order

        const accounts = await lockParticipants(
    connection,
    userId,
    targetId
);

        const currentUser = accounts.find(
            user => Number(user.id) === userId
        );

        const targetUser = accounts.find(
            user => Number(user.id) === targetId
        );

        // Verify authenticated account

        if (
            !currentUser ||
            !isNotificationDemoAccount(currentUser)
        ) {
            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Privacy access is restricted"
            });
        }

        // Verify target demo account

        if (
            !targetUser ||
            !isNotificationDemoAccount(targetUser)
        ) {
            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Target account unavailable"
            });
        }

        // Check existing block

        const alreadyBlocked = await hasPrivacyRecord(
            connection,
            userId,
            targetId,
            "block"
        );

        if (alreadyBlocked) {

            await connection.commit();

            return res.status(200).json({
                success: true,
                message: "User is already blocked",
                updated: false,
                data: {
                    userId: targetId,
                    blocked: true
                }
            });
        }

        // Create block record

        const [result] = await connection.execute(
            `INSERT INTO blocked_users (
                user_id,
                blocked_user_id
             )
             VALUES (?, ?)`,
            [userId, targetId]
        );

        if (result.affectedRows !== 1) {
            throw new Error(
                "Unable to create block record"
            );
        }

        // Commit transaction

        await connection.commit();

        return res.status(201).json({
            success: true,
            message: "User blocked successfully",
            updated: true,
            data: {
                userId: targetId,
                blocked: true
            }
        });

    } catch (error) {

        if (connection) {

            try {
                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Block user rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }

        if (error.code === "ER_DUP_ENTRY") {

            return res.status(409).json({
                success: false,
                message: "Block record already exists"
            });
        }

        console.error(
            "Block user error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to block user"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// ========================================
// UNBLOCK USER
// DELETE /api/privacy/blocked/:targetId
// ========================================

const unblockUser = async (req, res) => {

    const userId = Number(req.user?.id);
    const targetId = Number(req.params.targetId);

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
            message: "Privacy access is restricted"
        });
    }

    // Validate target ID

    if (
        !/^[1-9][0-9]{0,9}$/.test(
            req.params.targetId || ""
        ) ||
        !isValidPrivacyTarget(userId, targetId)
    ) {

        return res.status(400).json({
            success: false,
            message: "Invalid privacy target"
        });
    }

    // Require JSON content type

    if (!req.is("application/json")) {

        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    // Reject unexpected body fields

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length !== 0
    ) {

        return res.status(400).json({
            success: false,
            message: "Unexpected request body fields"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Lock accounts in consistent order

        const accounts = await lockParticipants(
    connection,
    userId,
    targetId
);

        const currentUser = accounts.find(
            user => Number(user.id) === userId
        );

        // Verify authenticated account

        if (
            !currentUser ||
            !isNotificationDemoAccount(currentUser)
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Privacy access is restricted"
            });
        }

        // Remove only the authenticated user's block
        // Allow removal even if target is unavailable

        const [result] = await connection.execute(
            `DELETE FROM blocked_users
             WHERE user_id = ?
             AND blocked_user_id = ?`,
            [userId, targetId]
        );

        if (result.affectedRows > 1) {

            throw new Error(
                "Unexpected block deletion result"
            );
        }

        const updated = result.affectedRows === 1;

        await connection.commit();

        return res.status(200).json({
            success: true,

            message: updated
                ? "User unblocked successfully"
                : "User is not blocked",

            updated,

            data: {
                userId: targetId,
                blocked: false
            }
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Unblock user rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }

        console.error(
            "Unblock user error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to unblock user"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// ========================================
// GET HIDDEN PROFILES
// GET /api/privacy/hidden
// ========================================

const getHiddenProfiles = async (req, res) => {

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
            message: "Privacy access is restricted"
        });
    }

    // Pagination

    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 10000 ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 100
    ) {

        return res.status(400).json({
            success: false,
            message: "Invalid pagination parameters"
        });
    }

    const offset = (page - 1) * limit;

    let connection;

    try {

        connection = await pool.getConnection();

        // Consistent database snapshot

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Count own hidden profiles

        const [countRows] = await connection.execute(
            `SELECT COUNT(*) AS total
             FROM hidden_users
             WHERE user_id = ?`,
            [userId]
        );

        const total = Number(countRows[0].total);

        // Fetch hidden profiles

        const [rows] = await connection.execute(
            `SELECT
                h.hidden_user_id AS userId,
                u.name,
                u.email,
                u.role,
                u.status,
                h.created_at AS hiddenAt
             FROM hidden_users h
             INNER JOIN users u
                ON u.id = h.hidden_user_id
             WHERE h.user_id = ?
             ORDER BY
                h.created_at DESC,
                h.hidden_user_id DESC
             LIMIT ? OFFSET ?`,
            [userId, limit, offset]
        );

        // Return minimum required information

        const hiddenProfiles = rows.map((row) => ({

            userId: Number(row.userId),

            name: isNotificationDemoAccount(row)
                ? row.name
                : "Unavailable account",

            hiddenAt: row.hiddenAt
        }));

        const totalPages = Math.ceil(total / limit);

        await connection.commit();

        return res.status(200).json({
            success: true,

            message: "Hidden profiles fetched successfully",

            count: hiddenProfiles.length,

            pagination: {
                page,
                limit,
                total,
                totalPages,
                hasNextPage: page < totalPages,
                hasPreviousPage: page > 1
            },

            data: hiddenProfiles
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Hidden profiles rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }

        console.error(
            "Get hidden profiles error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch hidden profiles"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// ========================================
// HIDE PROFILE
// POST /api/privacy/hidden/:targetId
// ========================================

const hideProfile = async (req, res) => {

    const userId = Number(req.user?.id);
    const targetId = Number(req.params.targetId);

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
            message: "Privacy access is restricted"
        });
    }

    // Validate target user

    if (
        !/^[1-9][0-9]{0,9}$/.test(
            req.params.targetId || ""
        ) ||
        !isValidPrivacyTarget(userId, targetId)
    ) {

        return res.status(400).json({
            success: false,
            message: "Invalid privacy target"
        });
    }

    // Require JSON content type

    if (!req.is("application/json")) {

        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    // Reject unexpected body fields

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length !== 0
    ) {

        return res.status(400).json({
            success: false,
            message: "Unexpected request body fields"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Lock both accounts in consistent order

        const accounts = await lockParticipants(
    connection,
    userId,
    targetId
);

        const currentUser = accounts.find(
            user => Number(user.id) === userId
        );

        const targetUser = accounts.find(
            user => Number(user.id) === targetId
        );

        // Verify authenticated account

        if (
            !currentUser ||
            !isNotificationDemoAccount(currentUser)
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Privacy access is restricted"
            });
        }

        // Verify target demo account

        if (
            !targetUser ||
            !isNotificationDemoAccount(targetUser)
        ) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Target account unavailable"
            });
        }

        // Check existing hidden profile

        const alreadyHidden = await hasPrivacyRecord(
            connection,
            userId,
            targetId,
            "hide"
        );

        if (alreadyHidden) {

            await connection.commit();

            return res.status(200).json({
                success: true,
                message: "Profile is already hidden",
                updated: false,
                data: {
                    userId: targetId,
                    hidden: true
                }
            });
        }

        // Create hidden profile record

        const [result] = await connection.execute(
            `INSERT INTO hidden_users (
                user_id,
                hidden_user_id
             )
             VALUES (?, ?)`,
            [userId, targetId]
        );

        if (result.affectedRows !== 1) {

            throw new Error(
                "Unable to create hidden profile record"
            );
        }

        // Commit transaction

        await connection.commit();

        return res.status(201).json({
            success: true,
            message: "Profile hidden successfully",
            updated: true,
            data: {
                userId: targetId,
                hidden: true
            }
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Hide profile rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }

        if (error.code === "ER_DUP_ENTRY") {

            return res.status(409).json({
                success: false,
                message: "Hidden profile record already exists"
            });
        }

        console.error(
            "Hide profile error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to hide profile"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// ========================================
// UNHIDE PROFILE
// DELETE /api/privacy/hidden/:targetId
// ========================================

const unhideProfile = async (req, res) => {

    const userId = Number(req.user?.id);
    const targetId = Number(req.params.targetId);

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
            message: "Privacy access is restricted"
        });
    }

    // Validate target user

    if (
        !/^[1-9][0-9]{0,9}$/.test(
            req.params.targetId || ""
        ) ||
        !isValidPrivacyTarget(userId, targetId)
    ) {

        return res.status(400).json({
            success: false,
            message: "Invalid privacy target"
        });
    }

    // Require JSON content type

    if (!req.is("application/json")) {

        return res.status(415).json({
            success: false,
            message: "Content-Type must be application/json"
        });
    }

    // Reject unexpected body fields

    if (
        !req.body ||
        typeof req.body !== "object" ||
        Array.isArray(req.body) ||
        Object.keys(req.body).length !== 0
    ) {

        return res.status(400).json({
            success: false,
            message: "Unexpected request body fields"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Lock accounts in consistent order

        const accounts = await lockParticipants(
    connection,
    userId,
    targetId
);

        const currentUser = accounts.find(
            user => Number(user.id) === userId
        );

        // Verify authenticated account

        if (
            !currentUser ||
            !isNotificationDemoAccount(currentUser)
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Privacy access is restricted"
            });
        }

        // Remove only the authenticated user's
        // hidden profile record.
        // Allow removal of unavailable accounts.

        const [result] = await connection.execute(
            `DELETE FROM hidden_users
             WHERE user_id = ?
             AND hidden_user_id = ?`,
            [userId, targetId]
        );

        if (result.affectedRows > 1) {

            throw new Error(
                "Unexpected hidden profile deletion result"
            );
        }

        const updated = result.affectedRows === 1;

        // Commit transaction

        await connection.commit();

        return res.status(200).json({
            success: true,

            message: updated
                ? "Profile restored successfully"
                : "Profile is not hidden",

            updated,

            data: {
                userId: targetId,
                hidden: false
            }
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch (rollbackError) {

                console.error(
                    "Unhide profile rollback error:",
                    rollbackError.code || "INTERNAL_ERROR"
                );
            }
        }

        console.error(
            "Unhide profile error:",
            error.code || "INTERNAL_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to restore profile"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};



module.exports = {
    getBlockedUsers,
    blockUser,
    unblockUser,
    getHiddenProfiles,
    hideProfile,
    unhideProfile
};