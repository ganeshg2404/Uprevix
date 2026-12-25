const { pool } = require("../config/db");

const {

    COOKIE_NAME,
    verifyToken,
    clearAuthCookie

} = require("../utils/token");

// ========================================
// PROTECT PRIVATE ROUTES
// ========================================

async function requireAuth(req, res, next) {

    const token = req.cookies?.[COOKIE_NAME];

    if (!token) {

        return res.status(401).json({

            success: false,
            message: "Authentication required"

        });

    }

    let decoded;

    try {

        decoded = verifyToken(token);

    } catch (error) {

        clearAuthCookie(res);

        return res.status(401).json({

            success: false,
            message: "Invalid or expired session"

        });

    }

    const userId = Number(decoded.sub);

    if (!Number.isSafeInteger(userId) || userId <= 0) {

        clearAuthCookie(res);

        return res.status(401).json({

            success: false,
            message: "Invalid session"

        });

    }

    try {

        const [users] = await pool.execute(

            `SELECT id, name, email, role, status, session_version
             FROM users
             WHERE id = ?
             LIMIT 1`,

            [userId]

        );

        if (
            users.length === 0 ||
            users[0].status !== "active" ||
            users[0].session_version !== decoded.sv
        ) {

            clearAuthCookie(res);

            return res.status(401).json({

                success: false,
                message: "Account unavailable"

            });

        }

        const { session_version, ...safeUser } = users[0];

        req.user = safeUser;

        next();

    } catch (error) {

        console.error(
            "Authentication error:",
            error.code || error.name
        );

        return res.status(503).json({

            success: false,
            message: "Authentication service unavailable"

        });

    }

}

module.exports = {

    requireAuth

};