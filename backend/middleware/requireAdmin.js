"use strict";

const {
    hasAdminAccess,
    isAllowedAdminOrigin
} = require("../utils/adminHelpers");

// ========================================
// ADMIN AUTHORIZATION MIDDLEWARE
// ========================================

function requireAdmin(req, res, next) {

    // Authentication must run first

    if (!req.user) {

        return res.status(401).json({
            success: false,
            message: "Authentication required"
        });

    }

    // Verify environment, connection and role

    if (!hasAdminAccess(req)) {

        return res.status(403).json({
            success: false,
            message: "Admin access restricted"
        });

    }

    // Reject untrusted request origins

    if (!isAllowedAdminOrigin(req)) {

        return res.status(403).json({
            success: false,
            message: "Admin access restricted"
        });

    }

    next();

}

module.exports = {
    requireAdmin
};