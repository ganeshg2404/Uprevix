"use strict";

const socketsByUser = new Map();

function validNumber(value) {

    return Number.isSafeInteger(value) &&
        value >= 1 &&
        value <= 4294967295;
}

function registerSessionSocket(userId, version, socket) {

    if (
        !validNumber(userId) ||
        !validNumber(version) ||
        !socket ||
        typeof socket.disconnect !== "function" ||
        typeof socket.once !== "function"
    ) {
        throw new TypeError("Invalid socket session");
    }

    if (!socketsByUser.has(userId)) {

        socketsByUser.set(userId, new Map());
    }

    const entries = socketsByUser.get(userId);

    entries.set(socket, version);

    socket.once("disconnect", () => {

        entries.delete(socket);

        if (
            entries.size === 0 &&
            socketsByUser.get(userId) === entries
        ) {
            socketsByUser.delete(userId);
        }
    });
}

function disconnectStaleSessions(userId, currentVersion) {

    if (
        !validNumber(userId) ||
        !validNumber(currentVersion)
    ) {
        throw new TypeError("Invalid session identity");
    }

    const entries = socketsByUser.get(userId);

    if (!entries) {
        return 0;
    }

    let disconnected = 0;

    for (const [socket, version] of [...entries]) {

        if (version >= currentVersion) {
            continue;
        }

        try {

            socket.disconnect(true);

            disconnected++;

        } catch (error) {

            // Periodic database revalidation
            // remains available as fallback.

            console.error(
                "Socket invalidation deferred"
            );
        }
    }

    return disconnected;
}

async function runWithPostCommitInvalidation(
    transaction,
    getCommittedVersion,
    invalidate = disconnectStaleSessions
) {

    const result = await transaction();

    if (
        result?.action === "suspend" &&
        result.changed === true
    ) {

        try {

            const version = getCommittedVersion();

            if (!validNumber(version)) {
                throw new Error("Invalid committed version");
            }

            invalidate(result.userId, version);

        } catch (error) {

            // A completed database transaction must
            // not be reported as a failed suspension
            // because socket cleanup failed.

            console.error(
                "Post-commit socket invalidation deferred"
            );
        }
    }

    return result;
}

module.exports = {
    registerSessionSocket,
    disconnectStaleSessions,
    runWithPostCommitInvalidation
};