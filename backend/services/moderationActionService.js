"use strict";

const {
    isLocalAdminEnvironment,
    isDemoAdminAccount,
    isValidAdminId
} = require("../utils/adminHelpers");

const {
    DEMO_USER_EMAILS
} = require("../utils/adminUserHelpers");

const {
    isValidStatusReason
} = require("../utils/adminUserStatusHelpers");

// ========================================
// VALID STATUS TRANSITIONS
// ========================================

const MODERATION_TRANSITIONS = Object.freeze({

    suspend: Object.freeze({

        previousStatus: "active",

        newStatus: "suspended"

    }),

    restore: Object.freeze({

        previousStatus: "suspended",

        newStatus: "active"

    })

});

// ========================================
// SAFE SERVICE ERROR
// ========================================

function moderationError(code, message) {

    const error = new Error(message);

    error.code = code;

    return error;

}

// ========================================
// MODERATION INPUT VALIDATION
// ========================================

function validateModerationAction(input) {

    if (!isLocalAdminEnvironment()) {

        throw moderationError(

            "MODERATION_ENVIRONMENT_RESTRICTED",

            "Moderation environment restricted"

        );

    }

    if (

        !input ||

        typeof input !== "object" ||

        Array.isArray(input)

    ) {

        throw moderationError(

            "INVALID_MODERATION_INPUT",

            "Invalid moderation input"

        );

    }

    const {

        admin,

        target,

        action,

        reason,

        previousStatus,

        newStatus

    } = input;

    // Validate locked admin account.

    if (!isDemoAdminAccount(admin)) {

        throw moderationError(

            "INVALID_MODERATION_ADMIN",

            "Moderation access restricted"

        );

    }

    // Validate target account.

    if (

        !target ||

        !isValidAdminId(target.id) ||

        target.role !== "user" ||

        !DEMO_USER_EMAILS.includes(target.email) ||

        target.id === admin.id

    ) {

        throw moderationError(

            "INVALID_MODERATION_TARGET",

            "Invalid moderation target"

        );

    }

    // Validate action.

    if (

        typeof action !== "string" ||

        !Object.hasOwn(

            MODERATION_TRANSITIONS,

            action

        )

    ) {

        throw moderationError(

            "INVALID_MODERATION_ACTION",

            "Invalid moderation action"

        );

    }

    // Validate reason.

    if (

        typeof reason !== "string" ||

        reason.length === 0 ||

        reason.length > 100 ||

        !isValidStatusReason(action, reason)

    ) {

        throw moderationError(

            "INVALID_MODERATION_REASON",

            "Invalid moderation reason"

        );

    }

    const transition =
        MODERATION_TRANSITIONS[action];

    // Only active and suspended accounts
    // are eligible for status transitions.

    if (

        !["active", "suspended"]
            .includes(previousStatus) ||

        !["active", "suspended"]
            .includes(newStatus)

    ) {

        throw moderationError(

            "INVALID_MODERATION_TRANSITION",

            "Invalid moderation transition"

        );

    }

    // Target must represent the locked
    // pre-update account state.

    if (target.status !== previousStatus) {

        throw moderationError(

            "MODERATION_STATUS_MISMATCH",

            "Moderation status mismatch"

        );

    }

    // Valid idempotent request.

    if (

        previousStatus === newStatus &&

        newStatus === transition.newStatus

    ) {

        return Object.freeze({

            adminId: admin.id,

            targetUserId: target.id,

            action,

            reason,

            previousStatus,

            newStatus,

            changed: false

        });

    }

    // Validate actual state transition.

    if (

        previousStatus !==
            transition.previousStatus ||

        newStatus !== transition.newStatus

    ) {

        throw moderationError(

            "INVALID_MODERATION_TRANSITION",

            "Invalid moderation transition"

        );

    }

    return Object.freeze({

        adminId: admin.id,

        targetUserId: target.id,

        action,

        reason,

        previousStatus,

        newStatus,

        changed: true

    });

}

// ========================================
// MODERATION ACTION RECORDING
// ========================================

async function recordModerationAction(

    connection,

    input

) {

    if (

        !connection ||

        typeof connection.execute !== "function"

    ) {

        throw moderationError(

            "INVALID_MODERATION_CONNECTION",

            "Invalid moderation connection"

        );

    }

    const data = validateModerationAction(input);

    // No duplicate record for a valid no-op.

    if (!data.changed) {

        return Object.freeze({

            recorded: false,

            action: data.action,

            targetUserId: data.targetUserId

        });

    }

    const sql =

        "INSERT INTO moderation_actions (" +

        "admin_id, " +

        "target_user_id, " +

        "action, " +

        "previous_status, " +

        "new_status, " +

        "reason" +

        ") VALUES (?, ?, ?, ?, ?, ?)";

    const params = [

        data.adminId,

        data.targetUserId,

        data.action,

        data.previousStatus,

        data.newStatus,

        data.reason

    ];

    // Database errors deliberately propagate
    // to the caller-owned transaction.

    const [result] = await connection.execute(

        sql,

        params

    );

    if (

        !result ||

        result.affectedRows !== 1

    ) {

        throw moderationError(

            "MODERATION_RECORD_FAILED",

            "Moderation record could not be saved"

        );

    }

    return Object.freeze({

        recorded: true,

        action: data.action,

        targetUserId: data.targetUserId,

        previousStatus: data.previousStatus,

        newStatus: data.newStatus

    });

}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    MODERATION_TRANSITIONS,

    validateModerationAction,

    recordModerationAction

};