"use strict";

const {
    isLocalAdminEnvironment,
    isLoopbackRequest,
    isAllowedAdminOrigin,
    preventAdminCache
} = require("../utils/adminHelpers");

// ========================================
// ADMIN ORIGIN PROTECTION
// ========================================

function requireAdminOrigin(req, res, next) {

    if (
        !isLocalAdminEnvironment() ||
        !isLoopbackRequest(req) ||
        !isAllowedAdminOrigin(req)
    ) {

        return res.status(403).json({
            success: false,
            message: "Admin access restricted"
        });

    }

    next();

}

// ========================================
// COMBINED ADMIN SECURITY
// ========================================

function adminSecurity(req, res, next) {

    preventAdminCache(req, res, () => {

        requireAdminOrigin(req, res, next);

    });

}

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {

    preventAdminCache,
    requireAdminOrigin,
    adminSecurity

};