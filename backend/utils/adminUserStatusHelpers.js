"use strict";

const {
    hasAdminAccess,
    isAllowedAdminOrigin
} = require("./adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("./adminUserHelpers");

// ========================================
// CONSTANTS
// ========================================

const USER_STATUS_ACTIONS = Object.freeze([
    "suspend",
    "restore"
]);

const MANAGEABLE_USER_STATUSES = Object.freeze([
    "active",
    "suspended"
]);

const SUSPENSION_REASONS = Object.freeze([
    "community_guidelines",
    "spam_or_misuse",
    "harassment",
    "safety_concern",
    "test_moderation",
    "other_reviewed_violation"
]);

const RESTORATION_REASONS = Object.freeze([
    "review_completed",
    "appeal_approved",
    "restriction_resolved",
    "test_moderation"
]);

// ========================================
// USER ID VALIDATION
// ========================================

function isValidStatusUserId(value) {

    return (

        typeof value === "number" &&

        Number.isSafeInteger(value) &&

        value > 0 &&

        value <= 4294967295

    );

}

// ========================================
// ACTION VALIDATION
// ========================================

function isValidStatusAction(action) {

    return (

        typeof action === "string" &&

        USER_STATUS_ACTIONS.includes(action)

    );

}

// ========================================
// REASON VALIDATION
// ========================================

function isValidStatusReason(action, reason) {

    if (!isValidStatusAction(action)) {
        return false;
    }

    if (typeof reason !== "string") {
        return false;
    }

    if (action === "suspend") {

        return SUSPENSION_REASONS.includes(reason);

    }

    return RESTORATION_REASONS.includes(reason);

}

// ========================================
// TARGET ACCOUNT ELIGIBILITY
// ========================================

function isEligibleStatusTarget(user) {

    if (

        !user ||

        typeof user !== "object" ||

        Array.isArray(user)

    ) {

        return false;

    }

    return (

        isValidStatusUserId(user.id) &&

        user.role === "user" &&

        typeof user.email === "string" &&

        DEMO_USER_EMAILS.includes(user.email) &&

        MANAGEABLE_USER_STATUSES.includes(
            user.status
        )

    );

}

// ========================================
// STATUS TRANSITION
// ========================================

function getStatusTransition(currentStatus, action) {

    if (!isValidStatusAction(action)) {

        throw new TypeError(
            "Invalid account status action"
        );

    }

    if (
        !MANAGEABLE_USER_STATUSES.includes(
            currentStatus
        )
    ) {

        throw new TypeError(
            "Invalid account status transition"
        );

    }

    const nextStatus = action === "suspend"

        ? "suspended"

        : "active";

    return {

        previousStatus: currentStatus,

        newStatus: nextStatus,

        changed: currentStatus !== nextStatus

    };

}

// ========================================
// ADMIN AUTHORIZATION
// ========================================

function canManageUserStatus(req, target) {

    if (!req || !req.user) {
        return false;
    }

    if (!hasAdminAccess(req)) {
        return false;
    }

    if (!isAllowedAdminOrigin(req)) {
        return false;
    }

    if (!isEligibleStatusTarget(target)) {
        return false;
    }

    if (req.user.id === target.id) {
        return false;
    }

    return true;

}

// ========================================
// SAFE RESPONSE BUILDER
// ========================================

function buildStatusResult(
    userId,
    action,
    reason,
    transition
) {

    if (!isValidStatusUserId(userId)) {

        throw new TypeError(
            "Invalid target user ID"
        );

    }

    if (!isValidStatusReason(action, reason)) {

        throw new TypeError(
            "Invalid moderation reason"
        );

    }

    if (

        !transition ||

        typeof transition !== "object" ||

        Array.isArray(transition)

    ) {

        throw new TypeError(
            "Invalid transition result"
        );

    }

    const expected = getStatusTransition(

        transition.previousStatus,

        action

    );

    if (

        transition.newStatus !==
            expected.newStatus ||

        transition.changed !==
            expected.changed

    ) {

        throw new TypeError(
            "Inconsistent transition result"
        );

    }

    return {

        userId,

        action,

        reason,

        previousStatus: expected.previousStatus,

        newStatus: expected.newStatus,

        changed: expected.changed

    };

}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    USER_STATUS_ACTIONS,

    MANAGEABLE_USER_STATUSES,

    SUSPENSION_REASONS,

    RESTORATION_REASONS,

    isValidStatusUserId,

    isValidStatusAction,

    isValidStatusReason,

    isEligibleStatusTarget,

    getStatusTransition,

    canManageUserStatus,

    buildStatusResult

};