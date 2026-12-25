const {
    isValidUserId,
    isNotificationDemoAccount
} = require("./notificationHelpers");

const {
    isLocalSettingsEnvironment
} = require("./settingsHelpers");

// ========================================
// BEGIN WRITE TRANSACTION
// ========================================

const beginWriteTransaction = async (connection) => {

    if (!isLocalSettingsEnvironment()) {
        throw new Error("Invalid transaction environment");
    }

    await connection.query(
        "SET TRANSACTION ISOLATION LEVEL READ COMMITTED"
    );

    await connection.beginTransaction();
};

// ========================================
// LOCK PARTICIPANTS IN ASCENDING ORDER
// ========================================

const lockParticipants = async (
    connection,
    firstId,
    secondId
) => {

    if (
        !isLocalSettingsEnvironment() ||
        !isValidUserId(firstId) ||
        !isValidUserId(secondId) ||
        firstId === secondId
    ) {
        throw new Error("Invalid participant IDs");
    }

    const ids = [
        firstId,
        secondId
    ].sort((a, b) => a - b);

    const participants = [];

    for (const id of ids) {

        const [rows] = await connection.execute(
            `SELECT id, name, email, role, status
             FROM users
             WHERE id = ?
             LIMIT 1
             FOR UPDATE`,
            [id]
        );

        if (rows.length === 1) {
            participants.push(rows[0]);
        }
    }

    return participants;
};

// ========================================
// VERIFY LOCKED DEMO PARTICIPANTS
// ========================================

const areLockedParticipantsEligible = (
    participants
) => {

    return (
        Array.isArray(participants) &&
        participants.length === 2 &&
        Number(participants[0].id) !==
            Number(participants[1].id) &&
        participants.every(isNotificationDemoAccount)
    );
};

// ========================================
// CHECK RETRYABLE DATABASE ERRORS
// ========================================

const isRetryableTransactionError = (error) => {

    return (
        error?.code === "ER_LOCK_DEADLOCK" ||
        error?.code === "ER_LOCK_WAIT_TIMEOUT"
    );
};

// ========================================
// MODULE EXPORTS
// ========================================

module.exports = {
    beginWriteTransaction,
    lockParticipants,
    areLockedParticipantsEligible,
    isRetryableTransactionError
};