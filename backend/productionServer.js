"use strict";

const mysql = require("mysql2/promise");
const http = require("node:http");

const {
    loadProductionConfig
} = require("./config/production");

const {
    createProductionApp
} = require("./productionApp");

async function startProductionServer() {

    if (process.env.UPREVIX_DEPLOYMENT_MODE !== "public-preview") {
        throw new Error("Explicit public preview mode required");
    }

    const config = loadProductionConfig();

    const ssl = {
        rejectUnauthorized: true,
        verifyIdentity: true,
        minVersion: "TLSv1.2"
    };

    if (process.env.DB_SSL_CA) {
        ssl.ca = process.env.DB_SSL_CA.replace(/\\n/g, "\n");
    }

    const pool = mysql.createPool({

        host: config.database.host,
        port: config.database.port,
        user: config.database.user,
        password: config.database.password,
        database: config.database.name,

        ssl,
        connectionLimit: 5,
        waitForConnections: true,
        queueLimit: 20,
        connectTimeout: 10000,
        charset: "utf8mb4",
        timezone: "Z"

    });

    try {

        const connection = await pool.getConnection();

        try {

            const [database] = await connection.query(
                "SELECT DATABASE() AS name"
            );

            if (database[0]?.name !== config.database.name) {
                throw new Error("Incorrect database");
            }

            const [tls] = await connection.query(
                "SHOW SESSION STATUS LIKE 'Ssl_cipher'"
            );

            if (!tls[0]?.Value) {
                throw new Error("Encrypted database connection required");
            }

        } finally {
            connection.release();
        }

        const app = createProductionApp(pool);
        const server = http.createServer(app);

        await new Promise((resolve, reject) => {

            server.once("error", reject);

            server.listen(config.port, "0.0.0.0", () => {
                server.removeListener("error", reject);
                resolve();
            });

        });

        console.log("UPREVIX PUBLIC PREVIEW SERVER READY");
        console.log("Database TLS: Enabled");
        console.log("Private features: Disabled");

        let closing = false;

        async function shutdown() {

            if (closing) return;
            closing = true;

            server.closeAllConnections();

            await new Promise(resolve => {
                server.close(resolve);
            });

            await pool.end();

        }

        process.once("SIGTERM", () => {
            shutdown().catch(() => process.exitCode = 1);
        });

        process.once("SIGINT", () => {
            shutdown().catch(() => process.exitCode = 1);
        });

    } catch (error) {

        await pool.end().catch(() => {});
        throw error;

    }
}

if (require.main === module) {

    startProductionServer().catch(() => {

        console.error("Production startup failed");
        process.exitCode = 1;

    });

}
