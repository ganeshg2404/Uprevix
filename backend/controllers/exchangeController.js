const { pool } = require("../config/db");

const {
    createNotification,
    isNotificationDemoAccount,
    isValidUserId
} = require("../utils/notificationHelpers");

const {
    isLocalSettingsEnvironment
} = require("../utils/settingsHelpers");

const {
    beginWriteTransaction,
    lockParticipants,
    areLockedParticipantsEligible,
    isRetryableTransactionError
} = require("../utils/transactionHelpers");

// ========================================
// DEMO ACCOUNTS
// ========================================

const DEMO_EMAILS = [
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
];

// ========================================
// EXCHANGE ACCESS
// ========================================

const hasExchangeAccess = (req) => {

    return (
        isLocalSettingsEnvironment() &&
        ["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket?.remoteAddress) &&
        isValidUserId(Number(req.user?.id)) &&
        isNotificationDemoAccount(req.user)
    );
};

// ========================================
// CREATE EXCHANGE REQUEST
// ========================================

async function createExchangeRequest(req, res) {

    const senderId = Number(req.user?.id);

    const receiverId = Number(req.body?.receiverId);
    const learnSkillId = Number(req.body?.learnSkillId);
    const teachSkillId = Number(req.body?.teachSkillId);
    const message = req.body?.message;

    let connection;

    try {

        if (!hasExchangeAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Demo access only"
            });
        }

        if (
            !isValidUserId(receiverId) ||
            !isValidUserId(learnSkillId) ||
            !isValidUserId(teachSkillId)
        ) {

            return res.status(400).json({
                success: false,
                message: "Invalid exchange details"
            });
        }

        if (senderId === receiverId) {

            return res.status(400).json({
                success: false,
                message: "Cannot send request to yourself"
            });
        }

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Lock participants before exchange records

        const users = await lockParticipants(
            connection,
            senderId,
            receiverId
        );

        const eligible =
            areLockedParticipantsEligible(users);

        if (!eligible) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Exchange partner unavailable"
            });
        }

        // Check blocked users in both directions

        const [blocked] = await connection.execute(
            `SELECT user_id
             FROM blocked_users
             WHERE
                (user_id = ? AND blocked_user_id = ?)
             OR
                (user_id = ? AND blocked_user_id = ?)
             LIMIT 1`,
            [
                senderId,
                receiverId,
                receiverId,
                senderId
            ]
        );

        // Check hidden users in both directions

        const [hidden] = await connection.execute(
            `SELECT user_id
             FROM hidden_users
             WHERE
                (user_id = ? AND hidden_user_id = ?)
             OR
                (user_id = ? AND hidden_user_id = ?)
             LIMIT 1`,
            [
                senderId,
                receiverId,
                receiverId,
                senderId
            ]
        );

        if (blocked.length || hidden.length) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Exchange partner unavailable"
            });
        }

        // Verify mutual skill compatibility

        const [skills] = await connection.execute(
            `SELECT user_id, skill_id, skill_type
             FROM user_skills
             WHERE user_id IN (?, ?)
             AND skill_id IN (?, ?)`,
            [
                senderId,
                receiverId,
                learnSkillId,
                teachSkillId
            ]
        );

        function hasSkill(userId, skillId, type) {

            return skills.some(skill =>
                Number(skill.user_id) === Number(userId) &&
                Number(skill.skill_id) === Number(skillId) &&
                skill.skill_type === type
            );
        }

        const compatible =

            hasSkill(
                senderId,
                learnSkillId,
                "learning"
            ) &&

            hasSkill(
                receiverId,
                learnSkillId,
                "teaching"
            ) &&

            hasSkill(
                senderId,
                teachSkillId,
                "teaching"
            ) &&

            hasSkill(
                receiverId,
                teachSkillId,
                "learning"
            );

        if (!compatible) {

            await connection.rollback();

            return res.status(400).json({
                success: false,
                message: "Skills are not mutually compatible"
            });
        }

        // Prevent duplicate active exchanges

        const [existing] = await connection.execute(
            `SELECT id
             FROM exchange_requests
             WHERE
             (
                (sender_id = ? AND receiver_id = ?)
                OR
                (sender_id = ? AND receiver_id = ?)
             )
             AND status IN ('pending', 'accepted')
             LIMIT 1`,
            [
                senderId,
                receiverId,
                receiverId,
                senderId
            ]
        );

        if (existing.length > 0) {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "An active exchange already exists"
            });
        }

        // Create exchange request

        const [result] = await connection.execute(
            `INSERT INTO exchange_requests
             (
                sender_id,
                receiver_id,
                learn_skill_id,
                teach_skill_id,
                message,
                status
             )
             VALUES (?, ?, ?, ?, ?, 'pending')`,
            [
                senderId,
                receiverId,
                learnSkillId,
                teachSkillId,
                message || null
            ]
        );

        // Notify receiver

        await createNotification(
            {
                userId: receiverId,
                actorId: senderId,
                category: "exchange",
                title: "New exchange request",
                message: "You have received a new skill exchange request."
            },
            connection
        );

        await connection.commit();

        return res.status(201).json({

            success: true,

            message: "Exchange request sent successfully",

            data: {
                id: result.insertId,
                senderId,
                receiverId,
                learnSkillId,
                teachSkillId,
                status: "pending"
            }
        });

    } catch (error) {

        if (connection) {

            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {

            return res.status(409).json({
                success: false,
                message: "Exchange conflict. Please retry."
            });
        }

        if (error.code === "ER_DUP_ENTRY") {

            return res.status(409).json({
                success: false,
                message: "An active exchange already exists"
            });
        }

        console.error(
            "Exchange request error:",
            error.code || error.name
        );

        return res.status(500).json({
            success: false,
            message: "Unable to create exchange request"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
}

// ========================================
// GET EXCHANGE REQUESTS
// ========================================

async function getExchangeRequests(req, res) {

    const userId = Number(req.user?.id);

    const direction = req.query.direction || "all";
    const status = req.query.status || "all";

    try {

        if (!hasExchangeAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Demo access only"
            });
        }

        const conditions = [];
        const values = [];

        // Direction filtering

        if (direction === "incoming") {

            conditions.push("er.receiver_id = ?");
            values.push(userId);

        } else if (direction === "outgoing") {

            conditions.push("er.sender_id = ?");
            values.push(userId);

        } else {

            conditions.push(
                "(er.sender_id = ? OR er.receiver_id = ?)"
            );

            values.push(userId, userId);
        }

        // Status filtering

        if (status !== "all") {

            conditions.push("er.status = ?");
            values.push(status);
        }

        // Restrict results to fictional demo accounts

        conditions.push(
            "sender.email IN (?, ?, ?, ?, ?)"
        );

        values.push(...DEMO_EMAILS);

        conditions.push(
            "receiver.email IN (?, ?, ?, ?, ?)"
        );

        values.push(...DEMO_EMAILS);

        conditions.push("sender.role = 'user'");
        conditions.push("receiver.role = 'user'");

        conditions.push("sender.status = 'active'");
        conditions.push("receiver.status = 'active'");

        // Exclude blocked accounts

        conditions.push(`
            NOT EXISTS (
                SELECT 1
                FROM blocked_users b
                WHERE
                (
                    b.user_id = er.sender_id
                    AND
                    b.blocked_user_id = er.receiver_id
                )
                OR
                (
                    b.user_id = er.receiver_id
                    AND
                    b.blocked_user_id = er.sender_id
                )
            )
        `);

        // Exclude hidden partners in both directions

        conditions.push(`
            NOT EXISTS (
                SELECT 1
                FROM hidden_users h
                WHERE
                (
                    h.user_id = er.sender_id
                    AND
                    h.hidden_user_id = er.receiver_id
                )
                OR
                (
                    h.user_id = er.receiver_id
                    AND
                    h.hidden_user_id = er.sender_id
                )
            )
        `);

        // Fetch exchange requests

        const [requests] = await pool.execute(
            `SELECT

                er.id,

                er.sender_id AS senderId,
                er.receiver_id AS receiverId,

                sender.name AS senderName,
                receiver.name AS receiverName,

                er.learn_skill_id AS learnSkillId,
                learning.name AS learnSkill,

                er.teach_skill_id AS teachSkillId,
                teaching.name AS teachSkill,

                er.message,
                er.status,

                er.created_at AS createdAt,
                er.updated_at AS updatedAt

             FROM exchange_requests er

             JOIN users sender
                ON sender.id = er.sender_id

             JOIN users receiver
                ON receiver.id = er.receiver_id

             JOIN skills learning
                ON learning.id = er.learn_skill_id

             JOIN skills teaching
                ON teaching.id = er.teach_skill_id

             WHERE ` + conditions.join(" AND ") + `

             ORDER BY er.created_at DESC, er.id DESC`,

            values
        );

        const data = requests.map(request => {

            const outgoing =
                Number(request.senderId) === userId;

            return {
                ...request,

                direction: outgoing
                    ? "outgoing"
                    : "incoming",

                partnerId: outgoing
                    ? request.receiverId
                    : request.senderId,

                partnerName: outgoing
                    ? request.receiverName
                    : request.senderName
            };
        });

        return res.status(200).json({

            success: true,

            message: "Exchange requests fetched successfully",

            total: data.length,

            count: data.length,

            incomingCount: data.filter(
                request => request.direction === "incoming"
            ).length,

            outgoingCount: data.filter(
                request => request.direction === "outgoing"
            ).length,

            pendingCount: data.filter(
                request => request.status === "pending"
            ).length,

            acceptedCount: data.filter(
                request => request.status === "accepted"
            ).length,

            rejectedCount: data.filter(
                request => request.status === "rejected"
            ).length,

            cancelledCount: data.filter(
                request => request.status === "cancelled"
            ).length,

            completedCount: data.filter(
                request => request.status === "completed"
            ).length,

            data
        });

    } catch (error) {

        console.error(
            "Fetch exchange requests error:",
            error.code || error.name
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch exchange requests"
        });
    }
}

// ========================================
// RESPOND TO EXCHANGE REQUEST
// ========================================

async function respondExchangeRequest(req, res) {

    const userId = Number(req.user?.id);
    const exchangeId = Number(req.params.id);
    const { status } = req.body;

    let connection;

    try {

        if (!hasExchangeAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Demo access only"
            });
        }

        if (!isValidUserId(exchangeId)) {

            return res.status(400).json({
                success: false,
                message: "Invalid exchange ID"
            });
        }

        if (!["accepted", "rejected"].includes(status)) {

            return res.status(400).json({
                success: false,
                message: "Invalid request status"
            });
        }

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Read participant IDs before locking

        const [previewRows] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?
             AND receiver_id = ?
             LIMIT 1`,
            [exchangeId, userId]
        );

        if (previewRows.length !== 1) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Exchange request not found"
            });
        }

        const preview = previewRows[0];

        // Lock participants in ascending order

        const users = await lockParticipants(
            connection,
            Number(preview.sender_id),
            Number(preview.receiver_id)
        );

        // Lock exchange record after participant records

        const [requests] = await connection.execute(
            `SELECT *
             FROM exchange_requests
             WHERE id = ?
             AND receiver_id = ?
             FOR UPDATE`,
            [exchangeId, userId]
        );

        if (requests.length === 0) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Exchange request not found"
            });
        }

        const request = requests[0];

        // Verify participant identity again

        if (
            Number(request.sender_id) !==
                Number(preview.sender_id) ||

            Number(request.receiver_id) !==
                Number(preview.receiver_id)
        ) {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "Exchange changed. Please retry."
            });
        }

        if (request.status !== "pending") {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "Request has already been processed"
            });
        }

        const eligible =
            areLockedParticipantsEligible(users);

        if (!eligible) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Exchange unavailable"
            });
        }

        // Check blocking in both directions

        const [blocked] = await connection.execute(
            `SELECT user_id
             FROM blocked_users
             WHERE
                (user_id = ? AND blocked_user_id = ?)
             OR
                (user_id = ? AND blocked_user_id = ?)
             LIMIT 1`,
            [
                request.sender_id,
                request.receiver_id,
                request.receiver_id,
                request.sender_id
            ]
        );

        // Check hidden profiles in both directions

        const [hidden] = await connection.execute(
            `SELECT user_id
             FROM hidden_users
             WHERE
                (user_id = ? AND hidden_user_id = ?)
             OR
                (user_id = ? AND hidden_user_id = ?)
             LIMIT 1`,
            [
                request.sender_id,
                request.receiver_id,
                request.receiver_id,
                request.sender_id
            ]
        );

        // Restrict acceptance, but allow rejection

        if (
            status === "accepted" &&
            (blocked.length || hidden.length)
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Exchange unavailable"
            });
        }

        // Recheck skill compatibility

        if (status === "accepted") {

            const [skills] = await connection.execute(
                `SELECT user_id, skill_id, skill_type
                 FROM user_skills
                 WHERE user_id IN (?, ?)
                 AND skill_id IN (?, ?)`,
                [
                    request.sender_id,
                    request.receiver_id,
                    request.learn_skill_id,
                    request.teach_skill_id
                ]
            );

            function hasSkill(userId, skillId, type) {

                return skills.some(skill =>
                    Number(skill.user_id) === Number(userId) &&
                    Number(skill.skill_id) === Number(skillId) &&
                    skill.skill_type === type
                );
            }

            const compatible =

                hasSkill(
                    request.sender_id,
                    request.learn_skill_id,
                    "learning"
                ) &&

                hasSkill(
                    request.receiver_id,
                    request.learn_skill_id,
                    "teaching"
                ) &&

                hasSkill(
                    request.sender_id,
                    request.teach_skill_id,
                    "teaching"
                ) &&

                hasSkill(
                    request.receiver_id,
                    request.teach_skill_id,
                    "learning"
                );

            if (!compatible) {

                await connection.rollback();

                return res.status(409).json({
                    success: false,
                    message: "Exchange skills are no longer compatible"
                });
            }
        }

        // Update exchange request

        const [result] = await connection.execute(
            `UPDATE exchange_requests
             SET status = ?
             WHERE id = ?
             AND receiver_id = ?
             AND status = 'pending'`,
            [
                status,
                exchangeId,
                userId
            ]
        );

        if (result.affectedRows !== 1) {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "Unable to update request"
            });
        }

        // Notify original sender

        await createNotification(
            {
                userId: Number(request.sender_id),

                actorId: userId,

                category: "exchange",

                title: status === "accepted"
                    ? "Exchange request accepted"
                    : "Exchange request declined",

                message: status === "accepted"
                    ? "Your skill exchange request has been accepted."
                    : "Your skill exchange request has been declined."
            },
            connection
        );

        await connection.commit();

        return res.status(200).json({

            success: true,

            message: status === "accepted"
                ? "Exchange request accepted successfully"
                : "Exchange request rejected successfully",

            data: {
                id: exchangeId,
                status
            }
        });

    } catch (error) {

        if (connection) {

            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {

            return res.status(409).json({
                success: false,
                message: "Exchange conflict. Please retry."
            });
        }

        console.error(
            "Exchange response error:",
            error.code || error.name
        );

        return res.status(500).json({
            success: false,
            message: "Unable to respond to exchange request"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
}

// ========================================
// CANCEL EXCHANGE REQUEST
// ========================================

async function cancelExchangeRequest(req, res) {

    const userId = Number(req.user?.id);
    const exchangeId = Number(req.params.id);

    let connection;

    try {

        if (!hasExchangeAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Demo access only"
            });
        }

        if (!isValidUserId(exchangeId)) {

            return res.status(400).json({
                success: false,
                message: "Invalid exchange ID"
            });
        }

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        // Read participant IDs before locking

        const [previewRows] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?
             AND sender_id = ?
             LIMIT 1`,
            [
                exchangeId,
                userId
            ]
        );

        if (previewRows.length !== 1) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Exchange request not found"
            });
        }

        const preview = previewRows[0];

        // Lock participant accounts first

        await lockParticipants(
            connection,
            Number(preview.sender_id),
            Number(preview.receiver_id)
        );

        // Verify ownership and lock exchange

        const [requests] = await connection.execute(
            `SELECT

                er.id,
                er.sender_id,
                er.receiver_id,
                er.status

             FROM exchange_requests er

             JOIN users sender
                ON sender.id = er.sender_id

             JOIN users receiver
                ON receiver.id = er.receiver_id

             WHERE er.id = ?

             AND er.sender_id = ?

             AND sender.email IN (?, ?, ?, ?, ?)

             AND receiver.email IN (?, ?, ?, ?, ?)

             AND sender.role = 'user'

             AND sender.status = 'active'

             AND receiver.role = 'user'

             FOR UPDATE`,

            [
                exchangeId,
                userId,
                ...DEMO_EMAILS,
                ...DEMO_EMAILS
            ]
        );

        if (requests.length === 0) {

            await connection.rollback();

            return res.status(404).json({
                success: false,
                message: "Exchange request not found"
            });
        }

        const request = requests[0];

        // Recheck participant identity

        if (
            Number(request.sender_id) !==
                Number(preview.sender_id) ||

            Number(request.receiver_id) !==
                Number(preview.receiver_id)
        ) {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "Exchange changed. Please retry."
            });
        }

        // Only pending requests can be cancelled

        if (request.status !== "pending") {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "Only pending requests can be cancelled"
            });
        }

        // Cancellation remains available after block/hide

        const [result] = await connection.execute(
            `UPDATE exchange_requests
             SET status = 'cancelled'
             WHERE id = ?
             AND sender_id = ?
             AND status = 'pending'`,
            [
                exchangeId,
                userId
            ]
        );

        if (result.affectedRows !== 1) {

            await connection.rollback();

            return res.status(409).json({
                success: false,
                message: "Unable to cancel exchange request"
            });
        }

        // Notify receiver only when privacy permits

        await createNotification(
            {
                userId: Number(request.receiver_id),

                actorId: userId,

                category: "exchange",

                title: "Exchange request cancelled",

                message: "A skill exchange request has been cancelled."
            },
            connection
        );

        await connection.commit();

        return res.status(200).json({

            success: true,

            message: "Exchange request cancelled successfully",

            data: {
                id: exchangeId,
                status: "cancelled"
            }
        });

    } catch (error) {

        if (connection) {

            await connection.rollback().catch(() => {});
        }

        if (isRetryableTransactionError(error)) {

            return res.status(409).json({
                success: false,
                message: "Exchange conflict. Please retry."
            });
        }

        console.error(
            "Cancel exchange error:",
            error.code || error.name
        );

        return res.status(500).json({
            success: false,
            message: "Unable to cancel exchange request"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
}

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {

    createExchangeRequest,

    getExchangeRequests,

    respondExchangeRequest,

    cancelExchangeRequest
};