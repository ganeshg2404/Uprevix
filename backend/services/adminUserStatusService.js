"use strict";

const {
    runWithPostCommitInvalidation
} = require("../utils/socketSessionRegistry");

const {
    recordModerationAction
} = require("./moderationActionService");

const {
    isValidStatusUserId,
    isValidStatusReason,
    isEligibleStatusTarget
} = require("../utils/adminUserStatusHelpers");

const {
    AdminStatusTransactionError,
    runStatusTransaction
} = require("../utils/adminUserStatusTransaction");

// ========================================
// SUSPENSION INPUT VALIDATION
// ========================================

function validateSuspensionInput(input) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_INPUT",
            400
        );

    }

    const allowedFields = [
        "userId",
        "action",
        "reason",
        "confirm"
    ];

    const keys = Reflect.ownKeys(input);

    if (
        keys.length !== allowedFields.length ||
        keys.some(key => !allowedFields.includes(key)) ||
        !allowedFields.every(
            key => Object.hasOwn(input, key)
        )
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_INPUT",
            400
        );

    }

    if (
        !isValidStatusUserId(input.userId) ||
        input.action !== "suspend" ||
        !isValidStatusReason("suspend", input.reason) ||
        input.confirm !== true
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_INPUT",
            400
        );

    }

    return Object.freeze({

        userId: input.userId,

        action: "suspend",

        reason: input.reason,

        confirm: true

    });

}

// ========================================
// SAFE SUSPENSION RESPONSE
// ========================================

function createSuspensionResult(userId, changed) {

    if (
        !isValidStatusUserId(userId) ||
        typeof changed !== "boolean"
    ) {

        throw new TypeError(
            "Invalid suspension result"
        );

    }

    return {

        userId,

        action: "suspend",

        previousStatus: changed
            ? "active"
            : "suspended",

        status: "suspended",

        changed

    };

}

// ========================================
// LOCKED SUSPENSION OPERATION
// ========================================

async function suspendLockedUser(
    connection,
    accounts,
    input
) {

    const validated = validateSuspensionInput(input);

    const target = accounts?.target;

    if (
        !target ||
        !isEligibleStatusTarget(target) ||
        target.id !== validated.userId
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_TARGET_UNAVAILABLE",
            404
        );

    }

    // Idempotent operation.
    // No duplicate database update.

    if (target.status === "suspended") {

        return createSuspensionResult(
            target.id,
            false
        );

    }

    if (target.status !== "active") {

        throw new AdminStatusTransactionError(
            "STATUS_TRANSITION_DENIED",
            409
        );

    }

    const [versions] = await connection.execute(
        "SELECT session_version FROM users " +
        "WHERE id = ? LIMIT 1 FOR UPDATE",
        [target.id]
    );

    const previousVersion =
        versions[0]?.session_version;

    if (
        versions.length !== 1 ||
        !Number.isSafeInteger(previousVersion) ||
        previousVersion < 1 ||
        previousVersion >= 4294967295
    ) {
        throw new AdminStatusTransactionError(
            "STATUS_SESSION_VERSION_INVALID",
            500
        );
    }

    const [result] = await connection.execute(

        "UPDATE users " +
        "SET status = ?, " +
        "session_version = session_version + 1 " +
        "WHERE id = ? " +
        "AND email = ? " +
        "AND role = ? " +
        "AND status = ? " +
        "AND session_version = ?",

        [
            "suspended",
            target.id,
            target.email,
            "user",
            "active",
            previousVersion
        ]

    );

    if (
        !result ||
        result.affectedRows !== 1
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_UPDATE_CONFLICT",
            409
        );

    }

    // Verify the resulting database state.

    const [rows] = await connection.execute(

        "SELECT id, role, email, status, session_version " +
        "FROM users " +
        "WHERE id = ? LIMIT 1",

        [target.id]

    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1 ||
        rows[0].id !== target.id ||
        rows[0].role !== "user" ||
        rows[0].email !== target.email ||
        !rows[0] ||
        rows[0].status !== "suspended" ||
        rows[0].session_version !== previousVersion + 1
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_VERIFICATION_FAILED",
            500
        );

    }

    const moderation = await recordModerationAction(
        connection,
        {
            admin: accounts.admin,
            target,
            action: "suspend",
            reason: validated.reason,
            previousStatus: "active",
            newStatus: "suspended"
        }
    );

    if (moderation.recorded !== true) {
        throw new AdminStatusTransactionError(
            "STATUS_MODERATION_RECORD_FAILED",
            500
        );
    }

    return createSuspensionResult(
        target.id,
        true
    );

}

// ========================================
// PUBLIC SUSPENSION SERVICE
// ========================================

async function suspendUser(pool, req, input) {

    const validated = validateSuspensionInput(input);

    let committedVersion;

    return runWithPostCommitInvalidation(

        () => runStatusTransaction(

            pool,

            req,

            validated.userId,

            async (connection, accounts) => {

                const result = await suspendLockedUser(
                    connection,
                    accounts,
                    validated
                );

                if (result.changed === true) {

                    const [rows] = await connection.execute(
                        "SELECT session_version FROM users " +
                        "WHERE id = ? LIMIT 1",
                        [validated.userId]
                    );

                    if (
                        rows.length !== 1 ||
                        !Number.isSafeInteger(
                            rows[0].session_version
                        ) ||
                        rows[0].session_version < 2 ||
                        rows[0].session_version > 4294967295
                    ) {
                        throw new AdminStatusTransactionError(
                            "STATUS_SESSION_VERSION_INVALID",
                            500
                        );
                    }

                    committedVersion =
                        rows[0].session_version;
                }

                return result;
            }
        ),

        () => committedVersion
    );
}

// ========================================
// EXPORTS
// ========================================

module.exports = {

    validateSuspensionInput,

    createSuspensionResult,

    suspendUser

};

// ========================================
// RESTORATION INPUT VALIDATION
// ========================================

function validateRestorationInput(input) {

    if (
        !input ||
        typeof input !== "object" ||
        Array.isArray(input)
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_INPUT",
            400
        );

    }

    const allowedFields = [
        "userId",
        "action",
        "reason",
        "confirm"
    ];

    const keys = Reflect.ownKeys(input);

    if (
        keys.length !== allowedFields.length ||
        keys.some(key => !allowedFields.includes(key)) ||
        !allowedFields.every(
            key => Object.hasOwn(input, key)
        )
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_INPUT",
            400
        );

    }

    if (
        !isValidStatusUserId(input.userId) ||
        input.action !== "restore" ||
        !isValidStatusReason("restore", input.reason) ||
        input.confirm !== true
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_INVALID_INPUT",
            400
        );

    }

    return Object.freeze({

        userId: input.userId,

        action: "restore",

        reason: input.reason,

        confirm: true

    });

}

// ========================================
// SAFE RESTORATION RESPONSE
// ========================================

function createRestorationResult(userId, changed) {

    if (
        !isValidStatusUserId(userId) ||
        typeof changed !== "boolean"
    ) {

        throw new TypeError(
            "Invalid restoration result"
        );

    }

    return {

        userId,

        action: "restore",

        previousStatus: changed
            ? "suspended"
            : "active",

        status: "active",

        changed

    };

}

// ========================================
// LOCKED RESTORATION OPERATION
// ========================================

async function restoreLockedUser(
    connection,
    accounts,
    input
) {

    const validated = validateRestorationInput(input);

    const target = accounts?.target;

    if (
        !target ||
        !isEligibleStatusTarget(target) ||
        target.id !== validated.userId
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_TARGET_UNAVAILABLE",
            404
        );

    }

    // Idempotent restoration.
    // Already active accounts are not updated.

    if (target.status === "active") {

        return createRestorationResult(
            target.id,
            false
        );

    }

    if (target.status !== "suspended") {

        throw new AdminStatusTransactionError(
            "STATUS_TRANSITION_DENIED",
            409
        );

    }

    const [result] = await connection.execute(

        "UPDATE users " +
        "SET status = ? " +
        "WHERE id = ? " +
        "AND email = ? " +
        "AND role = ? " +
        "AND status = ?",

        [

            "active",

            target.id,

            target.email,

            "user",

            "suspended"

        ]

    );

    if (
        !result ||
        result.affectedRows !== 1
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_UPDATE_CONFLICT",
            409
        );

    }

    // Verify updated database state.

    const [rows] = await connection.execute(

        "SELECT id, role, email, status " +
        "FROM users " +
        "WHERE id = ? LIMIT 1",

        [target.id]

    );

    if (
        !Array.isArray(rows) ||
        rows.length !== 1 ||
        !rows[0] ||
        rows[0].id !== target.id ||
        rows[0].role !== "user" ||
        rows[0].email !== target.email ||
        rows[0].status !== "active"
    ) {

        throw new AdminStatusTransactionError(
            "STATUS_VERIFICATION_FAILED",
            500
        );

    }

    const moderation = await recordModerationAction(
        connection,
        {
            admin: accounts.admin,
            target,
            action: "restore",
            reason: validated.reason,
            previousStatus: "suspended",
            newStatus: "active"
        }
    );

    if (moderation.recorded !== true) {
        throw new AdminStatusTransactionError(
            "STATUS_MODERATION_RECORD_FAILED",
            500
        );
    }

    return createRestorationResult(
        target.id,
        true
    );

}

// ========================================
// PUBLIC RESTORATION SERVICE
// ========================================

async function restoreUser(pool, req, input) {

    const validated = validateRestorationInput(input);

    return runStatusTransaction(

        pool,

        req,

        validated.userId,

        async (connection, accounts) => {

            return restoreLockedUser(

                connection,

                accounts,

                validated

            );

        }

    );

}

// ========================================
// RESTORATION EXPORTS
// ========================================

module.exports.validateRestorationInput =
    validateRestorationInput;

module.exports.createRestorationResult =
    createRestorationResult;

module.exports.restoreUser =
    restoreUser;