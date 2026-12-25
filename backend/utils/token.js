const jwt = require("jsonwebtoken");

const COOKIE_NAME = "uprevix_token";

const secret = process.env.JWT_SECRET;

if (!secret || secret.length < 64) {
    throw new Error("JWT_SECRET is missing or too short");
}

// ========================================
// GENERATE TOKEN
// ========================================

function isValidSessionVersion(value) {
    return Number.isSafeInteger(value) &&
        value >= 1 &&
        value <= 4294967295;
}

function generateToken(userId, sessionVersion) {

    if (!Number.isSafeInteger(userId) ||
        userId < 1 ||
        userId > 4294967295 ||
        !isValidSessionVersion(sessionVersion)) {
        throw new TypeError("Invalid session identity");
    }

    return jwt.sign(
        { sv: sessionVersion },
        secret,
        {
            subject: String(userId),
            expiresIn: process.env.JWT_EXPIRES_IN || "1h",
            algorithm: "HS256",
            issuer: "uprevix",
            audience: "uprevix-web"
        }
    );

}

// ========================================
// VERIFY TOKEN
// ========================================

function verifyToken(token) {

    const decoded = jwt.verify(token, secret, {

        algorithms: ["HS256"],
        issuer: "uprevix",
        audience: "uprevix-web"

    });

    if (!decoded ||
        typeof decoded !== "object" ||
        typeof decoded.sub !== "string" ||
        !/^[1-9][0-9]*$/.test(decoded.sub) ||
        !Number.isSafeInteger(Number(decoded.sub)) ||
        Number(decoded.sub) > 4294967295 ||
        !Number.isSafeInteger(decoded.exp) ||
        !isValidSessionVersion(decoded.sv)) {
        throw new Error("Invalid session claims");
    }

    return decoded;

}

// ========================================
// COOKIE CONFIGURATION
// ========================================

const cookieOptions = {

    httpOnly: true,

    secure: process.env.NODE_ENV === "production",

    sameSite: "strict",

    path: "/"

};

// ========================================
// SET AUTH COOKIE
// ========================================

function setAuthCookie(res, token) {

    res.cookie(COOKIE_NAME, token, {

        ...cookieOptions,

        maxAge: 60 * 60 * 1000

    });

}

// ========================================
// CLEAR AUTH COOKIE
// ========================================

function clearAuthCookie(res) {

    res.clearCookie(COOKIE_NAME, cookieOptions);

}

module.exports = {

    COOKIE_NAME,
    generateToken,
    verifyToken,
    setAuthCookie,
    clearAuthCookie

};