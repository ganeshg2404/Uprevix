const { pool } = require("../config/db");

const {
    hasDashboardAccess,
    normalizeCount
} = require("../utils/dashboardHelpers");

const {
    fetchSkillMatches,
    sortMatches
} = require("../services/matchingService");

const {
    fetchProfile
} = require("./profileController");

const getDashboardStats = async (req, res) => {

    let connection;

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        if (!hasDashboardAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        const userId = Number(req.user.id);

        connection = await pool.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // 1. User skills

        const [skills] = await connection.execute(
            `SELECT
                COALESCE(SUM(
                    skill_type = 'learning'
                ), 0) AS learningSkills,

                COALESCE(SUM(
                    skill_type = 'teaching'
                ), 0) AS teachingSkills

             FROM user_skills
             WHERE user_id = ?`,
            [userId]
        );

        // 2. Saved skills

        const [saved] = await connection.execute(
            `SELECT COUNT(*) AS savedSkills
             FROM saved_skills
             WHERE user_id = ?`,
            [userId]
        );

        // 3. Eligible exchanges

        const [exchanges] = await connection.execute(
            `SELECT

                COALESCE(SUM(
                    e.status = 'accepted'
                ), 0) AS activeExchanges,

                COALESCE(SUM(
                    e.status = 'pending'
                ), 0) AS pendingExchanges

             FROM exchange_requests e

             JOIN users u
                ON u.id = CASE
                    WHEN e.sender_id = ?
                    THEN e.receiver_id
                    ELSE e.sender_id
                END

             WHERE
                (e.sender_id = ? OR e.receiver_id = ?)

             AND u.status = 'active'
             AND u.role = 'user'

             AND u.email IN (
                'test@example.com',
                'partner-a@example.com',
                'partner-b@example.com',
                'partner-c@example.com',
                'partner-d@example.com'
             )

             AND NOT EXISTS (
                SELECT 1 FROM blocked_users b
                WHERE
                    (b.user_id = ?
                     AND b.blocked_user_id = u.id)
                OR
                    (b.user_id = u.id
                     AND b.blocked_user_id = ?)
             )

             AND NOT EXISTS (
                SELECT 1 FROM hidden_users h
                WHERE
                    (h.user_id = ?
                     AND h.hidden_user_id = u.id)
                OR
                    (h.user_id = u.id
                     AND h.hidden_user_id = ?)
             )`,

            [
                userId,
                userId, userId,
                userId, userId,
                userId, userId
            ]
        );

        // 4. Upcoming eligible sessions

        const [upcoming] = await connection.execute(
            `SELECT COUNT(*) AS upcomingSessions

             FROM sessions s

             JOIN exchange_requests e
                ON e.id = s.exchange_id

             JOIN users u
                ON u.id = CASE
                    WHEN s.teacher_id = ?
                    THEN s.learner_id
                    ELSE s.teacher_id
                END

             WHERE
                (s.teacher_id = ? OR s.learner_id = ?)

             AND s.status = 'upcoming'
             AND s.scheduled_at > UTC_TIMESTAMP()
             AND e.status = 'accepted'

             AND (
                (e.sender_id = s.teacher_id
                 AND e.receiver_id = s.learner_id
                 AND e.teach_skill_id = s.skill_id)
                OR
                (e.receiver_id = s.teacher_id
                 AND e.sender_id = s.learner_id
                 AND e.learn_skill_id = s.skill_id)
             )

             AND u.status = 'active'
             AND u.role = 'user'

             AND u.email IN (
                'test@example.com',
                'partner-a@example.com',
                'partner-b@example.com',
                'partner-c@example.com',
                'partner-d@example.com'
             )

             AND NOT EXISTS (
                SELECT 1 FROM blocked_users b
                WHERE
                    (b.user_id = ?
                     AND b.blocked_user_id = u.id)
                OR
                    (b.user_id = u.id
                     AND b.blocked_user_id = ?)
             )

             AND NOT EXISTS (
                SELECT 1 FROM hidden_users h
                WHERE
                    (h.user_id = ?
                     AND h.hidden_user_id = u.id)
                OR
                    (h.user_id = u.id
                     AND h.hidden_user_id = ?)
             )`,

            [
                userId,
                userId, userId,
                userId, userId,
                userId, userId
            ]
        );

        // 5. Historical completed sessions

        const [completed] = await connection.execute(
            `SELECT COUNT(*) AS completedSessions
             FROM sessions
             WHERE
                (teacher_id = ? OR learner_id = ?)
             AND status = 'completed'`,
            [userId, userId]
        );

        // 6. Eligible unread messages

        const [messages] = await connection.execute(
            `SELECT COUNT(*) AS unreadMessages

             FROM messages m

             JOIN conversations c
                ON c.id = m.conversation_id

             JOIN exchange_requests e
                ON e.id = c.exchange_id

             JOIN users u
                ON u.id = m.sender_id

             WHERE
                (e.sender_id = ? OR e.receiver_id = ?)

             AND m.sender_id <> ?

             AND m.sender_id IN (
                e.sender_id,
                e.receiver_id
             )

             AND m.is_read = 0
             AND e.status = 'accepted'

             AND u.status = 'active'
             AND u.role = 'user'

             AND u.email IN (
                'test@example.com',
                'partner-a@example.com',
                'partner-b@example.com',
                'partner-c@example.com',
                'partner-d@example.com'
             )

             AND NOT EXISTS (
                SELECT 1 FROM blocked_users b
                WHERE
                    (b.user_id = ?
                     AND b.blocked_user_id = u.id)
                OR
                    (b.user_id = u.id
                     AND b.blocked_user_id = ?)
             )

             AND NOT EXISTS (
                SELECT 1 FROM hidden_users h
                WHERE
                    (h.user_id = ?
                     AND h.hidden_user_id = u.id)
                OR
                    (h.user_id = u.id
                     AND h.hidden_user_id = ?)
             )`,

            [
                userId, userId, userId,
                userId, userId,
                userId, userId
            ]
        );

        // 7. Unread notifications

        const [notifications] = await connection.execute(
            `SELECT COUNT(*) AS unreadNotifications
             FROM notifications
             WHERE user_id = ?
             AND is_read = 0`,
            [userId]
        );

        // 8. Build dashboard response

        const data = {

            learningSkills: normalizeCount(
                skills[0].learningSkills
            ),

            teachingSkills: normalizeCount(
                skills[0].teachingSkills
            ),

            savedSkills: normalizeCount(
                saved[0].savedSkills
            ),

            activeExchanges: normalizeCount(
                exchanges[0].activeExchanges
            ),

            pendingExchanges: normalizeCount(
                exchanges[0].pendingExchanges
            ),

            upcomingSessions: normalizeCount(
                upcoming[0].upcomingSessions
            ),

            completedSessions: normalizeCount(
                completed[0].completedSessions
            ),

            unreadMessages: normalizeCount(
                messages[0].unreadMessages
            ),

            unreadNotifications: normalizeCount(
                notifications[0].unreadNotifications
            )
        };

        await connection.commit();

        return res.status(200).json({
            success: true,
            message: "Dashboard statistics fetched successfully",
            data
        });

    } catch (error) {

        if (connection) {

            try {
                await connection.rollback();
            } catch {
                console.error(
                    "Dashboard rollback failed"
                );
            }
        }

        console.error(
            "Dashboard statistics error:",
            error.code || "UNKNOWN_ERROR"
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch dashboard statistics"
        });

    } finally {

        if (connection) {
            connection.release();
        }
    }
};

const getDashboardMatches = async (req, res) => {

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        if (!hasDashboardAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        const userId = Number(req.user.id);

        const matches =
            await fetchSkillMatches(userId);

        const sorted =
            sortMatches(matches, "highest");

        const recommendations =
            sorted.slice(0, 3);

        return res.status(200).json({

            success: true,

            message:
                "Recommended matches fetched successfully",

            total: sorted.length,

            count: recommendations.length,

            data: recommendations
        });

    } catch (error) {

        console.error(
            "Dashboard matching error:",
            error.code || error.name
        );

        return res.status(500).json({
            success: false,
            message: "Unable to fetch recommended matches"
        });
    }
};

const getDashboardSessions = async (req, res) => {

    let connection;

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        if (!hasDashboardAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        const userId = Number(req.user.id);

        connection = await pool.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Verify current account

        const [accounts] = await connection.execute(
            `SELECT id, name, email, role, status
             FROM users
             WHERE id = ?`,
            [userId]
        );

        if (
            accounts.length !== 1 ||
            !hasDashboardAccess({
                user: accounts[0],
                socket: req.socket
            })
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        // Shared session eligibility conditions

        const conditions = `

            FROM sessions s

            JOIN exchange_requests e
                ON e.id = s.exchange_id

            JOIN skills sk
                ON sk.id = s.skill_id

            JOIN users u
                ON u.id = CASE
                    WHEN s.teacher_id = ?
                    THEN s.learner_id
                    ELSE s.teacher_id
                END

            WHERE
                (s.teacher_id = ?
                 OR s.learner_id = ?)

            AND s.teacher_id <> s.learner_id

            AND s.status = 'upcoming'

            AND s.scheduled_at > ?

            AND e.status = 'accepted'

            AND (
                (
                    e.sender_id = s.teacher_id
                    AND e.receiver_id = s.learner_id
                    AND e.teach_skill_id = s.skill_id
                )
                OR
                (
                    e.receiver_id = s.teacher_id
                    AND e.sender_id = s.learner_id
                    AND e.learn_skill_id = s.skill_id
                )
            )

            AND u.status = 'active'

            AND u.role = 'user'

            AND u.email IN (
                'test@example.com',
                'partner-a@example.com',
                'partner-b@example.com',
                'partner-c@example.com',
                'partner-d@example.com'
            )

            AND NOT EXISTS (

                SELECT 1
                FROM blocked_users b

                WHERE
                    (
                        b.user_id = ?
                        AND b.blocked_user_id = u.id
                    )
                    OR
                    (
                        b.user_id = u.id
                        AND b.blocked_user_id = ?
                    )
            )

            AND NOT EXISTS (

                SELECT 1
                FROM hidden_users h

                WHERE
                    (
                        h.user_id = ?
                        AND h.hidden_user_id = u.id
                    )
                    OR
                    (
                        h.user_id = u.id
                        AND h.hidden_user_id = ?
                    )
            )
        `;

        // Use the same timestamp for both queries

        const [clock] = await connection.query(
            "SELECT UTC_TIMESTAMP() AS currentTime"
        );

        const values = [

            userId,

            userId,
            userId,

            clock[0].currentTime,

            userId,
            userId,

            userId,
            userId
        ];

        // Total eligible upcoming sessions

        const [counts] = await connection.execute(

            "SELECT COUNT(*) AS total " +
                conditions,

            values
        );

        // Fetch nearest five sessions

        const [sessions] = await connection.execute(

            `SELECT

                s.id,

                s.exchange_id AS exchangeId,

                s.skill_id AS skillId,

                sk.name AS skillName,

                s.teacher_id AS teacherId,

                s.learner_id AS learnerId,

                u.id AS partnerId,

                u.name AS partnerName,

                s.scheduled_at AS scheduledAt,

                s.duration_minutes AS durationMinutes,

                s.status

            ` + conditions +

            ` ORDER BY
                s.scheduled_at ASC,
                s.id ASC

              LIMIT 5`,

            values
        );

        // Format dashboard response

        const data = sessions.map(session => ({

            id: Number(session.id),

            exchangeId: Number(
                session.exchangeId
            ),

            skillId: Number(
                session.skillId
            ),

            skillName: session.skillName,

            partnerId: Number(
                session.partnerId
            ),

            partnerName: session.partnerName,

            type:
                Number(session.teacherId) === userId
                    ? "teaching"
                    : "learning",

            scheduledAt: new Date(
                session.scheduledAt
            ).toISOString(),

            durationMinutes: normalizeCount(
                session.durationMinutes
            ),

            status: session.status
        }));

        const total = normalizeCount(
            counts[0].total
        );

        await connection.commit();

        return res.status(200).json({

            success: true,

            message:
                "Upcoming sessions fetched successfully",

            total,

            count: data.length,

            data
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch {

                console.error(
                    "Dashboard sessions rollback failed"
                );
            }
        }

        console.error(

            "Dashboard sessions error:",

            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to fetch upcoming sessions"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
};

const getDashboardExchanges = async (req, res) => {

    let connection;

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        if (!hasDashboardAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        const userId = Number(req.user.id);

        connection = await pool.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Verify current account

        const [accounts] = await connection.execute(

            `SELECT id, name, email, role, status
             FROM users
             WHERE id = ?`,

            [userId]
        );

        if (
            accounts.length !== 1 ||
            !hasDashboardAccess({
                user: accounts[0],
                socket: req.socket
            })
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        // Exchange eligibility and privacy

        const conditions = `

            FROM exchange_requests e

            JOIN users u
                ON u.id = CASE
                    WHEN e.sender_id = ?
                    THEN e.receiver_id
                    ELSE e.sender_id
                END

            JOIN skills learnSkill
                ON learnSkill.id = e.learn_skill_id

            JOIN skills teachSkill
                ON teachSkill.id = e.teach_skill_id

            WHERE
                (e.sender_id = ?
                 OR e.receiver_id = ?)

            AND e.sender_id <> e.receiver_id

            AND u.status = 'active'

            AND u.role = 'user'

            AND u.email IN (
                'test@example.com',
                'partner-a@example.com',
                'partner-b@example.com',
                'partner-c@example.com',
                'partner-d@example.com'
            )

            AND NOT EXISTS (

                SELECT 1
                FROM blocked_users b

                WHERE
                    (
                        b.user_id = ?
                        AND b.blocked_user_id = u.id
                    )
                    OR
                    (
                        b.user_id = u.id
                        AND b.blocked_user_id = ?
                    )
            )

            AND NOT EXISTS (

                SELECT 1
                FROM hidden_users h

                WHERE
                    (
                        h.user_id = ?
                        AND h.hidden_user_id = u.id
                    )
                    OR
                    (
                        h.user_id = u.id
                        AND h.hidden_user_id = ?
                    )
            )
        `;

        const values = [

            userId,

            userId,
            userId,

            userId,
            userId,

            userId,
            userId
        ];

        // Count eligible exchanges

        const [counts] = await connection.execute(

            `SELECT

                COUNT(*) AS total,

                COALESCE(SUM(
                    e.status = 'pending'
                ), 0) AS pendingCount,

                COALESCE(SUM(
                    e.status = 'accepted'
                ), 0) AS acceptedCount,

                COALESCE(SUM(
                    e.status = 'rejected'
                ), 0) AS rejectedCount,

                COALESCE(SUM(
                    e.status = 'cancelled'
                ), 0) AS cancelledCount,

                COALESCE(SUM(
                    e.status = 'completed'
                ), 0) AS completedCount

            ` + conditions,

            values
        );

        // Fetch five most recent exchanges

        const [exchanges] = await connection.execute(

            `SELECT

                e.id,

                e.sender_id AS senderId,

                e.receiver_id AS receiverId,

                e.learn_skill_id AS learnSkillId,

                e.teach_skill_id AS teachSkillId,

                learnSkill.name AS learnSkillName,

                teachSkill.name AS teachSkillName,

                u.id AS partnerId,

                u.name AS partnerName,

                e.status,

                e.created_at AS createdAt,

                e.updated_at AS updatedAt

            ` + conditions +

            ` ORDER BY
                e.updated_at DESC,
                e.id DESC

              LIMIT 5`,

            values
        );

        // Format from current user's perspective

        const data = exchanges.map(exchange => {

            const outgoing =
                Number(exchange.senderId) === userId;

            return {

                id: Number(exchange.id),

                senderId: Number(
                    exchange.senderId
                ),

                receiverId: Number(
                    exchange.receiverId
                ),

                partnerId: Number(
                    exchange.partnerId
                ),

                partnerName:
                    exchange.partnerName,

                direction:
                    outgoing
                        ? "outgoing"
                        : "incoming",

                learnSkillId: Number(
                    outgoing
                        ? exchange.learnSkillId
                        : exchange.teachSkillId
                ),

                learnSkillName:
                    outgoing
                        ? exchange.learnSkillName
                        : exchange.teachSkillName,

                teachSkillId: Number(
                    outgoing
                        ? exchange.teachSkillId
                        : exchange.learnSkillId
                ),

                teachSkillName:
                    outgoing
                        ? exchange.teachSkillName
                        : exchange.learnSkillName,

                status: exchange.status,

                createdAt: new Date(
                    exchange.createdAt
                ).toISOString(),

                updatedAt: new Date(
                    exchange.updatedAt
                ).toISOString()
            };
        });

        const summary = {

            pendingCount: normalizeCount(
                counts[0].pendingCount
            ),

            acceptedCount: normalizeCount(
                counts[0].acceptedCount
            ),

            rejectedCount: normalizeCount(
                counts[0].rejectedCount
            ),

            cancelledCount: normalizeCount(
                counts[0].cancelledCount
            ),

            completedCount: normalizeCount(
                counts[0].completedCount
            )
        };

        const total = normalizeCount(
            counts[0].total
        );

        await connection.commit();

        return res.status(200).json({

            success: true,

            message:
                "Recent exchanges fetched successfully",

            total,

            count: data.length,

            summary,

            data
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch {

                console.error(
                    "Dashboard exchanges rollback failed"
                );
            }
        }

        console.error(

            "Dashboard exchanges error:",

            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to fetch recent exchanges"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
};

const getDashboardActivity = async (req, res) => {

    let connection;

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        if (!hasDashboardAccess(req)) {

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        const userId = Number(req.user.id);

        connection = await pool.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        // Verify current account

        const [accounts] = await connection.execute(
            `SELECT id, name, email, role, status
             FROM users
             WHERE id = ?`,
            [userId]
        );

        if (
            accounts.length !== 1 ||
            !hasDashboardAccess({
                user: accounts[0],
                socket: req.socket
            })
        ) {

            await connection.rollback();

            return res.status(403).json({
                success: false,
                message: "Dashboard access restricted"
            });
        }

        // Shared partner privacy conditions

        const privacyConditions = `

            AND u.id <> ?

            AND u.status = 'active'

            AND u.role = 'user'

            AND u.email IN (
                'test@example.com',
                'partner-a@example.com',
                'partner-b@example.com',
                'partner-c@example.com',
                'partner-d@example.com'
            )

            AND NOT EXISTS (

                SELECT 1
                FROM blocked_users b

                WHERE
                    (b.user_id = ?
                     AND b.blocked_user_id = u.id)

                OR
                    (b.user_id = u.id
                     AND b.blocked_user_id = ?)
            )

            AND NOT EXISTS (

                SELECT 1
                FROM hidden_users h

                WHERE
                    (h.user_id = ?
                     AND h.hidden_user_id = u.id)

                OR
                    (h.user_id = u.id
                     AND h.hidden_user_id = ?)
            )
        `;

        const privacyValues = [
            userId,
            userId,
            userId,
            userId,
            userId
        ];

        const activity = [];

        function addActivity(
            type,
            id,
            title,
            description,
            createdAt
        ) {

            activity.push({

                id: type + ":" + String(id),

                type,

                title,

                description,

                createdAt: new Date(
                    createdAt
                ).toISOString()
            });
        }

        // 1. Recently added skills

        const [skills] = await connection.execute(

            `SELECT
                us.id,
                us.skill_type AS skillType,
                sk.name AS skillName,
                us.created_at AS createdAt

             FROM user_skills us

             JOIN skills sk
                ON sk.id = us.skill_id

             WHERE us.user_id = ?

             ORDER BY
                us.created_at DESC,
                us.id DESC

             LIMIT 10`,

            [userId]
        );

        for (const skill of skills) {

            addActivity(

                "skill",

                skill.id,

                skill.skillType === "learning"
                    ? "Learning skill added"
                    : "Teaching skill added",

                skill.skillName,

                skill.createdAt
            );
        }

        // 2. Recently saved skills

        const [savedSkills] = await connection.execute(

            `SELECT
                ss.skill_id AS skillId,
                sk.name AS skillName,
                ss.created_at AS createdAt

             FROM saved_skills ss

             JOIN skills sk
                ON sk.id = ss.skill_id

             WHERE ss.user_id = ?

             ORDER BY
                ss.created_at DESC,
                ss.skill_id DESC

             LIMIT 10`,

            [userId]
        );

        for (const skill of savedSkills) {

            addActivity(

                "saved_skill",

                skill.skillId,

                "Skill saved",

                skill.skillName,

                skill.createdAt
            );
        }

        // 3. Recent exchange updates

        const [exchanges] = await connection.execute(

            `SELECT

                e.id,

                e.status,

                e.updated_at AS updatedAt

             FROM exchange_requests e

             JOIN users u
                ON u.id = CASE
                    WHEN e.sender_id = ?
                    THEN e.receiver_id
                    ELSE e.sender_id
                END

             WHERE
                (e.sender_id = ?
                 OR e.receiver_id = ?)

             AND e.sender_id <> e.receiver_id

            ` + privacyConditions +

            ` ORDER BY
                e.updated_at DESC,
                e.id DESC

              LIMIT 10`,

            [
                userId,
                userId,
                userId,
                ...privacyValues
            ]
        );

        const exchangeTitles = {

            pending: "Skill exchange pending",

            accepted: "Skill exchange accepted",

            rejected: "Skill exchange rejected",

            cancelled: "Skill exchange cancelled",

            completed: "Skill exchange completed"
        };

        for (const exchange of exchanges) {

            addActivity(

                "exchange",

                exchange.id,

                exchangeTitles[exchange.status] ||
                    "Skill exchange updated",

                "Your exchange request was updated",

                exchange.updatedAt
            );
        }

        // 4. Recent session updates

        const [sessions] = await connection.execute(

            `SELECT

                s.id,

                s.status,

                s.teacher_id AS teacherId,

                sk.name AS skillName,

                s.updated_at AS updatedAt

             FROM sessions s

             JOIN exchange_requests e
                ON e.id = s.exchange_id

             JOIN skills sk
                ON sk.id = s.skill_id

             JOIN users u
                ON u.id = CASE
                    WHEN s.teacher_id = ?
                    THEN s.learner_id
                    ELSE s.teacher_id
                END

             WHERE
                (s.teacher_id = ?
                 OR s.learner_id = ?)

             AND s.teacher_id <> s.learner_id

             AND e.status IN (
                'accepted',
                'completed'
             )

             AND (
                (
                    e.sender_id = s.teacher_id
                    AND e.receiver_id = s.learner_id
                    AND e.teach_skill_id = s.skill_id
                )
                OR
                (
                    e.receiver_id = s.teacher_id
                    AND e.sender_id = s.learner_id
                    AND e.learn_skill_id = s.skill_id
                )
             )

            ` + privacyConditions +

            ` ORDER BY
                s.updated_at DESC,
                s.id DESC

              LIMIT 10`,

            [
                userId,
                userId,
                userId,
                ...privacyValues
            ]
        );

        for (const session of sessions) {

            const type =
                Number(session.teacherId) === userId
                    ? "Teaching"
                    : "Learning";

            const status =
                session.status === "upcoming"
                    ? "scheduled"
                    : session.status;

            addActivity(

                "session",

                session.id,

                type + " session " + status,

                session.skillName,

                session.updatedAt
            );
        }

        // 5. Recent received messages
        // Never include private message text

        const [messages] = await connection.execute(

            `SELECT

                CAST(m.id AS CHAR) AS id,

                m.created_at AS createdAt

             FROM messages m

             JOIN conversations c
                ON c.id = m.conversation_id

             JOIN exchange_requests e
                ON e.id = c.exchange_id

             JOIN users u
                ON u.id = m.sender_id

             WHERE
                (e.sender_id = ?
                 OR e.receiver_id = ?)

             AND e.status = 'accepted'

             AND m.sender_id IN (
                e.sender_id,
                e.receiver_id
             )

            ` + privacyConditions +

            ` ORDER BY
                m.created_at DESC,
                m.id DESC

              LIMIT 10`,

            [
                userId,
                userId,
                ...privacyValues
            ]
        );

        for (const message of messages) {

            addActivity(

                "message",

                message.id,

                "New message received",

                "You received a message",

                message.createdAt
            );
        }

        // 6. Profile activity

        const [profiles] = await connection.execute(

            `SELECT
                user_id AS userId,
                updated_at AS updatedAt

             FROM profiles

             WHERE user_id = ?

             LIMIT 1`,

            [userId]
        );

        if (profiles.length === 1) {

            addActivity(

                "profile",

                profiles[0].userId,

                "Profile information saved",

                "Your profile information was saved",

                profiles[0].updatedAt
            );
        }

        // 7. System notifications only
        // Historical interaction notifications
        // do not have reliable actor metadata.

        const [notifications] =
            await connection.execute(

                `SELECT

                    CAST(id AS CHAR) AS id,

                    created_at AS createdAt

                 FROM notifications

                 WHERE user_id = ?

                 AND category = 'system'

                 ORDER BY
                    created_at DESC,
                    notifications.id DESC

                 LIMIT 10`,

                [userId]
            );

        for (const notification of notifications) {

            addActivity(

                "system",

                notification.id,

                "System notification",

                "You received a system update",

                notification.createdAt
            );
        }

        // 8. Sort latest activity first

        activity.sort((a, b) =>

            Date.parse(b.createdAt) -
                Date.parse(a.createdAt) ||

            a.id.localeCompare(b.id)
        );

        const data = activity.slice(0, 10);

        await connection.commit();

        return res.status(200).json({

            success: true,

            message:
                "Recent activity fetched successfully",

            count: data.length,

            data
        });

    } catch (error) {

        if (connection) {

            try {

                await connection.rollback();

            } catch {

                console.error(
                    "Dashboard activity rollback failed"
                );
            }
        }

        console.error(

            "Dashboard activity error:",

            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to fetch recent activity"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
};

const getDashboardProfileCompletion = async (req, res) => {

    let connection;

    let transactionStarted = false;

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    try {

        if (!hasDashboardAccess(req)) {

            return res.status(403).json({

                success: false,

                message: "Dashboard access restricted"
            });
        }

        const userId = Number(req.user.id);

        connection = await pool.getConnection();

        await connection.query(
            "SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"
        );

        await connection.query(
            "START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY"
        );

        transactionStarted = true;

        // Verify current demo account

        const [accounts] = await connection.execute(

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

        if (
            accounts.length !== 1 ||

            !hasDashboardAccess({

                user: accounts[0],

                socket: req.socket
            })
        ) {

            await connection.rollback();

            transactionStarted = false;

            return res.status(403).json({

                success: false,

                message: "Dashboard access restricted"
            });
        }

        // Reuse existing profile logic

        const profile = await fetchProfile(

            userId,

            connection
        );

        if (!profile) {

            await connection.rollback();

            transactionStarted = false;

            return res.status(404).json({

                success: false,

                message: "Profile not found"
            });
        }

        const completion = profile.completion;

        const fieldLabels = {

            name: "Full name",

            headline: "Headline",

            bio: "Bio",

            experience: "Experience",

            goal: "Learning goal",

            availability: "Availability",

            interests: "Interests",

            learningSkills: "Learning skills",

            teachingSkills: "Teaching skills"
        };

        const data = {

            percentage:
                completion.percentage,

            completedFields:
                completion.completedFields,

            totalFields:
                completion.totalFields,

            missingFields:
                completion.missingFields,

            remainingFields:

                completion.totalFields -
                completion.completedFields,

            isComplete:

                completion.completedFields ===
                completion.totalFields,

            missingFieldLabels:

                completion.missingFields.map(
                    field => fieldLabels[field] || field
                )
        };

        await connection.commit();

        transactionStarted = false;

        return res.status(200).json({

            success: true,

            message:
                "Profile completion fetched successfully",

            data
        });

    } catch (error) {

        if (connection && transactionStarted) {

            try {

                await connection.rollback();

            } catch {

                console.error(
                    "Dashboard profile rollback failed"
                );
            }
        }

        console.error(

            "Dashboard profile completion error:",

            error.code || error.name
        );

        return res.status(500).json({

            success: false,

            message:
                "Unable to fetch profile completion"
        });

    } finally {

        if (connection) {

            connection.release();
        }
    }
};

module.exports = {
    getDashboardStats,
    getDashboardMatches,
    getDashboardSessions,
    getDashboardExchanges,
    getDashboardActivity,
    getDashboardProfileCompletion
};