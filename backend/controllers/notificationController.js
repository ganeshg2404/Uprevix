const { isLocalSettingsEnvironment } = require("../utils/settingsHelpers");

const {
    beginWriteTransaction,
    isRetryableTransactionError
} = require("../utils/transactionHelpers");

const { pool } = require("../config/db");

const {
    NOTIFICATION_CATEGORIES,
    isNotificationDemoAccount,
    isValidUserId
} = require("../utils/notificationHelpers");
const {
    isValidNotificationId
} = require("../middleware/notificationValidation");
// ========================================
// GET ALL NOTIFICATIONS
// ========================================

const getNotifications = async (req, res) => {

    const userId = Number(req.user?.id);

    // Local demo security

    if (
        !isLocalSettingsEnvironment() ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isNotificationDemoAccount(req.user) ||
        !isValidUserId(userId)
    ) {
        return res.status(403).json({
            success: false,
            message: "Notification access restricted"
        });
    }

    // Pagination

    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    const category = req.query.category ?? "all";
    const status = req.query.status ?? "all";

    // Defensive validation

    if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 10000 ||
        !Number.isSafeInteger(limit) ||
        limit < 1 ||
        limit > 100 ||
        !["all", ...NOTIFICATION_CATEGORIES]
            .includes(category) ||
        !["all", "read", "unread"]
            .includes(status)
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid notification filters"
        });
    }

    const offset = (page - 1) * limit;

    let connection;

    try {

        connection = await pool.getConnection();

        // Consistent pagination snapshot

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Ownership restriction

        const conditions = [
            "n.user_id = ?"
        ];

        const params = [userId];

        // Category filter

        if (category !== "all") {

            conditions.push("n.category = ?");
            params.push(category);
        }

        // Read status filter

        if (status === "read") {

            conditions.push("n.is_read = 1");

        } else if (status === "unread") {

            conditions.push("n.is_read = 0");
        }

        const whereClause =
            conditions.join(" AND ");

        // Count filtered notifications

        const [countRows] = await connection.execute(
            `SELECT COUNT(*) AS total
             FROM notifications n
             WHERE ${whereClause}`,
            params
        );

        const total = Number(countRows[0].total);

        // Fetch notifications

        const [rows] = await connection.execute(
            `SELECT
                CAST(n.id AS CHAR) AS id,
                n.category,
                n.title,
                n.message,
                n.is_read AS isRead,
                n.created_at AS createdAt

             FROM notifications n

             WHERE ${whereClause}

             ORDER BY
                n.created_at DESC,
                n.id DESC

             LIMIT ? OFFSET ?`,
            [
                ...params,
                limit,
                offset
            ]
        );

        // Count all unread notifications

        const [unreadRows] = await connection.execute(
            `SELECT COUNT(*) AS unreadCount
             FROM notifications
             WHERE user_id = ?
             AND is_read = 0`,
            [userId]
        );

        const unreadCount =
            Number(unreadRows[0].unreadCount);

        await connection.commit();

        // Format response

        const notifications = rows.map(row => ({
            id: row.id,
            category: row.category,
            title: row.title,
            message: row.message,
            isRead: Number(row.isRead) === 1,
            createdAt: row.createdAt
        }));

        const totalPages =
            Math.ceil(total / limit);

        res.setHeader(
            "Cache-Control",
            "no-store, private"
        );

        res.setHeader("Pragma", "no-cache");

        return res.status(200).json({

            success: true,

            message: "Notifications fetched successfully",

            count: notifications.length,

            unreadCount,

            pagination: {
                page,
                limit,
                total,
                totalPages,
                hasNextPage: page < totalPages,
                hasPreviousPage: page > 1
            },

            filters: {
                category,
                status
            },

            data: notifications

        });

    } catch (error) {

        if (connection) {

            await connection.rollback()
                .catch(() => {});
        }

        console.error(
            "Get notifications error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch notifications"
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
// GET UNREAD NOTIFICATION COUNT
// ========================================

const getUnreadNotificationCount = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent private response caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo security

    if (
        !isLocalSettingsEnvironment() ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isNotificationDemoAccount(req.user) ||
        !isValidUserId(userId)
    ) {
        return res.status(403).json({
            success: false,
            message: "Notification access restricted"
        });
    }

    try {

        // Count unread notifications by category

        const [rows] = await pool.execute(
            `SELECT
                COUNT(*) AS unreadCount,

                COALESCE(SUM(
                    CASE
                        WHEN category = 'exchange'
                        THEN 1 ELSE 0
                    END
                ), 0) AS exchangeCount,

                COALESCE(SUM(
                    CASE
                        WHEN category = 'session'
                        THEN 1 ELSE 0
                    END
                ), 0) AS sessionCount,

                COALESCE(SUM(
                    CASE
                        WHEN category = 'message'
                        THEN 1 ELSE 0
                    END
                ), 0) AS messageCount,

                COALESCE(SUM(
                    CASE
                        WHEN category = 'system'
                        THEN 1 ELSE 0
                    END
                ), 0) AS systemCount

             FROM notifications

             WHERE user_id = ?
             AND is_read = 0`,

            [userId]
        );

        const counts = rows[0];

        return res.status(200).json({

            success: true,

            message: "Unread notification count fetched successfully",

            data: {

                unreadCount:
                    Number(counts.unreadCount),

                categories: {

                    exchange:
                        Number(counts.exchangeCount),

                    session:
                        Number(counts.sessionCount),

                    message:
                        Number(counts.messageCount),

                    system:
                        Number(counts.systemCount)

                }
            }
        });

    } catch (error) {

        console.error(
            "Unread notification count error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({

            success: false,

            message: "Unable to fetch unread notification count"

        });
    }
};

// ========================================
// MODULE EXPORTS
// ========================================

// ========================================
// MARK SINGLE NOTIFICATION AS READ
// ========================================

const markNotificationRead = async (req, res) => {

    const userId = Number(req.user?.id);

    const notificationId = req.params.id;

    // Prevent private response caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo security

    if (
        !isLocalSettingsEnvironment() ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isNotificationDemoAccount(req.user) ||
        !isValidUserId(userId)
    ) {
        return res.status(403).json({
            success: false,
            message: "Notification access restricted"
        });
    }

    // Validate notification ID

    if (!isValidNotificationId(notificationId)) {

        return res.status(400).json({
            success: false,
            message: "Invalid notification ID"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const [lockedUsers] = await connection.execute(
            "SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
            [userId]
        );

        if (
            lockedUsers.length !== 1 ||
            !isNotificationDemoAccount(lockedUsers[0])
        ) {
            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Notification access restricted"
            });
        }



        // Verify notification ownership

        const [rows] = await connection.execute(
            `SELECT
                CAST(id AS CHAR) AS id,
                is_read AS isRead

             FROM notifications

             WHERE id = CAST(? AS UNSIGNED)
             AND user_id = ?

             LIMIT 1

             FOR UPDATE`,
            [
                notificationId,
                userId
            ]
        );

        // Notification missing or not owned

        if (!rows.length) {

            await connection.rollback();

            return res.status(404).json({

                success: false,

                message: "Notification not found"

            });
        }

        // Already read notification

        if (Number(rows[0].isRead) === 1) {

            await connection.commit();

            return res.status(200).json({

                success: true,

                message: "Notification already marked as read",

                data: {

                    id: notificationId,

                    isRead: true,

                    updated: false

                }
            });
        }

        // Update unread notification

        const [result] = await connection.execute(
            `UPDATE notifications

             SET is_read = 1

             WHERE id = CAST(? AS UNSIGNED)
             AND user_id = ?
             AND is_read = 0`,
            [
                notificationId,
                userId
            ]
        );

        if (result.affectedRows !== 1) {

            throw new Error(
                "Notification update failed"
            );
        }

        await connection.commit();

        // Success response

        return res.status(200).json({

            success: true,

            message: "Notification marked as read",

            data: {

                id: notificationId,

                isRead: true,

                updated: true

            }
        });

    } catch (error) {

        if (connection) {

            await connection.rollback()
                .catch(() => {});
        }


        if (isRetryableTransactionError(error)) {
            return res.status(409).json({
                success: false,
                message: "Database conflict. Please retry."
            });
        }

        console.error(
            "Mark notification read error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({

            success: false,

            message: "Unable to mark notification as read"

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
// MARK ALL NOTIFICATIONS AS READ
// ========================================

const markAllNotificationsRead = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent private response caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo security

    if (
        !isLocalSettingsEnvironment() ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isNotificationDemoAccount(req.user) ||
        !isValidUserId(userId)
    ) {
        return res.status(403).json({

            success: false,

            message: "Notification access restricted"

        });
    }

    let connection;

    try {
        connection = await pool.getConnection();
        await beginWriteTransaction(connection);

        const [lockedUsers] = await connection.execute(
            "SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
            [userId]
        );

        await connection.commit();

        if (
            lockedUsers.length !== 1 ||
            !isNotificationDemoAccount(lockedUsers[0])
        ) {
            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Notification access restricted"
            });
        }



        // Mark only the current user's
        // unread notifications as read

        const [result] = await connection.execute(
            `UPDATE notifications

             SET is_read = 1

             WHERE user_id = ?
             AND is_read = 0`,

            [userId]
        );

        const markedAsRead = result.affectedRows;

        // Success response

        return res.status(200).json({

            success: true,

            message: markedAsRead > 0
                ? "All notifications marked as read"
                : "No unread notifications found",

            data: {

                markedAsRead

            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {
            return res.status(409).json({
                success: false,
                message: "Database conflict. Please retry."
            });
        }



        console.error(
            "Mark all notifications read error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({

            success: false,

            message: "Unable to mark all notifications as read"

        });
    } finally {
        if (connection) connection.release();
    }
};

// ========================================
// MODULE EXPORTS
// ========================================

// ========================================
// DELETE SINGLE NOTIFICATION
// ========================================

const deleteNotification = async (req, res) => {

    const userId = Number(req.user?.id);

    const notificationId = req.params.id;

    // Prevent private response caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo security

    if (
        !isLocalSettingsEnvironment() ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isNotificationDemoAccount(req.user) ||
        !isValidUserId(userId)
    ) {
        return res.status(403).json({

            success: false,

            message: "Notification access restricted"

        });
    }

    // Validate notification ID

    if (!isValidNotificationId(notificationId)) {

        return res.status(400).json({

            success: false,

            message: "Invalid notification ID"

        });
    }

    let connection;

    try {
        connection = await pool.getConnection();
        await beginWriteTransaction(connection);

        const [lockedUsers] = await connection.execute(
            "SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
            [userId]
        );

        await connection.commit();

        if (
            lockedUsers.length !== 1 ||
            !isNotificationDemoAccount(lockedUsers[0])
        ) {
            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Notification access restricted"
            });
        }



        // Delete only the notification
        // belonging to the authenticated user

        const [result] = await connection.execute(
            `DELETE FROM notifications

             WHERE id = CAST(? AS UNSIGNED)
             AND user_id = ?`,

            [
                notificationId,
                userId
            ]
        );

        // Notification missing or not owned

        if (result.affectedRows === 0) {

            return res.status(404).json({

                success: false,

                message: "Notification not found"

            });
        }

        // Success response

        return res.status(200).json({

            success: true,

            message: "Notification deleted successfully",

            data: {

                id: notificationId,

                deleted: true

            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {
            return res.status(409).json({
                success: false,
                message: "Database conflict. Please retry."
            });
        }



        console.error(
            "Delete notification error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({

            success: false,

            message: "Unable to delete notification"

        });
    } finally {
        if (connection) connection.release();
    }
};

// ========================================
// MODULE EXPORTS
// ========================================

// ========================================
// DELETE ALL NOTIFICATIONS
// ========================================

const deleteAllNotifications = async (req, res) => {

    const userId = Number(req.user?.id);

    // Prevent private response caching

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    // Local demo security

    if (
        !isLocalSettingsEnvironment() ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isNotificationDemoAccount(req.user) ||
        !isValidUserId(userId)
    ) {
        return res.status(403).json({

            success: false,

            message: "Notification access restricted"

        });
    }

    // Require explicit confirmation

    if (req.body?.confirm !== true) {

        return res.status(400).json({

            success: false,

            message: "Confirmation is required to delete all notifications"

        });
    }

    let connection;

    try {
        connection = await pool.getConnection();
        await beginWriteTransaction(connection);

        const [lockedUsers] = await connection.execute(
            "SELECT id, email, role, status FROM users WHERE id = ? LIMIT 1 FOR UPDATE",
            [userId]
        );

        await connection.commit();

        if (
            lockedUsers.length !== 1 ||
            !isNotificationDemoAccount(lockedUsers[0])
        ) {
            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Notification access restricted"
            });
        }



        // Delete only notifications belonging
        // to the authenticated user

        const [result] = await connection.execute(
            `DELETE FROM notifications
             WHERE user_id = ?`,

            [userId]
        );

        const deletedCount = result.affectedRows;

        // Success response

        return res.status(200).json({

            success: true,

            message: deletedCount > 0
                ? "All notifications deleted successfully"
                : "No notifications found",

            data: {

                deletedCount

            }
        });

    } catch (error) {
        if (connection) {
            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {
            return res.status(409).json({
                success: false,
                message: "Database conflict. Please retry."
            });
        }



        console.error(
            "Delete all notifications error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({

            success: false,

            message: "Unable to delete all notifications"

        });
    } finally {
        if (connection) connection.release();
    }
};

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {

    getNotifications,

    getUnreadNotificationCount,

    markNotificationRead,

    markAllNotificationsRead,

    deleteNotification,

    deleteAllNotifications

};
