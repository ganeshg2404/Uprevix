
const {
    beginWriteTransaction,
    lockParticipants,
    isRetryableTransactionError
} = require("../utils/transactionHelpers");


const { pool } = require("../config/db");

const {
    createNotification
} = require("../utils/notificationHelpers");

const {
    isLocalSettingsEnvironment
} = require("../utils/settingsHelpers");


const {
    isNotificationDemoAccount,
    isValidUserId
} = require("../utils/notificationHelpers");

const hasSessionAccess = (req) => {
    return (
        isLocalSettingsEnvironment() &&
        ["127.0.0.1", "::1", "::ffff:127.0.0.1"]
            .includes(req.socket?.remoteAddress) &&
        isValidUserId(Number(req.user?.id)) &&
        isNotificationDemoAccount(req.user)
    );
};



const DEMO_ACCOUNTS = new Set([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);

const bookSession = async (req, res) => {

    let connection;

    try {

        // Restrict to local fictional demo
        if (!hasSessionAccess(req)) {
            return res.status(403).json({
                success: false,
                message: "Local demo access only"
            });
        }

        const userId = Number(req.user.id);

        const {
            exchangeId,
            skillId,
            scheduledAt,
            durationMinutes,
            notes = ""
        } = req.body;

        const startDate = new Date(scheduledAt);

        if (
            !Number.isFinite(startDate.getTime()) ||
            startDate.getTime() <= Date.now()
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid session time"
            });
        }

        const startTime = startDate
            .toISOString()
            .slice(0, 19)
            .replace("T", " ");

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const fail = async (status, message) => {
            await connection.rollback();

            return res.status(status).json({
                success: false,
                message
            });
        };

        // Find exchange belonging to current user
        
        const [previewRows] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             LIMIT 1`,
            [exchangeId, userId, userId]
        );

        if (previewRows.length !== 1) {
            return await fail(404, "Exchange not found");
        }

        const preview = previewRows[0];

        const participants = await lockParticipants(
            connection,
            Number(preview.sender_id),
            Number(preview.receiver_id)
        );

        // Lock exchange after participant accounts
        const [exchanges] = await connection.execute(
            `SELECT *
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             FOR UPDATE`,
            [exchangeId, userId, userId]
        );

        if (exchanges.length === 0) {
            return await fail(
                404,
                "Exchange not found"
            );
        }

        const exchange = exchanges[0];

        if (
            Number(exchange.sender_id) !==
                Number(preview.sender_id) ||
            Number(exchange.receiver_id) !==
                Number(preview.receiver_id)
        ) {
            return await fail(
                409,
                "Exchange changed. Please retry."
            );
        }


        if (exchange.status !== "accepted") {
            return await fail(
                409,
                "Only accepted exchanges can book sessions"
            );
        }

        // Identify teacher and learner
        let teacherId;
        let learnerId;

        if (
            Number(skillId) ===
            Number(exchange.learn_skill_id)
        ) {
            teacherId = exchange.receiver_id;
            learnerId = exchange.sender_id;

        } else if (
            Number(skillId) ===
            Number(exchange.teach_skill_id)
        ) {
            teacherId = exchange.sender_id;
            learnerId = exchange.receiver_id;

        } else {
            return await fail(
                400,
                "Skill does not belong to this exchange"
            );
        }

        // Lock participant records in consistent order
        // Participant accounts already locked above.

        if (
            participants.length !== 2 ||
            participants.some(user =>
                user.status !== "active" ||
                user.role !== "user" ||
                !DEMO_ACCOUNTS.has(user.email)
            )
        ) {
            return await fail(
                403,
                "Participants are unavailable"
            );
        }

        // Check blocked users
        const [blocked] = await connection.execute(
            `SELECT user_id
             FROM blocked_users
             WHERE
                (user_id = ? AND blocked_user_id = ?)
             OR
                (user_id = ? AND blocked_user_id = ?)
             LIMIT 1`,
            [
                teacherId,
                learnerId,
                learnerId,
                teacherId
            ]
        );

        if (blocked.length > 0) {
            return await fail(
                403,
                "Session booking is unavailable"
            );
        }

        // Check hidden users
        const [hidden] = await connection.execute(
            `SELECT user_id
             FROM hidden_users
             WHERE
                (user_id = ? AND hidden_user_id = ?)
             OR
                (user_id = ? AND hidden_user_id = ?)
             LIMIT 1`,
            [
                teacherId,
                learnerId,
                learnerId,
                teacherId
            ]
        );

        if (hidden.length > 0) {
            return await fail(
                403,
                "Session booking is unavailable"
            );
        }

        // Verify teaching and learning skills
        const [skills] = await connection.execute(
            `SELECT user_id, skill_type
             FROM user_skills
             WHERE skill_id = ?
             AND (
                (user_id = ? AND skill_type = 'teaching')
                OR
                (user_id = ? AND skill_type = 'learning')
             )`,
            [skillId, teacherId, learnerId]
        );

        if (skills.length !== 2) {
            return await fail(
                409,
                "Required skills are no longer available"
            );
        }

        // Prevent overlapping sessions
        const [conflicts] = await connection.execute(
            `SELECT id
             FROM sessions
             WHERE status = 'upcoming'
             AND (
                teacher_id IN (?, ?)
                OR learner_id IN (?, ?)
             )
             AND scheduled_at <
                DATE_ADD(?, INTERVAL ? MINUTE)
             AND DATE_ADD(
                scheduled_at,
                INTERVAL duration_minutes MINUTE
             ) > ?
             LIMIT 1
             FOR UPDATE`,
            [
                teacherId,
                learnerId,
                teacherId,
                learnerId,
                startTime,
                durationMinutes,
                startTime
            ]
        );

        if (conflicts.length > 0) {
            return await fail(
                409,
                "Session overlaps with an existing session"
            );
        }

        // Recheck time before inserting
        if (startDate.getTime() <= Date.now()) {
            return await fail(
                400,
                "Session time must be in the future"
            );
        }

        // Create session
        const [result] = await connection.execute(
            `INSERT INTO sessions (
                exchange_id,
                teacher_id,
                learner_id,
                skill_id,
                scheduled_at,
                duration_minutes,
                notes,
                status
             )
             VALUES (?, ?, ?, ?, ?, ?, ?, 'upcoming')`,
            [
                exchangeId,
                teacherId,
                learnerId,
                skillId,
                startTime,
                durationMinutes,
                notes
            ]
        );

        // Notify the other session participant

await createNotification(
    {
        userId: userId === Number(teacherId)
            ? Number(learnerId)
            : Number(teacherId),

        actorId: userId,

        category: "session",

        title: "New session scheduled",

        message: "A new skill learning session has been scheduled."
    },
    connection
);

        await connection.commit();

        return res.status(201).json({
            success: true,
            message: "Demo session booked successfully",
            data: {
                id: result.insertId,
                exchangeId,
                teacherId,
                learnerId,
                skillId,
                scheduledAt: startDate.toISOString(),
                durationMinutes,
                notes,
                status: "upcoming"
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        console.error(
            "Session booking error:",
            error.code || error.message
        );

        if (
            isRetryableTransactionError(error)
        ) {
            return res.status(409).json({
                success: false,
                message: "Booking conflict. Please retry."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to book session"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// Get all sessions belonging to current user
const getSessions = async (req, res) => {

    try {

        // Restrict to local fictional demo
        if (!hasSessionAccess(req)) {
            return res.status(403).json({
                success: false,
                message: "Local demo access only"
            });
        }

        const userId = Number(req.user.id);

        const {
            status = "all",
            type = "all",
            search = "",
            sort = "earliest"
        } = req.query;

        const demoEmails = [...DEMO_ACCOUNTS];

        const placeholders = demoEmails
            .map(() => "?")
            .join(", ");

        let sql = `
            SELECT
                s.id,
                s.exchange_id AS exchangeId,
                s.teacher_id AS teacherId,
                s.learner_id AS learnerId,
                s.skill_id AS skillId,
                sk.name AS skillName,
                sk.category AS skillCategory,

                CASE
                    WHEN s.teacher_id = ?
                    THEN learner.id
                    ELSE teacher.id
                END AS partnerId,

                CASE
                    WHEN s.teacher_id = ?
                    THEN learner.name
                    ELSE teacher.name
                END AS partnerName,

                CASE
                    WHEN s.teacher_id = ?
                    THEN 'teaching'
                    ELSE 'learning'
                END AS type,

                s.scheduled_at AS scheduledAt,
                s.duration_minutes AS durationMinutes,
                s.notes,
                s.status,
                s.created_at AS createdAt,
                s.updated_at AS updatedAt

            FROM sessions s

            JOIN users teacher
                ON teacher.id = s.teacher_id

            JOIN users learner
                ON learner.id = s.learner_id

            JOIN skills sk
                ON sk.id = s.skill_id

            JOIN exchange_requests er
                ON er.id = s.exchange_id

            WHERE
                (s.teacher_id = ? OR s.learner_id = ?)

            AND teacher.status = 'active'
            AND learner.status = 'active'

            AND teacher.role = 'user'
            AND learner.role = 'user'

            AND teacher.email IN (${placeholders})
            AND learner.email IN (${placeholders})

            AND (
                (
                    er.sender_id = s.learner_id
                    AND er.receiver_id = s.teacher_id
                    AND er.learn_skill_id = s.skill_id
                )
                OR
                (
                    er.sender_id = s.teacher_id
                    AND er.receiver_id = s.learner_id
                    AND er.teach_skill_id = s.skill_id
                )
            )

            AND NOT EXISTS (
                SELECT 1
                FROM blocked_users b
                WHERE
                    (
                        b.user_id = s.teacher_id
                        AND b.blocked_user_id = s.learner_id
                    )
                    OR
                    (
                        b.user_id = s.learner_id
                        AND b.blocked_user_id = s.teacher_id
                    )
            )

            AND NOT EXISTS (
                SELECT 1
                FROM hidden_users h
                WHERE
                    (
                        h.user_id = s.teacher_id
                        AND h.hidden_user_id = s.learner_id
                    )
                    OR
                    (
                        h.user_id = s.learner_id
                        AND h.hidden_user_id = s.teacher_id
                    )
            )
        `;

        const params = [
            userId,
            userId,
            userId,
            userId,
            userId,
            ...demoEmails,
            ...demoEmails
        ];

        // Filter by session status
        if (status !== "all") {
            sql += " AND s.status = ?";
            params.push(status);
        }

        // Filter by session type
        if (type === "learning") {
            sql += " AND s.learner_id = ?";
            params.push(userId);
        }

        if (type === "teaching") {
            sql += " AND s.teacher_id = ?";
            params.push(userId);
        }

        // Search by skill or partner name
        if (search.trim()) {

            const searchTerm = search.trim();

            sql += `
                AND (
                    LOCATE(?, sk.name) > 0
                    OR LOCATE(?, sk.category) > 0
                    OR LOCATE(
                        ?,
                        CASE
                            WHEN s.teacher_id = ?
                            THEN learner.name
                            ELSE teacher.name
                        END
                    ) > 0
                )
            `;

            params.push(
                searchTerm,
                searchTerm,
                searchTerm,
                userId
            );
        }

        // Sort sessions
        if (sort === "latest") {
            sql += `
                ORDER BY
                    s.scheduled_at DESC,
                    s.id DESC
            `;
        } else {
            sql += `
                ORDER BY
                    s.scheduled_at ASC,
                    s.id ASC
            `;
        }

        // Execute query
        const [sessions] = await pool.execute(
            sql,
            params
        );

        // Prevent caching of private session data
        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message: "Sessions retrieved successfully",
            count: sessions.length,
            data: sessions
        });

    } catch (error) {

        console.error(
            "Get sessions error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve sessions"
        });
    }
};


// Export all session controllers

// Reschedule an existing session
const rescheduleSession = async (req, res) => {

    let connection;

    try {

        // Local fictional demo restriction
        if (!hasSessionAccess(req)) {
            return res.status(403).json({
                success: false,
                message: "Local demo access only"
            });
        }

        const userId = Number(req.user.id);
        const sessionId = Number(req.params.id);

        const { scheduledAt } = req.body;

        const startDate = new Date(scheduledAt);

        if (
            !Number.isFinite(startDate.getTime()) ||
            startDate.getTime() <= Date.now()
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid session time"
            });
        }

        const startTime = startDate
            .toISOString()
            .slice(0, 19)
            .replace("T", " ");

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const fail = async (status, message) => {

            await connection.rollback();

            return res.status(status).json({
                success: false,
                message
            });
        };

        // Identify the session and its exchange
        const [initialRows] = await connection.execute(
            `SELECT exchange_id
             FROM sessions
             WHERE id = ?
             AND (teacher_id = ? OR learner_id = ?)`,
            [sessionId, userId, userId]
        );

        if (initialRows.length === 0) {
            return await fail(404, "Session not found");
        }

        // Read exchange participants before locking
        
        const [previewRows] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             LIMIT 1`,
            [initialRows[0].exchange_id, userId, userId]
        );

        if (previewRows.length !== 1) {
            return await fail(404, "Exchange not found");
        }

        const preview = previewRows[0];

        const participants = await lockParticipants(
            connection,
            Number(preview.sender_id),
            Number(preview.receiver_id)
        );

        // Lock exchange after participant accounts
        const [exchanges] = await connection.execute(
            `SELECT *
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             FOR UPDATE`,
            [
                initialRows[0].exchange_id,
                userId,
                userId
            ]
        );

        if (exchanges.length === 0) {
            return await fail(404, "Exchange not found");
        }

        const exchange = exchanges[0];

        if (
            Number(exchange.sender_id) !==
                Number(preview.sender_id) ||
            Number(exchange.receiver_id) !==
                Number(preview.receiver_id)
        ) {
            return await fail(
                409,
                "Exchange changed. Please retry."
            );
        }


        if (exchange.status !== "accepted") {
            return await fail(
                409,
                "Exchange is no longer accepted"
            );
        }

        // Lock both participants in consistent order
        // Participant accounts already locked above.

        if (
            participants.length !== 2 ||
            participants.some(user =>
                user.status !== "active" ||
                user.role !== "user" ||
                !DEMO_ACCOUNTS.has(user.email)
            )
        ) {
            return await fail(
                403,
                "Participants are unavailable"
            );
        }

        // Lock and recheck the session
        const [sessions] = await connection.execute(
            `SELECT *
             FROM sessions
             WHERE id = ?
             AND exchange_id = ?
             AND (teacher_id = ? OR learner_id = ?)
             FOR UPDATE`,
            [
                sessionId,
                exchange.id,
                userId,
                userId
            ]
        );

        if (sessions.length === 0) {
            return await fail(404, "Session not found");
        }

        const session = sessions[0];

        if (session.status !== "upcoming") {
            return await fail(
                409,
                "Only upcoming sessions can be rescheduled"
            );
        }

        if (
            new Date(session.scheduled_at).getTime()
            <= Date.now()
        ) {
            return await fail(
                409,
                "Past sessions cannot be rescheduled"
            );
        }

        const teacherId = Number(session.teacher_id);
        const learnerId = Number(session.learner_id);
        const skillId = Number(session.skill_id);

        // Verify session matches the accepted exchange
        const validLearningSession =
            learnerId === Number(exchange.sender_id) &&
            teacherId === Number(exchange.receiver_id) &&
            skillId === Number(exchange.learn_skill_id);

        const validTeachingSession =
            teacherId === Number(exchange.sender_id) &&
            learnerId === Number(exchange.receiver_id) &&
            skillId === Number(exchange.teach_skill_id);

        if (!validLearningSession && !validTeachingSession) {
            return await fail(
                409,
                "Session does not match the exchange"
            );
        }

        const durationMinutes = Number(
            req.body.durationMinutes ??
            session.duration_minutes
        );

        if (
            !Number.isInteger(durationMinutes) ||
            durationMinutes < 15 ||
            durationMinutes > 120
        ) {
            return await fail(
                400,
                "Duration must be between 15 and 120 minutes"
            );
        }

        // Blocked partner protection
        const [blocked] = await connection.execute(
            `SELECT user_id
             FROM blocked_users
             WHERE
                (user_id = ? AND blocked_user_id = ?)
             OR
                (user_id = ? AND blocked_user_id = ?)
             LIMIT 1`,
            [
                teacherId,
                learnerId,
                learnerId,
                teacherId
            ]
        );

        if (blocked.length > 0) {
            return await fail(
                403,
                "Session rescheduling is unavailable"
            );
        }

        // Hidden partner protection
        const [hidden] = await connection.execute(
            `SELECT user_id
             FROM hidden_users
             WHERE
                (user_id = ? AND hidden_user_id = ?)
             OR
                (user_id = ? AND hidden_user_id = ?)
             LIMIT 1`,
            [
                teacherId,
                learnerId,
                learnerId,
                teacherId
            ]
        );

        if (hidden.length > 0) {
            return await fail(
                403,
                "Session rescheduling is unavailable"
            );
        }

        // Verify required skills still exist
        const [skills] = await connection.execute(
            `SELECT user_id, skill_type
             FROM user_skills
             WHERE skill_id = ?
             AND (
                (user_id = ? AND skill_type = 'teaching')
                OR
                (user_id = ? AND skill_type = 'learning')
             )`,
            [skillId, teacherId, learnerId]
        );

        if (skills.length !== 2) {
            return await fail(
                409,
                "Required skills are no longer available"
            );
        }

        // Check overlapping sessions
        // Exclude the session being rescheduled
        const [conflicts] = await connection.execute(
            `SELECT id
             FROM sessions
             WHERE id != ?
             AND status = 'upcoming'
             AND (
                teacher_id IN (?, ?)
                OR learner_id IN (?, ?)
             )
             AND scheduled_at <
                DATE_ADD(?, INTERVAL ? MINUTE)
             AND DATE_ADD(
                scheduled_at,
                INTERVAL duration_minutes MINUTE
             ) > ?
             LIMIT 1
             FOR UPDATE`,
            [
                sessionId,
                teacherId,
                learnerId,
                teacherId,
                learnerId,
                startTime,
                durationMinutes,
                startTime
            ]
        );

        if (conflicts.length > 0) {
            return await fail(
                409,
                "New schedule overlaps with another session"
            );
        }

        // Recheck time before updating
        if (
            new Date(startTime.replace(" ", "T") + "Z")
                .getTime() <= Date.now()
        ) {
            return await fail(
                400,
                "New session time must be in the future"
            );
        }

        // Update session
        await connection.execute(
            `UPDATE sessions
             SET scheduled_at = ?,
                 duration_minutes = ?
             WHERE id = ?
             AND status = 'upcoming'
             AND (teacher_id = ? OR learner_id = ?)`,
            [
                startTime,
                durationMinutes,
                sessionId,
                userId,
                userId
            ]
        );

        // Notify partner about the updated schedule

await createNotification(
    {
        userId: userId === Number(teacherId)
            ? Number(learnerId)
            : Number(teacherId),

        actorId: userId,

        category: "session",

        title: "Session rescheduled",

        message: "Your upcoming session schedule has been updated."
    },
    connection
);

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Session rescheduled successfully",
            data: {
                id: sessionId,
                scheduledAt:
                    startTime.replace(" ", "T") + "Z",
                durationMinutes,
                status: "upcoming"
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        console.error(
            "Reschedule session error:",
            error.code || error.message
        );

        if (
            isRetryableTransactionError(error)
        ) {
            return res.status(409).json({
                success: false,
                message: "Scheduling conflict. Please retry."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to reschedule session"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// Export all session controllers

// Cancel an existing session
const cancelSession = async (req, res) => {

    let connection;

    try {

        // Restrict to local fictional demo
        if (!hasSessionAccess(req)) {
            return res.status(403).json({
                success: false,
                message: "Local demo access only"
            });
        }

        const userId = Number(req.user.id);
        const sessionId = Number(req.params.id);

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const fail = async (status, message) => {

            await connection.rollback();

            return res.status(status).json({
                success: false,
                message
            });
        };

        // Identify session and verify ownership
        const [initialRows] = await connection.execute(
            `SELECT exchange_id
             FROM sessions
             WHERE id = ?
             AND (teacher_id = ? OR learner_id = ?)`,
            [sessionId, userId, userId]
        );

        if (initialRows.length === 0) {
            return await fail(
                404,
                "Session not found"
            );
        }

        // Read exchange participants before locking
        
        const [previewRows] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             LIMIT 1`,
            [initialRows[0].exchange_id, userId, userId]
        );

        if (previewRows.length !== 1) {
            return await fail(404, "Exchange not found");
        }

        const preview = previewRows[0];

        const participants = await lockParticipants(
            connection,
            Number(preview.sender_id),
            Number(preview.receiver_id)
        );

        // Lock exchange after participant accounts
        const [exchanges] = await connection.execute(
            `SELECT *
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             FOR UPDATE`,
            [
                initialRows[0].exchange_id,
                userId,
                userId
            ]
        );

        if (exchanges.length === 0) {
            return await fail(
                404,
                "Exchange not found"
            );
        }

        const exchange = exchanges[0];

        if (
            Number(exchange.sender_id) !==
                Number(preview.sender_id) ||
            Number(exchange.receiver_id) !==
                Number(preview.receiver_id)
        ) {
            return await fail(
                409,
                "Exchange changed. Please retry."
            );
        }


        // Lock participants in consistent order
        // Participant accounts already locked above.

        if (
            participants.length !== 2 ||
            participants.some(user =>
                user.role !== "user" ||
                !DEMO_ACCOUNTS.has(user.email)
            )
        ) {
            return await fail(
                403,
                "Session cancellation is unavailable"
            );
        }

        const currentUser = participants.find(
            user => Number(user.id) === userId
        );

        if (
            !currentUser ||
            currentUser.status !== "active"
        ) {
            return await fail(
                403,
                "Account is unavailable"
            );
        }

        // Lock the session
        const [sessions] = await connection.execute(
            `SELECT *
             FROM sessions
             WHERE id = ?
             AND exchange_id = ?
             AND (teacher_id = ? OR learner_id = ?)
             FOR UPDATE`,
            [
                sessionId,
                exchange.id,
                userId,
                userId
            ]
        );

        if (sessions.length === 0) {
            return await fail(
                404,
                "Session not found"
            );
        }

        const session = sessions[0];

        // Verify session belongs to the exchange
        const validLearningSession =
            Number(session.learner_id) ===
                Number(exchange.sender_id) &&
            Number(session.teacher_id) ===
                Number(exchange.receiver_id) &&
            Number(session.skill_id) ===
                Number(exchange.learn_skill_id);

        const validTeachingSession =
            Number(session.teacher_id) ===
                Number(exchange.sender_id) &&
            Number(session.learner_id) ===
                Number(exchange.receiver_id) &&
            Number(session.skill_id) ===
                Number(exchange.teach_skill_id);

        if (
            !validLearningSession &&
            !validTeachingSession
        ) {
            return await fail(
                409,
                "Session does not match the exchange"
            );
        }

        // Prevent repeated cancellation
        if (session.status === "cancelled") {
            return await fail(
                409,
                "Session is already cancelled"
            );
        }

        // Prevent cancellation of completed sessions
        if (session.status === "completed") {
            return await fail(
                409,
                "Completed sessions cannot be cancelled"
            );
        }

        if (session.status !== "upcoming") {
            return await fail(
                409,
                "Only upcoming sessions can be cancelled"
            );
        }

        // Cancel without deleting session history
        const [result] = await connection.execute(
            `UPDATE sessions
             SET status = 'cancelled'
             WHERE id = ?
             AND status = 'upcoming'
             AND (teacher_id = ? OR learner_id = ?)`,
            [
                sessionId,
                userId,
                userId
            ]
        );

        if (result.affectedRows !== 1) {
            return await fail(
                409,
                "Session could not be cancelled"
            );
        }

        // Notify partner about session cancellation

await createNotification(
    {
        userId: userId === Number(session.teacher_id)
            ? Number(session.learner_id)
            : Number(session.teacher_id),

        actorId: userId,

        category: "session",

        title: "Session cancelled",

        message: "An upcoming skill exchange session has been cancelled."
    },
    connection
);
        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Session cancelled successfully",
            data: {
                id: sessionId,
                status: "cancelled"
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        console.error(
            "Cancel session error:",
            error.code || error.message
        );

        if (
            isRetryableTransactionError(error)
        ) {
            return res.status(409).json({
                success: false,
                message: "Session conflict. Please retry."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to cancel session"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// Export all session controllers

// Mark a session as completed
const completeSession = async (req, res) => {

    let connection;

    try {

        // Restrict to local fictional demo
        if (!hasSessionAccess(req)) {
            return res.status(403).json({
                success: false,
                message: "Local demo access only"
            });
        }

        const userId = Number(req.user.id);
        const sessionId = Number(req.params.id);

        connection = await pool.getConnection();

        await beginWriteTransaction(connection);

        const fail = async (status, message) => {

            await connection.rollback();

            return res.status(status).json({
                success: false,
                message
            });
        };

        // Verify session ownership
        const [initialRows] = await connection.execute(
            `SELECT exchange_id
             FROM sessions
             WHERE id = ?
             AND (teacher_id = ? OR learner_id = ?)`,
            [sessionId, userId, userId]
        );

        if (initialRows.length === 0) {
            return await fail(
                404,
                "Session not found"
            );
        }

        // Read exchange participants before locking
        
        const [previewRows] = await connection.execute(
            `SELECT sender_id, receiver_id
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             LIMIT 1`,
            [initialRows[0].exchange_id, userId, userId]
        );

        if (previewRows.length !== 1) {
            return await fail(404, "Exchange not found");
        }

        const preview = previewRows[0];

        const participants = await lockParticipants(
            connection,
            Number(preview.sender_id),
            Number(preview.receiver_id)
        );

        // Lock exchange after participant accounts
        const [exchanges] = await connection.execute(
            `SELECT *
             FROM exchange_requests
             WHERE id = ?
             AND (sender_id = ? OR receiver_id = ?)
             FOR UPDATE`,
            [
                initialRows[0].exchange_id,
                userId,
                userId
            ]
        );

        if (exchanges.length === 0) {
            return await fail(
                404,
                "Exchange not found"
            );
        }

        const exchange = exchanges[0];

        if (
            Number(exchange.sender_id) !==
                Number(preview.sender_id) ||
            Number(exchange.receiver_id) !==
                Number(preview.receiver_id)
        ) {
            return await fail(
                409,
                "Exchange changed. Please retry."
            );
        }


        if (exchange.status !== "accepted") {
            return await fail(
                409,
                "Exchange is no longer accepted"
            );
        }

        // Lock participant records
        // Participant accounts already locked above.

        if (
            participants.length !== 2 ||
            participants.some(user =>
                user.status !== "active" ||
                user.role !== "user" ||
                !DEMO_ACCOUNTS.has(user.email)
            )
        ) {
            return await fail(
                403,
                "Participants are unavailable"
            );
        }

        // Lock and verify session
        const [sessions] = await connection.execute(
            `SELECT *,
                DATE_ADD(
                    scheduled_at,
                    INTERVAL duration_minutes MINUTE
                ) <= UTC_TIMESTAMP() AS hasEnded
             FROM sessions
             WHERE id = ?
             AND exchange_id = ?
             AND (teacher_id = ? OR learner_id = ?)
             FOR UPDATE`,
            [
                sessionId,
                exchange.id,
                userId,
                userId
            ]
        );

        if (sessions.length === 0) {
            return await fail(
                404,
                "Session not found"
            );
        }

        const session = sessions[0];

        const teacherId = Number(session.teacher_id);
        const learnerId = Number(session.learner_id);
        const skillId = Number(session.skill_id);

        // Verify session matches the exchange
        const validLearningSession =
            learnerId === Number(exchange.sender_id) &&
            teacherId === Number(exchange.receiver_id) &&
            skillId === Number(exchange.learn_skill_id);

        const validTeachingSession =
            teacherId === Number(exchange.sender_id) &&
            learnerId === Number(exchange.receiver_id) &&
            skillId === Number(exchange.teach_skill_id);

        if (
            !validLearningSession &&
            !validTeachingSession
        ) {
            return await fail(
                409,
                "Session does not match the exchange"
            );
        }

        // Prevent repeated completion
        if (session.status === "completed") {
            return await fail(
                409,
                "Session is already completed"
            );
        }

        // Prevent completion of cancelled sessions
        if (session.status === "cancelled") {
            return await fail(
                409,
                "Cancelled sessions cannot be completed"
            );
        }

        if (session.status !== "upcoming") {
            return await fail(
                409,
                "Only upcoming sessions can be completed"
            );
        }

        // Check blocked users
        const [blocked] = await connection.execute(
            `SELECT user_id
             FROM blocked_users
             WHERE
                (user_id = ? AND blocked_user_id = ?)
             OR
                (user_id = ? AND blocked_user_id = ?)
             LIMIT 1`,
            [
                teacherId,
                learnerId,
                learnerId,
                teacherId
            ]
        );

        if (blocked.length > 0) {
            return await fail(
                403,
                "Session completion is unavailable"
            );
        }

        // Check hidden users
        const [hidden] = await connection.execute(
            `SELECT user_id
             FROM hidden_users
             WHERE
                (user_id = ? AND hidden_user_id = ?)
             OR
                (user_id = ? AND hidden_user_id = ?)
             LIMIT 1`,
            [
                teacherId,
                learnerId,
                learnerId,
                teacherId
            ]
        );

        if (hidden.length > 0) {
            return await fail(
                403,
                "Session completion is unavailable"
            );
        }

        // Verify scheduled end time
        if (Number(session.hasEnded) !== 1) {
            return await fail(
                409,
                "Session has not ended yet"
            );
        }

        // Mark session as completed
        const [result] = await connection.execute(
            `UPDATE sessions
             SET status = 'completed'
             WHERE id = ?
             AND status = 'upcoming'
             AND (teacher_id = ? OR learner_id = ?)
             AND DATE_ADD(
                scheduled_at,
                INTERVAL duration_minutes MINUTE
             ) <= UTC_TIMESTAMP()`,
            [
                sessionId,
                userId,
                userId
            ]
        );

        if (result.affectedRows !== 1) {
            return await fail(
                409,
                "Session could not be completed"
            );
        }
        // Notify partner about session completion

await createNotification(
    {
        userId: userId === Number(teacherId)
            ? Number(learnerId)
            : Number(teacherId),

        actorId: userId,

        category: "session",

        title: "Session completed",

        message: "Your skill exchange session has been marked as completed."
    },
    connection
);

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Demo session completed successfully",
            data: {
                id: sessionId,
                skillId,
                teacherId,
                learnerId,
                durationMinutes:
                    Number(session.duration_minutes),
                status: "completed"
            }
        });

    } catch (error) {

        if (connection) {
            await connection.rollback().catch(() => {});
        }

        console.error(
            "Complete session error:",
            error.code || error.message
        );

        if (
            isRetryableTransactionError(error)
        ) {
            return res.status(409).json({
                success: false,
                message: "Session conflict. Please retry."
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to complete session"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};


// Export all session controllers

// Get session statistics for current user
const getSessionStats = async (req, res) => {

    try {

        // Restrict to local fictional demo
        if (!hasSessionAccess(req)) {
            return res.status(403).json({
                success: false,
                message: "Local demo access only"
            });
        }

        const userId = Number(req.user.id);

        const demoEmails = [...DEMO_ACCOUNTS];

        const placeholders = demoEmails
            .map(() => "?")
            .join(", ");

        // Calculate session statistics
        const [rows] = await pool.execute(
            `
            SELECT

                COUNT(*) AS totalSessions,

                COALESCE(SUM(
                    CASE
                        WHEN s.status = 'upcoming'
                        THEN 1 ELSE 0
                    END
                ), 0) AS upcomingSessions,

                COALESCE(SUM(
                    CASE
                        WHEN s.status = 'completed'
                        THEN 1 ELSE 0
                    END
                ), 0) AS completedSessions,

                COALESCE(SUM(
                    CASE
                        WHEN s.status = 'cancelled'
                        THEN 1 ELSE 0
                    END
                ), 0) AS cancelledSessions,

                COALESCE(SUM(
                    CASE
                        WHEN s.learner_id = ?
                        THEN 1 ELSE 0
                    END
                ), 0) AS learningSessions,

                COALESCE(SUM(
                    CASE
                        WHEN s.teacher_id = ?
                        THEN 1 ELSE 0
                    END
                ), 0) AS teachingSessions,

                COALESCE(SUM(
                    CASE
                        WHEN s.status = 'completed'
                        AND s.learner_id = ?
                        THEN s.duration_minutes
                        ELSE 0
                    END
                ), 0) AS totalLearningMinutes,

                COALESCE(SUM(
                    CASE
                        WHEN s.status = 'completed'
                        AND s.teacher_id = ?
                        THEN s.duration_minutes
                        ELSE 0
                    END
                ), 0) AS totalTeachingMinutes

            FROM sessions s

            JOIN users teacher
                ON teacher.id = s.teacher_id

            JOIN users learner
                ON learner.id = s.learner_id

            JOIN exchange_requests er
                ON er.id = s.exchange_id

            WHERE
                (s.teacher_id = ? OR s.learner_id = ?)

            AND teacher.status = 'active'
            AND learner.status = 'active'

            AND teacher.role = 'user'
            AND learner.role = 'user'

            AND teacher.email IN (${placeholders})
            AND learner.email IN (${placeholders})

            AND (
                (
                    er.sender_id = s.learner_id
                    AND er.receiver_id = s.teacher_id
                    AND er.learn_skill_id = s.skill_id
                )
                OR
                (
                    er.sender_id = s.teacher_id
                    AND er.receiver_id = s.learner_id
                    AND er.teach_skill_id = s.skill_id
                )
            )

            AND NOT EXISTS (
                SELECT 1
                FROM blocked_users b
                WHERE
                    (
                        b.user_id = s.teacher_id
                        AND b.blocked_user_id = s.learner_id
                    )
                    OR
                    (
                        b.user_id = s.learner_id
                        AND b.blocked_user_id = s.teacher_id
                    )
            )

            AND NOT EXISTS (
                SELECT 1
                FROM hidden_users h
                WHERE
                    (
                        h.user_id = s.teacher_id
                        AND h.hidden_user_id = s.learner_id
                    )
                    OR
                    (
                        h.user_id = s.learner_id
                        AND h.hidden_user_id = s.teacher_id
                    )
            )
            `,
            [
                userId,
                userId,
                userId,
                userId,
                userId,
                userId,
                ...demoEmails,
                ...demoEmails
            ]
        );

        const stats = rows[0];

        const totalSessions =
            Number(stats.totalSessions);

        const upcomingSessions =
            Number(stats.upcomingSessions);

        const completedSessions =
            Number(stats.completedSessions);

        const cancelledSessions =
            Number(stats.cancelledSessions);

        const learningSessions =
            Number(stats.learningSessions);

        const teachingSessions =
            Number(stats.teachingSessions);

        const totalLearningMinutes =
            Number(stats.totalLearningMinutes);

        const totalTeachingMinutes =
            Number(stats.totalTeachingMinutes);

        // Convert minutes into hours
        const totalLearningHours = Number(
            (totalLearningMinutes / 60).toFixed(2)
        );

        const totalTeachingHours = Number(
            (totalTeachingMinutes / 60).toFixed(2)
        );

        // Calculate completion percentage
        const completionRate = totalSessions > 0
            ? Number(
                (
                    completedSessions /
                    totalSessions * 100
                ).toFixed(2)
            )
            : 0;

        // Prevent caching of private statistics
        res.set("Cache-Control", "no-store");

        return res.status(200).json({
            success: true,
            message: "Session statistics retrieved successfully",
            data: {
                totalSessions,
                upcomingSessions,
                completedSessions,
                cancelledSessions,
                learningSessions,
                teachingSessions,
                totalLearningMinutes,
                totalTeachingMinutes,
                totalLearningHours,
                totalTeachingHours,
                completionRate
            }
        });

    } catch (error) {

        console.error(
            "Session statistics error:",
            error.code || error.message
        );

        return res.status(500).json({
            success: false,
            message: "Unable to retrieve session statistics"
        });
    }
};


// Export all session controllers
module.exports = {
    bookSession,
    getSessions,
    rescheduleSession,
    cancelSession,
    completeSession,
    getSessionStats
};




