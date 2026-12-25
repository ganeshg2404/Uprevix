const { verifyToken } = require("../utils/token");

const { pool } = require("../config/db");

// ========================================
// LOCAL DEMO ACCOUNTS
// ========================================

const DEMO_EMAILS = new Set([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);

const LOCAL_ADDRESSES = new Set([
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1"
]);

// ========================================
// EXTRACT AUTHENTICATION COOKIE
// ========================================

const extractToken = (cookieHeader) => {

    if (typeof cookieHeader !== "string") {
        return null;
    }

    const cookies = cookieHeader.split(";");

    const matches = cookies
        .map(cookie => cookie.trim())
        .filter(cookie =>
            cookie.startsWith("uprevix_token=")
        );

    if (matches.length !== 1) {
        return null;
    }

    try {

        return decodeURIComponent(
            matches[0].slice("uprevix_token=".length)
        );

    } catch {

        return null;
    }
};

// ========================================
// SOCKET AUTHENTICATION MIDDLEWARE
// ========================================

const socketAuth = async (socket, next) => {

    try {

        // Restrict messaging to local development
        if (
            process.env.NODE_ENV !== "development" ||
            !LOCAL_ADDRESSES.has(
                socket.request.socket.remoteAddress
            )
        ) {
            return next(
                new Error("Connection not allowed")
            );
        }

        // Extract JWT from existing login cookie
        const token = extractToken(
            socket.handshake.headers.cookie
        );

        if (!token) {

            return next(
                new Error("Authentication required")
            );
        }

        const secret = process.env.JWT_SECRET;

        if (!secret || secret.length < 64) {

            return next(
                new Error("Authentication unavailable")
            );
        }

        // Verify JWT
        const decoded = verifyToken(token);

        const userId = Number(decoded.sub);

        if (
            !Number.isSafeInteger(userId) ||
            userId < 1 ||
            userId > 4294967295 ||
            !Number.isSafeInteger(decoded.exp) ||
            decoded.exp <= Math.floor(Date.now() / 1000)
        ) {
            return next(
                new Error("Invalid authentication")
            );
        }

        // Retrieve authenticated account
        const [users] = await pool.execute(
            `
            SELECT
                id,
                name,
                email,
                role,
                status,
                session_version
            FROM users
            WHERE id = ?
            LIMIT 1
            `,
            [userId]
        );

        if (users.length !== 1) {

            return next(
                new Error("Authentication required")
            );
        }

        const user = users[0];

        // Verify account eligibility
        if (
            user.status !== "active" ||
            user.session_version !== decoded.sv ||
            user.role !== "user" ||
            !DEMO_EMAILS.has(user.email)
        ) {
            return next(
                new Error("Connection not allowed")
            );
        }

        // Store verified user information
        socket.data.user = {
            id: Number(user.id),
            name: user.name,
            role: user.role
        };

        socket.data.sessionVersion = decoded.sv;

        socket.data.tokenExpiresAt =
            decoded.exp * 1000;

        // Authentication successful
        return next();

    } catch (error) {

        if (
            error.name === "TokenExpiredError" ||
            error.name === "JsonWebTokenError" ||
            error.name === "NotBeforeError"
        ) {
            return next(
                new Error("Invalid or expired authentication")
            );
        }

        console.error(
            "Socket authentication error:",
            error.code || error.name
        );

        return next(
            new Error("Authentication failed")
        );
    }
};

// ========================================
// EXPORT MIDDLEWARE
// ========================================

module.exports = {
    socketAuth
};