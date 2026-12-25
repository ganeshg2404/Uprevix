const express = require("express");
const helmet = require("helmet");
const cors = require("cors");

const { pool } = require("./config/db");

const authRoutes = require("./routes/authRoutes");
const profileRoutes = require("./routes/profileRoutes");
const skillsRoutes = require("./routes/skillsRoutes");
const matchingRoutes = require("./routes/matchingRoutes");
const exchangeRoutes = require("./routes/exchangeRoutes");
const sessionRoutes = require("./routes/sessionRoutes");
const messageRoutes = require("./routes/messageRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const settingsRoutes = require("./routes/settingsRoutes");
const privacyRoutes = require("./routes/privacyRoutes");
const cookieParser = require("cookie-parser");
const dashboardRoutes = require("./routes/dashboardRoutes");
const adminRoutes = require("./routes/adminRoutes");

const app = express();

// ========================================
// SECURITY MIDDLEWARE
// ========================================

app.disable("x-powered-by");

app.use(helmet());

// ========================================
// STEP 77.5.4
// LOCAL DEVELOPMENT CORS CONFIGURATION
// ========================================

const allowedOrigins = new Set([
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

const corsOptions = {

    origin: (origin, callback) => {

        if (
            process.env.NODE_ENV === "development" &&
            allowedOrigins.has(origin)
        ) {
            return callback(null, true);
        }

        return callback(null, false);
    },

    credentials: true,

    methods: [
        "GET",
        "POST",
        "PUT",
        "PATCH",
        "DELETE",
        "OPTIONS"
    ],

    allowedHeaders: [
        "Content-Type",
        "Authorization"
    ],

    optionsSuccessStatus: 204,

    maxAge: 600

};

app.use(cors(corsOptions));

// ========================================
// REQUEST MIDDLEWARE
// ========================================

app.use(express.json({

    limit: "100kb"

}));

app.use(express.urlencoded({

    extended: true,

    limit: "100kb"

}));

app.use(cookieParser());

// ========================================
// AUTHENTICATION ROUTES
// ========================================

app.use("/api/auth", authRoutes);

app.use("/api/profile", profileRoutes);

app.use("/api/dashboard", dashboardRoutes);

app.use("/api/admin", adminRoutes);

// ========================================
// HOME API
// ========================================

app.get("/", (req, res) => {

    res.status(200).json({

        success: true,

        message: "Welcome to Uprevix API",

        version: "1.0.0"

    });

});

// ========================================
// HEALTH CHECK API
// ========================================

app.get("/api/health", (req, res) => {

    res.status(200).json({

        success: true,

        application: "Uprevix",

        status: "Server is running",

        timestamp: new Date().toISOString()

    });

});

// ========================================
// DATABASE HEALTH API
// ========================================

app.get("/api/health/database", async (req, res) => {

    try {

        await pool.query("SELECT 1");

        res.status(200).json({

            success: true,

            database: "Connected",

            timestamp: new Date().toISOString()

        });

    } catch (error) {

        console.error(
            "Database health check failed:",
            error.code
        );

        res.status(503).json({

            success: false,

            database: "Unavailable"

        });

    }

});

// ========================================
// SKILLS API
// ========================================

app.get("/api/skills", async (req, res) => {

    try {

        const [skills] = await pool.execute(`

            SELECT
                id,
                name,
                category,
                description

            FROM skills

            ORDER BY category ASC, name ASC

        `);

        res.status(200).json({

            success: true,

            total: skills.length,

            data: skills

        });

    } catch (error) {

        console.error(
            "Skills API error:",
            error.code
        );

        res.status(500).json({

            success: false,

            message: "Unable to retrieve skills"

        });

    }

});

// ========================================
// APPLICATION API ROUTES
// ========================================

app.use("/api/skills", skillsRoutes);
app.use("/api/matches", matchingRoutes);
app.use("/api/exchanges", exchangeRoutes);
app.use("/api/sessions", sessionRoutes);
app.use("/api/messages", messageRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/privacy", privacyRoutes);

// ========================================
// 404 ERROR HANDLER
// ========================================

app.use((req, res) => {

    res.status(404).json({

        success: false,

        message: "API route not found"

    });

});

// ========================================
// GLOBAL ERROR HANDLER
// ========================================

app.use((err, req, res, next) => {

    console.error(err.code || err.name);

    const status = err.status === 400
        ? 400
        : err.status === 413
            ? 413
            : 500;

    res.status(status).json({

        success: false,

        message: status === 400
            ? "Invalid request"
            : status === 413
                ? "Request too large"
                : "Internal server error"

    });

});

module.exports = app;