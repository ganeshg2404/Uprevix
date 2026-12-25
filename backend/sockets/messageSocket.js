// ========================================
// LOCAL DEMO SOCKET EVENTS
// ========================================

const { pool } = require("../config/db");

const DEMO_EMAILS = new Set([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);

const registerMessageEvents = (socket) => {

    const userId = Number(socket.data.user?.id);

    let lastRequestAt = 0;
    let requestPending = false;

    // ========================================
    // DEMO CONNECTION STATUS
    // ========================================

    socket.on("demo:status", async (ack) => {

        if (typeof ack !== "function") {
            return;
        }

        // Basic event rate limiting
        const now = Date.now();

        if (
            requestPending ||
            now - lastRequestAt < 1000
        ) {
            return ack({
                success: false,
                message: "Please wait before retrying"
            });
        }

        lastRequestAt = now;
        requestPending = true;

        try {

            // Check session expiry
            if (
                process.env.NODE_ENV !== "development" ||
                !Number.isSafeInteger(userId) ||
                userId < 1 ||
                !Number.isFinite(
                    socket.data.tokenExpiresAt
                ) ||
                socket.data.tokenExpiresAt <= Date.now()
            ) {

                ack({
                    success: false,
                    message: "Authentication required"
                });

                socket.disconnect(true);
                return;
            }

            // Recheck current account status
            const [users] = await pool.execute(
                `
                SELECT id, email, role, status, session_version
                FROM users
                WHERE id = ?
                LIMIT 1
                `,
                [userId]
            );

            const user = users[0];

            if (
                !user ||
                user.role !== "user" ||
                user.status !== "active" ||
                user.session_version !== socket.data.sessionVersion ||
                !DEMO_EMAILS.has(user.email)
            ) {

                ack({
                    success: false,
                    message: "Connection not allowed"
                });

                socket.disconnect(true);
                return;
            }

            if (
                !socket.connected ||
                socket.data.tokenExpiresAt <= Date.now()
            ) {
                socket.disconnect(true);
                return;
            }

            return ack({
                success: true,
                data: {
                    connected: true,
                    mode: "local-demo",
                    serverTime: new Date().toISOString()
                }
            });

        } catch (error) {

            console.error(
                "Demo socket event error:",
                error.code || error.name
            );

            return ack({
                success: false,
                message: "Unable to verify connection"
            });

        } finally {

            requestPending = false;
        }
    });

    // ========================================
    // LOCAL CONNECTION READY EVENT
    // ========================================

    socket.emit("demo:ready", {
        success: true,
        mode: "local-demo"
    });
};

// ========================================
// EXPORT EVENT HANDLER
// ========================================

module.exports = {
    registerMessageEvents
};