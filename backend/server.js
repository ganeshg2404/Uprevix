require("dotenv").config();

const http = require("http");

const app = require("./app");

const {
    pool,
    testConnection
} = require("./config/db");

const {
    initializeSocket
} = require("./config/socket");

// ========================================
// SERVER CONFIGURATION
// ========================================

const PORT = Number(process.env.PORT || 5000);

const HOST = "127.0.0.1";

const server = http.createServer(app);

let io = null;
let shuttingDown = false;

// ========================================
// START SERVER
// ========================================

const startServer = async () => {

    try {

        if (process.env.NODE_ENV !== "development") {
            throw new Error(
                "This server is restricted to local development"
            );
        }

        if (
            !Number.isInteger(PORT) ||
            PORT < 1 ||
            PORT > 65535
        ) {
            throw new Error("Invalid server port");
        }

        // Verify MySQL connection
        const databaseReady = await testConnection();

        if (databaseReady === false) {
            throw new Error(
                "Database connection failed"
            );
        }

        // Initialize Socket.IO
        io = initializeSocket(server);

        // Start shared HTTP server
        server.listen(PORT, HOST, () => {

            console.log(
                "========================================"
            );

            console.log("UPREVIX BACKEND SERVER");

            console.log(
                `Server: http://${HOST}:${PORT}`
            );

            console.log(
                `Environment: ${process.env.NODE_ENV}`
            );

            console.log("REST APIs: Enabled");

            console.log("Socket.IO: Enabled");

            console.log("Messaging: Local demo only");

            console.log(
                "========================================"
            );

        });

    } catch (error) {

        console.error(
            "Server startup failed:",
            error.code || error.message
        );

        await pool.end().catch(() => {});

        process.exit(1);
    }
};

// ========================================
// GRACEFUL SHUTDOWN
// ========================================

const shutdown = async (signal, exitCode = 0) => {

    if (shuttingDown) {
        return;
    }

    shuttingDown = true;

    console.log(`\nReceived ${signal}`);

    console.log("Closing Uprevix server...");

    const forceExit = setTimeout(() => {

        console.error("Shutdown timeout");

        process.exit(1);

    }, 10000);

    forceExit.unref();

    try {

        if (io) {

            await new Promise(resolve => {
                io.close(() => resolve());
            });

        } else if (server.listening) {

            await new Promise(resolve => {
                server.close(() => resolve());
            });
        }

        await pool.end();

        clearTimeout(forceExit);

        console.log(
            "Database connections closed"
        );

        console.log(
            "Server stopped successfully"
        );

        process.exit(exitCode);

    } catch (error) {

        console.error(
            "Shutdown error:",
            error.code || error.name
        );

        process.exit(1);
    }
};

// ========================================
// SERVER ERROR HANDLER
// ========================================

server.on("error", (error) => {

    if (error.code === "EADDRINUSE") {

        console.error(
            `Port ${PORT} is already in use`
        );

    } else {

        console.error(
            "HTTP server error:",
            error.code || error.name
        );
    }

    shutdown("SERVER_ERROR", 1);
});

// ========================================
// PROCESS SIGNALS
// ========================================

process.on("SIGINT", () => {
    shutdown("SIGINT");
});

process.on("SIGTERM", () => {
    shutdown("SIGTERM");
});

// ========================================
// INITIALIZE APPLICATION
// ========================================

startServer();