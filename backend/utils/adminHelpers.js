"use strict";

const {
    isLocalSettingsEnvironment
} = require("./settingsHelpers");

const DEMO_ADMIN_EMAIL = "admin-demo@example.com";

const LOOPBACK_ADDRESSES = new Set([
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1"
]);

const ALLOWED_ORIGINS = new Set([
    "http://localhost:5000",
    "http://127.0.0.1:5000",
    "http://localhost:5500",
    "http://127.0.0.1:5500"
]);

// ADMIN ID VALIDATION

function isValidAdminId(value) {
    return (
        typeof value === "number" &&
        Number.isSafeInteger(value) &&
        value > 0 &&
        value <= 4294967295
    );
}

// LOCAL ENVIRONMENT

function isLocalAdminEnvironment() {
    return isLocalSettingsEnvironment();
}

// LOCAL CONNECTION

function isLoopbackRequest(req) {
    return LOOPBACK_ADDRESSES.has(
        req?.socket?.remoteAddress
    );
}

// DESIGNATED DEMO ADMIN

function isDemoAdminAccount(user) {
    return Boolean(
        user &&
        typeof user === "object" &&
        isValidAdminId(user.id) &&
        user.email === DEMO_ADMIN_EMAIL &&
        user.role === "admin" &&
        user.status === "active"
    );
}

// COMBINED ACCESS VERIFICATION

function hasAdminAccess(req) {
    return (
        isLocalAdminEnvironment() &&
        isLoopbackRequest(req) &&
        isDemoAdminAccount(req?.user)
    );
}

// CACHE PROTECTION

function preventAdminCache(req, res, next) {
    res.setHeader(
        "Cache-Control",
        "no-store, private, max-age=0"
    );

    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");

    next();
}

// ORIGIN PROTECTION

function isAllowedAdminOrigin(req) {

    if (!req?.headers || !isLoopbackRequest(req)) {
        return false;
    }

    const origin = req.headers.origin;
    const fetchSite = req.headers["sec-fetch-site"];

    if (
        fetchSite !== undefined &&
        !["same-origin", "same-site", "none"]
            .includes(fetchSite)
    ) {
        return false;
    }

    if (origin !== undefined) {
        return (
            typeof origin === "string" &&
            ALLOWED_ORIGINS.has(origin)
        );
    }

    if (fetchSite === undefined) {
        return true;
    }

    return fetchSite === "same-origin";
}

// MODULE EXPORTS

module.exports = {
    isValidAdminId,
    isLocalAdminEnvironment,
    isLoopbackRequest,
    isDemoAdminAccount,
    hasAdminAccess,
    preventAdminCache,
    isAllowedAdminOrigin
};