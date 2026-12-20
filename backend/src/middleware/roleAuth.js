const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { parseCookies } = require("./security");
const AppError = require("../utils/AppError");

function safeKeyEquals(provided, expected) {
    if (typeof provided !== "string" || typeof expected !== "string") {
        return false;
    }
    const providedHash = crypto.createHash("sha256").update(provided).digest();
    const expectedHash = crypto.createHash("sha256").update(expected).digest();
    return crypto.timingSafeEqual(providedHash, expectedHash);
}

function issueRoleToken(role) {
    const token = jwt.sign(
        { role, jti: crypto.randomUUID() },
        env.JWT_SECRET,
        { algorithm: "HS256", expiresIn: env.ROLE_JWT_EXPIRES_IN }
    );
    const decoded = jwt.decode(token);
    return {
        token,
        maxAgeMs: Math.max(decoded.exp * 1000 - Date.now(), 0)
    };
}

function getRoleCookieOptions(maxAgeMs) {
    return {
        httpOnly: true,
        sameSite: "lax",
        secure: env.IS_PRODUCTION,
        path: "/",
        maxAge: maxAgeMs
    };
}

function verifyRoleCookie(req, cookieName, expectedRole) {
    const cookies = parseCookies(req.headers.cookie);
    const token = cookies[cookieName];
    if (!token) return false;
    try {
        const payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
        return payload && payload.role === expectedRole;
    } catch {
        return false;
    }
}

function requireAdmin(req, res, next) {
    const headerKey = req.headers["x-admin-key"];
    if (headerKey && safeKeyEquals(String(headerKey), env.ADMIN_ACCESS_KEY)) {
        req.role = "ADMIN";
        return next();
    }

    if (verifyRoleCookie(req, env.ADMIN_COOKIE_NAME, "ADMIN")) {
        req.role = "ADMIN";
        return next();
    }

    return next(
        new AppError("Admin authorization required.", 401, "ADMIN_AUTH_REQUIRED")
    );
}

function requireAuditor(req, res, next) {
    const headerKey = req.headers["x-auditor-key"];
    if (headerKey && safeKeyEquals(String(headerKey), env.AUDITOR_ACCESS_KEY)) {
        req.role = "AUDITOR";
        return next();
    }

    if (verifyRoleCookie(req, env.AUDITOR_COOKIE_NAME, "AUDITOR")) {
        req.role = "AUDITOR";
        return next();
    }

    return next(
        new AppError("Auditor authorization required.", 401, "AUDITOR_AUTH_REQUIRED")
    );
}

module.exports = {
    safeKeyEquals,
    issueRoleToken,
    getRoleCookieOptions,
    requireAdmin,
    requireAuditor
};
