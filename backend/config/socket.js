const { Server } = require("socket.io");

const {
    registerSessionSocket
} = require("../utils/socketSessionRegistry");
const { pool } = require("./db");

const {
    isLocalAdminEnvironment
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const SESSION_RECHECK_MS = 2000;

const { socketAuth } = require("../sockets/socketAuth");

const {
    registerMessageEvents
} = require("../sockets/messageSocket");
// ========================================
// ALLOWED LOCAL ORIGINS
// ========================================

const ALLOWED_ORIGINS = new Set([
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "http://localhost:5000",
    "http://127.0.0.1:5000"
]);

const LOCAL_ADDRESSES = new Set([
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1"
]);

let io = null;

// ========================================
// INITIALIZE SOCKET.IO SERVER
// ========================================

const initializeSocket = (httpServer) => {

    if (process.env.NODE_ENV !== "development") {
        throw new Error(
            "Socket.IO is restricted to local development"
        );
    }

    if (io) {
        throw new Error(
            "Socket.IO server is already initialized"
        );
    }

    io = new Server(httpServer, {

        // Socket.IO endpoint
        path: "/socket.io",

        // Allowed browser origins
        cors: {

            origin: (origin, callback) => {

                if (
                    !origin ||
                    ALLOWED_ORIGINS.has(origin)
                ) {
                    return callback(null, true);
                }

                return callback(
                    new Error("Origin not allowed")
                );
            },

            methods: ["GET", "POST"],

            credentials: true
        },

        // Verify initial connection request
        allowRequest: (req, callback) => {

            const origin = req.headers.origin;

            const isLocal = LOCAL_ADDRESSES.has(
                req.socket.remoteAddress
            );

            const isAllowedOrigin =
                !origin ||
                ALLOWED_ORIGINS.has(origin);

            const allowed =
                process.env.NODE_ENV === "development" &&
                isLocal &&
                isAllowedOrigin;

            callback(
                allowed ? null : "Connection not allowed",
                allowed
            );
        },

        // Connection settings
        transports: ["websocket", "polling"],

        pingInterval: 25000,

        pingTimeout: 20000,

        connectTimeout: 10000,

        // Maximum incoming packet size: 16 KB
        maxHttpBufferSize: 16 * 1024,

        // Disable older protocol compatibility
        allowEIO3: false,

        // Disable compression for this local demo
        perMessageDeflate: false,

        httpCompression: false

    });

    // ========================================
    // AUTHENTICATION MIDDLEWARE
    // ========================================

    io.use(socketAuth);

    // ========================================
    // CONNECTION HANDLER
    // ========================================

    io.on("connection", (socket) => {

        const user = socket.data.user;

        const expiresAt =
            socket.data.tokenExpiresAt;

        const remainingTime =
            expiresAt - Date.now();

        // Reject expired authentication
        if (
            !user ||
            !Number.isFinite(remainingTime) ||
            remainingTime <= 0
        ) {
            socket.disconnect(true);
            return;
        }

        console.log(
            "Authenticated demo socket connected:",
            user.id
        );

        let checkingSession = false;

        async function recheckSession() {

            if (!socket.connected || checkingSession) {
                return;
            }

            checkingSession = true;

            try {

                if (
                    !isLocalAdminEnvironment() ||
                    !Number.isSafeInteger(user.id) ||
                    !Number.isSafeInteger(
                        socket.data.sessionVersion
                    ) ||
                    socket.data.tokenExpiresAt <= Date.now()
                ) {
                    socket.disconnect(true);
                    return;
                }

                const [rows] = await pool.execute(
                    "SELECT id, email, role, status, " +
                    "session_version FROM users " +
                    "WHERE id = ? LIMIT 1",
                    [user.id]
                );

                const account = rows[0];

                if (
                    rows.length !== 1 ||
                    !account ||
                    account.role !== "user" ||
                    account.status !== "active" ||
                    !DEMO_USER_EMAILS.includes(account.email) ||
                    account.session_version !==
                        socket.data.sessionVersion ||
                    socket.data.tokenExpiresAt <= Date.now()
                ) {
                    socket.disconnect(true);
                }

            } catch (error) {

                socket.disconnect(true);

            } finally {

                checkingSession = false;
            }
        }

        const sessionTimer = setInterval(
            recheckSession,
            SESSION_RECHECK_MS
        );

        sessionTimer.unref();

        registerSessionSocket(
            user.id,
            socket.data.sessionVersion,
            socket
        );

        registerMessageEvents(socket);

        void recheckSession();

        // Disconnect when JWT expires
        const expiryTimer = setTimeout(() => {

            socket.disconnect(true);

        }, Math.min(remainingTime, 2147483647));

        // Clean up when connection closes
        socket.on("disconnect", () => {

            clearTimeout(expiryTimer);
            clearInterval(sessionTimer);

            console.log(
                "Demo socket disconnected:",
                user.id
            );
        });

        // Generic socket error handler
        socket.on("error", () => {

            console.error("Socket connection error");

            socket.disconnect(true);
        });

    });

    console.log(
        "Socket.IO configuration initialized"
    );

    return io;
};

// ========================================
// GET SOCKET.IO INSTANCE
// ========================================

const getIO = () => {

    if (!io) {

        throw new Error(
            "Socket.IO has not been initialized"
        );
    }

    return io;
};

// ========================================
// EXPORT CONFIGURATION
// ========================================

module.exports = {
    initializeSocket,
    getIO
};