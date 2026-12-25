const {
    isLocalSettingsEnvironment
} = require("./settingsHelpers");

const {
    isNotificationDemoAccount,
    isValidUserId
} = require("./notificationHelpers");

function hasDashboardAccess(req) {

    return (
        isLocalSettingsEnvironment() &&

        [
            "127.0.0.1",
            "::1",
            "::ffff:127.0.0.1"
        ].includes(req.socket?.remoteAddress) &&

        isValidUserId(Number(req.user?.id)) &&

        isNotificationDemoAccount(req.user)
    );
}

function preventDashboardCache(req, res, next) {

    res.setHeader(
        "Cache-Control",
        "no-store, private"
    );

    res.setHeader("Pragma", "no-cache");

    next();
}

function requireDashboardDemo(req, res, next) {

    if (!hasDashboardAccess(req)) {

        return res.status(403).json({
            success: false,
            message: "Dashboard access restricted"
        });
    }

    next();
}

function normalizeCount(value) {

    const count = Number(value);

    if (
        !Number.isSafeInteger(count) ||
        count < 0
    ) {
        throw new Error("Invalid dashboard count");
    }

    return count;
}

module.exports = {
    hasDashboardAccess,
    preventDashboardCache,
    requireDashboardDemo,
    normalizeCount
};