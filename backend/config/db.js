const mysql = require("mysql2/promise");
const fs = require("node:fs");
const path = require("node:path");

require("dotenv").config();

// ========================================
// DATABASE CONFIGURATION
// ========================================

const pool = mysql.createPool({

    host: process.env.DB_HOST || "localhost",

    port: Number(process.env.DB_PORT || 3306),

    user: process.env.DB_USER,

    password: process.env.DB_PASSWORD,

    database: process.env.DB_NAME,

    waitForConnections: true,

    connectionLimit: 10,

    queueLimit: 50,

    connectTimeout: 10000,

    timezone: "Z",

    charset: "utf8mb4",

    serverPublicKey: fs.readFileSync(
        path.join(__dirname, "mysql-public-key.pem"),
        "utf8"
    )

});

// ========================================
// TEST DATABASE CONNECTION
// ========================================

async function testConnection() {

    const connection = await pool.getConnection();

    try {

        await connection.ping();

        console.log("MySQL database connected successfully");
        console.log(`Database: ${process.env.DB_NAME}`);

    } finally {

        connection.release();

    }

}

module.exports = {
    pool,
    testConnection
};