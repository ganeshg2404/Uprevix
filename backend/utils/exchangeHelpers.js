// Explicit fictional test account allowlist
const DEMO_ACCOUNTS = new Set([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);


// Restrict exchange APIs to local demo
function requireExchangeDemo(req, res, next) {

    const localAddresses = [
        "127.0.0.1",
        "::1",
        "::ffff:127.0.0.1"
    ];

    if (
        process.env.NODE_ENV !== "development" ||
        !localAddresses.includes(req.socket.remoteAddress)
    ) {
        return res.status(403).json({
            success: false,
            message: "Local demo access only"
        });
    }

    if (
        !req.user ||
        req.user.role !== "user" ||
        req.user.status !== "active" ||
        !DEMO_ACCOUNTS.has(req.user.email)
    ) {
        return res.status(403).json({
            success: false,
            message: "Demo account required"
        });
    }

    next();
}


// Prevent caching of private exchange data
function preventExchangeCache(req, res, next) {

    res.setHeader(
        "Cache-Control",
        "no-store"
    );

    next();
}


module.exports = {
    requireExchangeDemo,
    preventExchangeCache
};