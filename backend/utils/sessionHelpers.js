
const DEMO_ACCOUNTS = new Set([
    "test@example.com",
    "partner-a@example.com",
    "partner-b@example.com",
    "partner-c@example.com",
    "partner-d@example.com"
]);

const LOCAL_ADDRESSES = new Set([
    "127.0.0.1",
    "::1",
    "::ffff:127.0.0.1"
]);

// Restrict session APIs to local fictional demo
const requireSessionDemo = (req, res, next) => {

    const isDevelopment =
        process.env.NODE_ENV === "development";

    const isLocalRequest =
        LOCAL_ADDRESSES.has(
            req.socket.remoteAddress
        );

    const isDemoAccount =
        req.user &&
        req.user.role === "user" &&
        req.user.status === "active" &&
        DEMO_ACCOUNTS.has(req.user.email);

    if (
        !isDevelopment ||
        !isLocalRequest ||
        !isDemoAccount
    ) {
        return res.status(403).json({
            success: false,
            message: "Local session demo access only"
        });
    }

    next();
};

// Prevent caching of private session information
const preventSessionCache = (req, res, next) => {

    res.set({
        "Cache-Control": "no-store, private",
        "Pragma": "no-cache",
        "Expires": "0"
    });

    next();
};

module.exports = {
    requireSessionDemo,
    preventSessionCache
};
