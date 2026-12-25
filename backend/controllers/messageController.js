
const {
    beginWriteTransaction,
    lockParticipants,
    areLockedParticipantsEligible,
    isRetryableTransactionError
} = require("../utils/transactionHelpers");

const { pool } = require("../config/db");
const {
    createNotification
} = require("../utils/notificationHelpers");
const {
    isDemoAccount,
    areDemoParticipants,
    getAcceptedExchange,
    hasPrivacyRestriction
} = require("../utils/messageHelpers");

// ========================================
// CREATE CONVERSATION
// ========================================


async function lockMessagingAccess(
    connection,
    userId,
    recordId,
    conversationMode
) {

    const previewSql = conversationMode
        ? "SELECT c.exchange_id, er.sender_id, er.receiver_id FROM conversations c JOIN exchange_requests er ON er.id = c.exchange_id WHERE c.id = ? AND (er.sender_id = ? OR er.receiver_id = ?)"
        : "SELECT id AS exchange_id, sender_id, receiver_id FROM exchange_requests WHERE id = ? AND (sender_id = ? OR receiver_id = ?)";

    const [previewRows] = await connection.execute(
        previewSql,
        [recordId, userId, userId]
    );

    if (previewRows.length !== 1) {
        return 404;
    }

    const preview = previewRows[0];

    const participants = await lockParticipants(
        connection,
        Number(preview.sender_id),
        Number(preview.receiver_id)
    );

    if (!areLockedParticipantsEligible(participants)) {
        return 403;
    }

    const [exchanges] = await connection.execute(
        "SELECT id, sender_id, receiver_id, status FROM exchange_requests WHERE id = ? AND (sender_id = ? OR receiver_id = ?) FOR UPDATE",
        [preview.exchange_id, userId, userId]
    );

    if (exchanges.length !== 1) {
        return 404;
    }

    const exchange = exchanges[0];

    if (
        Number(exchange.sender_id) !== Number(preview.sender_id) ||
        Number(exchange.receiver_id) !== Number(preview.receiver_id)
    ) {
        return 409;
    }

    if (exchange.status !== "accepted") {
        return conversationMode ? 403 : 404;
    }

    if (conversationMode) {

        const [conversations] = await connection.execute(
            "SELECT id, exchange_id FROM conversations WHERE id = ? FOR UPDATE",
            [recordId]
        );

        if (conversations.length !== 1) {
            return 404;
        }

        if (
            Number(conversations[0].exchange_id) !==
            Number(exchange.id)
        ) {
            return 409;
        }
    }

    return 200;
}

const createConversation = async (req, res) => {

    const userId = Number(req.user?.id);
    const exchangeId = Number(req.body.exchangeId);

    // Local fictional demo accounts only
    if (
        process.env.NODE_ENV !== "development" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        !isDemoAccount(req.user)
    ) {
        return res.status(403).json({
            success: false,
            message: "Messaging is restricted to local demo accounts"
        });
    }

    if (
        !Number.isSafeInteger(exchangeId) ||
        exchangeId < 1 ||
        exchangeId > 4294967295
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid exchange ID"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const accessStatus = await lockMessagingAccess(
            connection,
            userId,
            exchangeId,
            false
        );

        if (accessStatus !== 200) {
            await connection.rollback();

            return res.status(accessStatus).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Lock exchange record
        const [lockedRows] = await connection.execute(
            `SELECT id
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             AND status = 'accepted'
             `,
            [exchangeId, userId, userId]
        );

        if (lockedRows.length === 0) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Accepted exchange not found"
            });
        }

        // Verify accepted exchange
        const exchange = await getAcceptedExchange(
            connection,
            exchangeId,
            userId
        );

        if (!exchange) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Accepted exchange not found"
            });
        }

        // Get participant IDs
        const [participants] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?`,
            [exchangeId]
        );

        const senderId = Number(participants[0].sender_id);
        const receiverId = Number(participants[0].receiver_id);

        const partnerId =
            senderId === userId
                ? receiverId
                : senderId;

        // Verify fictional participants
        const validParticipants = await areDemoParticipants(
            connection,
            senderId,
            receiverId
        );

        if (!validParticipants) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Messaging participants are unavailable"
            });
        }

        // Check privacy restrictions
        const restricted = await hasPrivacyRestriction(
            connection,
            userId,
            partnerId
        );

        if (restricted) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Check existing conversation
        const [existing] = await connection.execute(
            `SELECT id, exchange_id, created_at, updated_at
             FROM conversations
             WHERE exchange_id = ?
             LIMIT 1`,
            [exchangeId]
        );

        if (existing.length > 0) {

            await connection.commit();

            return res.status(200).json({
                success: true,
                message: "Conversation already exists",
                data: {
                    id: existing[0].id,
                    exchangeId,
                    partnerId,
                    createdAt: existing[0].created_at,
                    updatedAt: existing[0].updated_at
                }
            });
        }

        // Create new conversation
        const [result] = await connection.execute(
            `INSERT INTO conversations (exchange_id)
             VALUES (?)`,
            [exchangeId]
        );

        const [created] = await connection.execute(
            `SELECT id, exchange_id, created_at, updated_at
             FROM conversations
             WHERE id = ?`,
            [result.insertId]
        );

        await connection.commit();

        return res.status(201).json({
            success: true,
            message: "Conversation created successfully",
            data: {
                id: created[0].id,
                exchangeId,
                partnerId,
                createdAt: created[0].created_at,
                updatedAt: created[0].updated_at
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        if (error.code === "ER_DUP_ENTRY") {
            return res.status(409).json({
                success: false,
                message: "Conversation already exists"
            });
        }

        if (isRetryableTransactionError(error)) {

            return res.status(409).json({
                success: false,
                message: "Messaging conflict. Please retry."
            });
        }

        console.error(
            "Create conversation error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to create conversation"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};

// ========================================
// EXPORT CONTROLLERS
// ========================================
// ========================================
// GET ALL CONVERSATIONS
// ========================================

const getConversations = async (req, res) => {

    const userId = Number(req.user?.id);

    const demoEmails = [
        "test@example.com",
        "partner-a@example.com",
        "partner-b@example.com",
        "partner-c@example.com",
        "partner-d@example.com"
    ];

    // Local demo security check
    if (
        process.env.NODE_ENV !== "development" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        req.user?.role !== "user" ||
        req.user?.status !== "active" ||
        !demoEmails.includes(req.user?.email)
    ) {
        return res.status(403).json({
            success: false,
            message: "Messaging is restricted to local demo accounts"
        });
    }

    const page = Number(req.query.page ?? 1);
    const limit = Number(req.query.limit ?? 20);

    // Pagination validation
    if (
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 100000 ||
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

        // Consistent snapshot for count and listing
        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Common conversation access conditions
        const accessQuery = `
            FROM conversations c

            INNER JOIN exchange_requests er
                ON er.id = c.exchange_id

            INNER JOIN users sender
                ON sender.id = er.sender_id

            INNER JOIN users receiver
                ON receiver.id = er.receiver_id

            INNER JOIN users partner
                ON partner.id = CASE
                    WHEN er.sender_id = ?
                    THEN er.receiver_id
                    ELSE er.sender_id
                END

            INNER JOIN skills learn_skill
                ON learn_skill.id = er.learn_skill_id

            INNER JOIN skills teach_skill
                ON teach_skill.id = er.teach_skill_id

            WHERE
                (er.sender_id = ? OR er.receiver_id = ?)

                AND er.status = 'accepted'

                AND sender.status = 'active'
                AND receiver.status = 'active'

                AND sender.role = 'user'
                AND receiver.role = 'user'

                AND sender.email IN (?, ?, ?, ?, ?)
                AND receiver.email IN (?, ?, ?, ?, ?)

                AND NOT EXISTS (
                    SELECT 1
                    FROM blocked_users b
                    WHERE
                        (
                            b.user_id = er.sender_id
                            AND b.blocked_user_id = er.receiver_id
                        )
                        OR
                        (
                            b.user_id = er.receiver_id
                            AND b.blocked_user_id = er.sender_id
                        )
                )

                AND NOT EXISTS (
                    SELECT 1
                    FROM hidden_users h
                    WHERE
                        (
                            h.user_id = er.sender_id
                            AND h.hidden_user_id = er.receiver_id
                        )
                        OR
                        (
                            h.user_id = er.receiver_id
                            AND h.hidden_user_id = er.sender_id
                        )
                )
        `;

        const accessParams = [
            userId,
            userId,
            userId,
            ...demoEmails,
            ...demoEmails
        ];

        // Count accessible conversations
        const [countRows] = await connection.execute(
            `SELECT COUNT(*) AS total
             ${accessQuery}`,
            accessParams
        );

        const total = Number(countRows[0].total);

        // Retrieve conversations
        const [rows] = await connection.execute(
            `
            SELECT

                c.id,
                c.exchange_id AS exchangeId,

                partner.id AS partnerId,
                partner.name AS partnerName,

                CASE
                    WHEN er.sender_id = ?
                    THEN learn_skill.name
                    ELSE teach_skill.name
                END AS learnSkill,

                CASE
                    WHEN er.sender_id = ?
                    THEN teach_skill.name
                    ELSE learn_skill.name
                END AS teachSkill,

                (
                    SELECT m.message_text
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.created_at DESC, m.id DESC
                    LIMIT 1
                ) AS lastMessage,

                (
                    SELECT m.created_at
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.created_at DESC, m.id DESC
                    LIMIT 1
                ) AS lastMessageAt,

                (
                    SELECT m.sender_id
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    ORDER BY m.created_at DESC, m.id DESC
                    LIMIT 1
                ) AS lastMessageSenderId,

                (
                    SELECT COUNT(*)
                    FROM messages m
                    WHERE m.conversation_id = c.id
                    AND m.sender_id = partner.id
                    AND m.is_read = 0
                ) AS unreadCount,

                c.created_at AS createdAt,
                c.updated_at AS updatedAt

            ${accessQuery}

            ORDER BY
                COALESCE(lastMessageAt, c.created_at) DESC,
                c.id DESC

            LIMIT ? OFFSET ?
            `,
            [
                userId,
                userId,
                ...accessParams,
                limit,
                offset
            ]
        );

        const conversations = rows.map(row => ({
            id: Number(row.id),
            exchangeId: Number(row.exchangeId),
            partnerId: Number(row.partnerId),
            partnerName: row.partnerName,
            learnSkill: row.learnSkill,
            teachSkill: row.teachSkill,
            lastMessage: row.lastMessage,
            lastMessageAt: row.lastMessageAt,
            lastMessageSenderId: row.lastMessageSenderId
                ? Number(row.lastMessageSenderId)
                : null,
            unreadCount: Number(row.unreadCount),
            createdAt: row.createdAt,
            updatedAt: row.updatedAt
        }));

        await connection.commit();

        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message: "Conversations retrieved successfully",
            count: conversations.length,
            pagination: {
                page,
                limit,
                total,
                totalPages: Math.ceil(total / limit),
                hasNextPage: page * limit < total,
                hasPreviousPage: page > 1
            },
            data: conversations
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        console.error(
            "Get conversations error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve conversations"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};
// ========================================
// SEND MESSAGE
// ========================================

const sendMessage = async (req, res) => {

    const userId = Number(req.user?.id);
    const conversationId = Number(req.params.id);

    const demoEmails = [
        "test@example.com",
        "partner-a@example.com",
        "partner-b@example.com",
        "partner-c@example.com",
        "partner-d@example.com"
    ];

    res.set("Cache-Control", "no-store");

    // Authentication check
    if (!req.user || !Number.isSafeInteger(userId) || userId < 1) {
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    // Local fictional demo restriction
    if (
        process.env.NODE_ENV !== "development" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        req.user.role !== "user" ||
        req.user.status !== "active" ||
        !demoEmails.includes(req.user.email)
    ) {
        return res.status(403).json({
            success: false,
            message: "Messaging is restricted to local demo accounts"
        });
    }

    // Validate conversation ID
    if (
        !Number.isSafeInteger(conversationId) ||
        conversationId < 1 ||
        conversationId > 4294967295
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid conversation ID"
        });
    }

    // Validate message
    const message = req.body?.message;

    if (typeof message !== "string") {
        return res.status(400).json({
            success: false,
            message: "Message must be a string"
        });
    }

    const messageText = message.trim();

    if (
        messageText.length === 0 ||
        messageText.length > 1000
    ) {
        return res.status(400).json({
            success: false,
            message: "Message must contain 1 to 1000 characters"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const accessStatus = await lockMessagingAccess(
            connection,
            userId,
            conversationId,
            true
        );

        if (accessStatus !== 200) {
            await connection.rollback();

            return res.status(accessStatus).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Verify conversation ownership
        const [conversations] = await connection.execute(
            `
            SELECT
                c.id,
                c.exchange_id,
                er.sender_id,
                er.receiver_id,
                er.status

            FROM conversations c

            INNER JOIN exchange_requests er
                ON er.id = c.exchange_id

            WHERE c.id = ?
                AND (
                    er.sender_id = ?
                    OR er.receiver_id = ?
                )

            
            `,
            [conversationId, userId, userId]
        );

        if (conversations.length === 0) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Conversation not found"
            });
        }

        const conversation = conversations[0];

        // Accepted exchange required
        if (conversation.status !== "accepted") {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        const senderId = Number(conversation.sender_id);
        const receiverId = Number(conversation.receiver_id);

        const partnerId =
            senderId === userId
                ? receiverId
                : senderId;

        // Verify both participants
        const [participants] = await connection.execute(
            `
            SELECT id, name, email, role, status
            FROM users
            WHERE id IN (?, ?)
            `,
            [userId, partnerId]
        );

        const validParticipants =
            participants.length === 2 &&
            participants.every(user =>
                user.role === "user" &&
                user.status === "active" &&
                demoEmails.includes(user.email)
            );

        if (!validParticipants) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Messaging participants are unavailable"
            });
        }

        // Check blocked users in both directions
        const [blocked] = await connection.execute(
            `
            SELECT 1
            FROM blocked_users
            WHERE
                (user_id = ? AND blocked_user_id = ?)
                OR
                (user_id = ? AND blocked_user_id = ?)
            LIMIT 1
            `,
            [userId, partnerId, partnerId, userId]
        );

        // Check hidden users in both directions
        const [hidden] = await connection.execute(
            `
            SELECT 1
            FROM hidden_users
            WHERE
                (user_id = ? AND hidden_user_id = ?)
                OR
                (user_id = ? AND hidden_user_id = ?)
            LIMIT 1
            `,
            [userId, partnerId, partnerId, userId]
        );

        if (blocked.length > 0 || hidden.length > 0) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Save message in database
        await connection.execute(
            `
            INSERT INTO messages (
                conversation_id,
                sender_id,
                message_text,
                is_read
            )
            VALUES (?, ?, ?, 0)
            `,
            [
                conversationId,
                userId,
                messageText
            ]
        );

        // Preserve BIGINT message ID precision
        const [inserted] = await connection.query(
            "SELECT CAST(LAST_INSERT_ID() AS CHAR) AS id"
        );

        const messageId = inserted[0].id;

        // Update conversation activity
        await connection.execute(
            `
            UPDATE conversations
            SET updated_at = CURRENT_TIMESTAMP
            WHERE id = ?
            `,
            [conversationId]
        );

        // Retrieve saved message
        const [messages] = await connection.execute(
            `
            SELECT
                CAST(m.id AS CHAR) AS id,
                m.conversation_id AS conversationId,
                m.sender_id AS senderId,
                u.name AS senderName,
                m.message_text AS message,
                m.is_read AS isRead,
                m.created_at AS createdAt

            FROM messages m

            INNER JOIN users u
                ON u.id = m.sender_id

            WHERE m.id = ?
            `,
            [messageId]
        );

        const savedMessage = messages[0];

// Generate notification for the message recipient

await createNotification(
    {
        userId: partnerId,

        actorId: userId,

        category: "message",

        title: "New message",

        message: "You have a new message from your exchange partner."
    },
    connection
);

await connection.commit();

        return res.status(201).json({
            success: true,
            message: "Message sent successfully",
            data: {
                id: savedMessage.id,
                conversationId: Number(
                    savedMessage.conversationId
                ),
                senderId: Number(savedMessage.senderId),
                senderName: savedMessage.senderName,
                message: savedMessage.message,
                isRead: Boolean(savedMessage.isRead),
                createdAt: savedMessage.createdAt
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {

            return res.status(409).json({
                success: false,
                message: "Messaging conflict. Please retry."
            });
        }

        console.error(
            "Send message error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to send message"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};
// ========================================
// GET MESSAGE HISTORY
// ========================================

const getMessages = async (req, res) => {

    const userId = Number(req.user?.id);
    const conversationId = Number(req.params.id);

    const demoEmails = [
        "test@example.com",
        "partner-a@example.com",
        "partner-b@example.com",
        "partner-c@example.com",
        "partner-d@example.com"
    ];

    res.set("Cache-Control", "no-store");

    // Authentication check
    if (
        !req.user ||
        !Number.isSafeInteger(userId) ||
        userId < 1
    ) {
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    // Local demo restriction
    if (
        process.env.NODE_ENV !== "development" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        req.user.role !== "user" ||
        req.user.status !== "active" ||
        !demoEmails.includes(req.user.email)
    ) {
        return res.status(403).json({
            success: false,
            message: "Messaging is restricted to local demo accounts"
        });
    }

    // Conversation ID validation
    if (
        !Number.isSafeInteger(conversationId) ||
        conversationId < 1 ||
        conversationId > 4294967295
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid conversation ID"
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

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.beginTransaction();

        // Verify conversation ownership
        const [conversations] = await connection.execute(
            `
            SELECT
                c.id,
                c.exchange_id,
                er.sender_id,
                er.receiver_id,
                er.status

            FROM conversations c

            INNER JOIN exchange_requests er
                ON er.id = c.exchange_id

            WHERE c.id = ?
                AND (
                    er.sender_id = ?
                    OR er.receiver_id = ?
                )
            `,
            [conversationId, userId, userId]
        );

        if (conversations.length === 0) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Conversation not found"
            });
        }

        const conversation = conversations[0];

        // Accepted exchange verification
        if (conversation.status !== "accepted") {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        const partnerId =
            Number(conversation.sender_id) === userId
                ? Number(conversation.receiver_id)
                : Number(conversation.sender_id);

        // Verify both participants
        const [participants] = await connection.execute(
            `
            SELECT id, name, email, role, status
            FROM users
            WHERE id IN (?, ?)
            `,
            [userId, partnerId]
        );

        const validParticipants =
            participants.length === 2 &&
            participants.every(user =>
                user.role === "user" &&
                user.status === "active" &&
                demoEmails.includes(user.email)
            );

        if (!validParticipants) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation participants are unavailable"
            });
        }

        // Blocked users verification
        const [blocked] = await connection.execute(
            `
            SELECT 1
            FROM blocked_users
            WHERE
                (user_id = ? AND blocked_user_id = ?)
                OR
                (user_id = ? AND blocked_user_id = ?)
            LIMIT 1
            `,
            [userId, partnerId, partnerId, userId]
        );

        // Hidden users verification
        const [hidden] = await connection.execute(
            `
            SELECT 1
            FROM hidden_users
            WHERE
                (user_id = ? AND hidden_user_id = ?)
                OR
                (user_id = ? AND hidden_user_id = ?)
            LIMIT 1
            `,
            [userId, partnerId, partnerId, userId]
        );

        if (blocked.length > 0 || hidden.length > 0) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Count total messages
        const [countResult] = await connection.execute(
            `
            SELECT COUNT(*) AS total
            FROM messages
            WHERE conversation_id = ?
                AND sender_id IN (?, ?)
            `,
            [conversationId, userId, partnerId]
        );

        const totalMessages = Number(
            countResult[0].total
        );

        // Retrieve latest messages first
        const [rows] = await connection.execute(
            `
            SELECT
                CAST(m.id AS CHAR) AS id,
                m.conversation_id AS conversationId,
                m.sender_id AS senderId,
                u.name AS senderName,
                m.message_text AS message,
                m.is_read AS isRead,
                m.created_at AS createdAt

            FROM messages m

            INNER JOIN users u
                ON u.id = m.sender_id

            WHERE m.conversation_id = ?
                AND m.sender_id IN (?, ?)

            ORDER BY m.created_at DESC, m.id DESC

            LIMIT ? OFFSET ?
            `,
            [
                conversationId,
                userId,
                partnerId,
                limit,
                offset
            ]
        );

        // Format messages for frontend
        const messages = rows.reverse().map(message => ({

            id: message.id,

            conversationId: Number(
                message.conversationId
            ),

            senderId: Number(message.senderId),

            senderName: message.senderName,

            message: message.message,

            direction:
                Number(message.senderId) === userId
                    ? "sent"
                    : "received",

            isRead: Boolean(message.isRead),

            createdAt: message.createdAt

        }));

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Messages retrieved successfully",

            conversationId,

            count: messages.length,

            pagination: {
                page,
                limit,
                totalMessages,
                totalPages: Math.ceil(
                    totalMessages / limit
                ),
                hasMore:
                    offset + messages.length <
                    totalMessages
            },

            data: messages
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        console.error(
            "Get messages error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve messages"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};
// ========================================
// MARK MESSAGES AS READ
// ========================================

const markMessagesRead = async (req, res) => {

    const userId = Number(req.user?.id);
    const conversationId = Number(req.params.id);

    const demoEmails = [
        "test@example.com",
        "partner-a@example.com",
        "partner-b@example.com",
        "partner-c@example.com",
        "partner-d@example.com"
    ];

    res.set("Cache-Control", "no-store");

    // Authentication verification
    if (
        !req.user ||
        !Number.isSafeInteger(userId) ||
        userId < 1
    ) {
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    // Local demo restriction
    if (
        process.env.NODE_ENV !== "development" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        req.user.role !== "user" ||
        req.user.status !== "active" ||
        !demoEmails.includes(req.user.email)
    ) {
        return res.status(403).json({
            success: false,
            message: "Messaging is restricted to local demo accounts"
        });
    }

    // Conversation ID validation
    if (
        !Number.isSafeInteger(conversationId) ||
        conversationId < 1 ||
        conversationId > 4294967295
    ) {
        return res.status(400).json({
            success: false,
            message: "Invalid conversation ID"
        });
    }

    let connection;

    try {

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const accessStatus = await lockMessagingAccess(
            connection,
            userId,
            conversationId,
            true
        );

        if (accessStatus !== 200) {
            await connection.rollback();

            return res.status(accessStatus).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Verify conversation ownership
        const [conversations] = await connection.execute(
            `
            SELECT
                c.id,
                c.exchange_id,
                er.sender_id,
                er.receiver_id,
                er.status

            FROM conversations c

            INNER JOIN exchange_requests er
                ON er.id = c.exchange_id

            WHERE c.id = ?
                AND (
                    er.sender_id = ?
                    OR er.receiver_id = ?
                )

            
            `,
            [conversationId, userId, userId]
        );

        if (conversations.length === 0) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Conversation not found"
            });
        }

        const conversation = conversations[0];

        if (conversation.status !== "accepted") {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        const partnerId =
            Number(conversation.sender_id) === userId
                ? Number(conversation.receiver_id)
                : Number(conversation.sender_id);

        // Verify both participants
        const [participants] = await connection.execute(
            `
            SELECT id, email, role, status
            FROM users
            WHERE id IN (?, ?)
            `,
            [userId, partnerId]
        );

        const validParticipants =
            participants.length === 2 &&
            participants.every(user =>
                user.role === "user" &&
                user.status === "active" &&
                demoEmails.includes(user.email)
            );

        if (!validParticipants) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation participants are unavailable"
            });
        }

        // Blocked users verification
        const [blocked] = await connection.execute(
            `
            SELECT 1
            FROM blocked_users
            WHERE
                (user_id = ? AND blocked_user_id = ?)
                OR
                (user_id = ? AND blocked_user_id = ?)
            LIMIT 1
            `,
            [userId, partnerId, partnerId, userId]
        );

        // Hidden users verification
        const [hidden] = await connection.execute(
            `
            SELECT 1
            FROM hidden_users
            WHERE
                (user_id = ? AND hidden_user_id = ?)
                OR
                (user_id = ? AND hidden_user_id = ?)
            LIMIT 1
            `,
            [userId, partnerId, partnerId, userId]
        );

        if (blocked.length > 0 || hidden.length > 0) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Conversation is unavailable"
            });
        }

        // Mark only received messages as read
        const [result] = await connection.execute(
            `
            UPDATE messages
            SET is_read = 1
            WHERE conversation_id = ?
                AND sender_id = ?
                AND is_read = 0
            `,
            [conversationId, partnerId]
        );

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Messages marked as read",
            data: {
                conversationId,
                markedAsRead: result.affectedRows
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {

            return res.status(409).json({
                success: false,
                message: "Messaging conflict. Please retry."
            });
        }

        console.error(
            "Mark messages read error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to update message status"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};
// ========================================
// GET UNREAD MESSAGE COUNT
// ========================================

const getUnreadCount = async (req, res) => {

    const userId = Number(req.user?.id);

    const demoEmails = [
        "test@example.com",
        "partner-a@example.com",
        "partner-b@example.com",
        "partner-c@example.com",
        "partner-d@example.com"
    ];

    res.set("Cache-Control", "no-store");

    if (
        !req.user ||
        !Number.isSafeInteger(userId) ||
        userId < 1
    ) {
        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });
    }

    if (
        process.env.NODE_ENV !== "development" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket.remoteAddress) ||
        req.user.role !== "user" ||
        req.user.status !== "active" ||
        !demoEmails.includes(req.user.email)
    ) {
        return res.status(403).json({
            success: false,
            message: "Messaging is restricted to local demo accounts"
        });
    }

    try {

        const [rows] = await pool.execute(
            `
            SELECT
                COUNT(m.id) AS unreadMessages,

                COUNT(
                    DISTINCT c.id
                ) AS unreadConversations

            FROM messages m

            INNER JOIN conversations c
                ON c.id = m.conversation_id

            INNER JOIN exchange_requests er
                ON er.id = c.exchange_id

            INNER JOIN users partner
                ON partner.id = CASE
                    WHEN er.sender_id = ?
                        THEN er.receiver_id
                    ELSE er.sender_id
                END

            INNER JOIN users me
                ON me.id = ?

            WHERE
                (
                    er.sender_id = ?
                    OR er.receiver_id = ?
                )

                AND er.status = 'accepted'

                AND m.sender_id = partner.id

                AND m.is_read = 0

                AND partner.status = 'active'
                AND partner.role = 'user'

                AND me.status = 'active'
                AND me.role = 'user'

                AND partner.email IN (?, ?, ?, ?, ?)
                AND me.email IN (?, ?, ?, ?, ?)

                AND NOT EXISTS (
                    SELECT 1
                    FROM blocked_users b
                    WHERE
                        (
                            b.user_id = ?
                            AND b.blocked_user_id = partner.id
                        )
                        OR
                        (
                            b.user_id = partner.id
                            AND b.blocked_user_id = ?
                        )
                )

                AND NOT EXISTS (
                    SELECT 1
                    FROM hidden_users h
                    WHERE
                        (
                            h.user_id = ?
                            AND h.hidden_user_id = partner.id
                        )
                        OR
                        (
                            h.user_id = partner.id
                            AND h.hidden_user_id = ?
                        )
                )
            `,
            [
                userId,
                userId,
                userId,
                userId,
                ...demoEmails,
                ...demoEmails,
                userId,
                userId,
                userId,
                userId
            ]
        );

        return res.status(200).json({
            success: true,
            message: "Unread count retrieved successfully",
            data: {
                unreadMessages: Number(
                    rows[0].unreadMessages
                ),
                unreadConversations: Number(
                    rows[0].unreadConversations
                )
            }
        });

    } catch (error) {

        console.error(
            "Unread count error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve unread count"
        });
    }
};

module.exports = {
    createConversation,
    getConversations,
    sendMessage,
    getMessages,
    markMessagesRead,
    getUnreadCount
};