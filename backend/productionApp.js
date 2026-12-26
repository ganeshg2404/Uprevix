"use strict";

const express = require("express");
const helmet = require("helmet");
const path = require("node:path");

function createProductionApp(pool) {

    const app = express();

    const frontend = path.resolve(
        __dirname, "../frontend"
    );

    app.disable("x-powered-by");

    app.use(helmet({
        contentSecurityPolicy: {
            directives: {
                scriptSrc: ["'self'", "https://unpkg.com"],
                styleSrc: [
                    "'self'",
                    "'unsafe-inline'",
                    "https://fonts.googleapis.com"
                ],
                fontSrc: ["'self'", "https://fonts.gstatic.com"],
                imgSrc: ["'self'", "data:"],
                connectSrc: ["'self'"],
                formAction: ["'none'"]
            }
        }
    }));

    app.use((req, res, next) => {

        if (!["GET", "HEAD"].includes(req.method)) {

            return res.status(405).json({
                success: false,
                message: "Public preview is read-only"
            });

        }

        next();

    });

    app.get("/api/health", (req, res) => {

        res.json({
            success: true,
            application: "Uprevix",
            mode: "public-preview"
        });

    });

    app.get("/api/health/database", async (req, res) => {

        try {

            await pool.query("SELECT 1");

            res.json({
                success: true,
                database: "Connected"
            });

        } catch {

            res.status(503).json({
                success: false,
                database: "Unavailable"
            });

        }

    });

    app.get("/api/skills", async (req, res) => {

        try {

            const [rows] = await pool.execute(`
                SELECT id, name, category, description
                FROM skills
                ORDER BY category ASC, name ASC
            `);

            const data = rows.map(row => ({
                id: row.id,
                name: row.name,
                category: row.category,
                description: row.description
            }));

            res.json({
                success: true,
                total: data.length,
                data
            });

        } catch {

            res.status(503).json({
                success: false,
                message: "Catalog temporarily unavailable"
            });

        }

    });

    app.use("/api", (req, res) => {

        res.status(401).json({
            success: false,
            message: "Private features are unavailable in public preview"
        });

    });

    app.get("/", (req, res) => {
        res.sendFile(path.join(frontend, "index.html"));
    });

    for (const page of [
        "index.html",
        "about.html",
        "services.html",
        "explore.html"
    ]) {

        app.get("/" + page, (req, res) => {
            res.sendFile(path.join(frontend, page));
        });

    }

    const assetTypes = {
        css: [".css"],
        js: [".js"],
        assets: [
            ".png", ".jpg", ".jpeg", ".webp",
            ".svg", ".gif", ".ico", ".woff", ".woff2"
        ]
    };

    for (const [directory, extensions] of Object.entries(assetTypes)) {

        app.use("/" + directory, (req, res, next) => {

            if (!extensions.includes(
                path.extname(req.path).toLowerCase()
            )) {
                return res.sendStatus(404);
            }

            next();

        });

        app.use("/" + directory, express.static(
            path.join(frontend, directory),
            {
                dotfiles: "deny",
                index: false,
                redirect: false
            }
        ));
    }

    app.get([
        "/login.html",
        "/register.html",
        "/dashboard.html",
        "/profile.html",
        "/skills.html",
        "/matches.html",
        "/sessions.html",
        "/messages.html",
        "/notifications.html",
        "/settings.html",
        "/contact.html"
    ], (req, res) => {

        res.status(403).type("html").send(`
            <!DOCTYPE html>
            <html lang="en">
            <head>
                <meta charset="UTF-8">
                <meta name="viewport" content="width=device-width, initial-scale=1">
                <title>Uprevix Public Preview</title>
            </head>
            <body style="background:#101722;color:white;font-family:Arial;padding:40px">
                <h1>Uprevix Public Preview</h1>
                <p>This feature is not available in the public preview.</p>
                <a href="/" style="color:#a9c5ff">Return to Uprevix</a>
            </body>
            </html>
        `);

    });

    app.use((req, res) => {
        res.status(404).json({
            success: false,
            message: "Not found"
        });
    });

    app.use((error, req, res, next) => {

        if (res.headersSent) return next(error);

        res.status(error.status === 404 ? 404 : 500)
            .json({
                success: false,
                message: "Request unsuccessful"
            });

    });

    return app;
}

module.exports = { createProductionApp };
