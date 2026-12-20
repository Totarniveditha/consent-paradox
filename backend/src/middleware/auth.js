const crypto = require("crypto");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { queryOne } = require("../config/database");
const { parseCookies } = require("./security");
const AppError = require("../utils/AppError");

function hashToken(token) {
    return crypto.createHash("sha256").update(token).digest("hex");
}

function extractSessionToken(req) {
    const cookies = parseCookies(req.headers.cookie);
    const cookieToken = cookies[env.SESSION_COOKIE_NAME];
    if (cookieToken && typeof cookieToken === "string" && cookieToken.trim().length > 0) {
        return cookieToken.trim();
    }
    return null;
}

/**
 * Strict JWT + server-side session authentication middleware.
 * Tokens are accepted strictly via HttpOnly cookie and validated against the
 * sessions table (checking revocation and expiration).
 */
function requireAuth(req, res, next) {
    const token = extractSessionToken(req);
    if (!token) {
        return next(new AppError("Authentication required.", 401, "AUTH_REQUIRED"));
    }

    let payload;
    try {
        payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
    } catch {
        return next(new AppError("Session is invalid or expired.", 401, "INVALID_SESSION"));
    }

    if (!payload || typeof payload.sub !== "string") {
        return next(new AppError("Session is invalid.", 401, "INVALID_SESSION"));
    }

    const tokenHash = hashToken(token);
    const sessionRow = queryOne(
        `SELECT
            s.id AS session_id,
            s.user_id,
            s.expires_at,
            s.revoked_at,
            u.user_uid,
            u.consent_type,
            u.consent_updated_at,
            u.account_status
         FROM sessions s
         INNER JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ?
           AND u.user_uid = ?
           AND s.revoked_at IS NULL
           AND s.expires_at > datetime('now')`,
        [tokenHash, payload.sub]
    );

    if (!sessionRow) {
        return next(new AppError("Session has expired or been revoked.", 401, "SESSION_REVOKED"));
    }

    if (sessionRow.account_status !== "ACTIVE") {
        return next(new AppError("Account is not active.", 403, "ACCOUNT_INACTIVE"));
    }

    req.user = {
        id: sessionRow.user_id,
        userUid: sessionRow.user_uid,
        consentType: sessionRow.consent_type,
        consentUpdatedAt: sessionRow.consent_updated_at,
        accountStatus: sessionRow.account_status
    };
    req.sessionTokenHash = tokenHash;

    return next();
}

module.exports = {
    hashToken,
    extractSessionToken,
    requireAuth
};
