"use strict";

function required(env, name) {

    const value = env[name];

    if (typeof value !== "string" || !value.trim()) {
        throw new Error(name + " is required");
    }

    return value;
}

function port(value, name) {

    if (!/^[0-9]+$/.test(String(value))) {
        throw new Error(name + " is invalid");
    }

    const number = Number(value);

    if (
        !Number.isInteger(number) ||
        number < 1 ||
        number > 65535
    ) {
        throw new Error(name + " is invalid");
    }

    return number;
}

function isCloudHostname(host) {

    return (
        typeof host === "string" &&
        /^[a-z0-9.-]+$/i.test(host) &&
        host.includes(".") &&
        /[a-z]/i.test(host) &&
        !/(^|\.)localhost$/i.test(host) &&
        !/\.local$/i.test(host)
    );
}

function loadProductionConfig(env = process.env) {

    if (env.NODE_ENV !== "production") {
        throw new Error("Production environment required");
    }

    const origin = required(env, "APP_ORIGIN");

    let url;

    try {
        url = new URL(origin);
    } catch {
        throw new Error("APP_ORIGIN is invalid");
    }

    if (
        url.protocol !== "https:" ||
        origin !== url.origin ||
        !isCloudHostname(url.hostname)
    ) {
        throw new Error("APP_ORIGIN must be an HTTPS origin");
    }

    const dbHost = required(env, "DB_HOST");
    const dbUser = required(env, "DB_USER");
    const dbName = required(env, "DB_NAME");
    const dbPassword = required(env, "DB_PASSWORD");

    if (!isCloudHostname(dbHost)) {
        throw new Error("Cloud database hostname required");
    }

    if (dbUser.trim().toLowerCase() === "root") {
        throw new Error("Root database access is prohibited");
    }

    if (dbName.trim().toLowerCase() === "uprevix") {
        throw new Error("Use a separate production database");
    }

    const jwtSecret = required(env, "JWT_SECRET");

    if (jwtSecret.length < 64) {
        throw new Error("JWT_SECRET must contain at least 64 characters");
    }

    const expiresIn = env.JWT_EXPIRES_IN || "1h";

    if (expiresIn !== "1h") {
        throw new Error("JWT expiration must match cookie lifetime");
    }

    return Object.freeze({
        environment: "production",
        origin,
        port: port(env.PORT || "8080", "PORT"),

        database: Object.freeze({
            host: dbHost,
            port: port(env.DB_PORT || "3306", "DB_PORT"),
            user: dbUser,
            password: dbPassword,
            name: dbName,
            tlsRequired: true
        }),

        jwt: Object.freeze({
            secret: jwtSecret,
            expiresIn
        })
    });
}

module.exports = {
    loadProductionConfig
};
