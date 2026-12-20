const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const env = require("../config/env");
const { queryOne, execute, withTransaction } = require("../config/database");
const { hashToken } = require("../middleware/auth");
const { logAudit } = require("./auditService");
const AppError = require("../utils/AppError");
const {
    normalizeEmail,
    validateEmail,
    validatePassword,
    validateName,
    validatePhone,
    validateAddress,
    validateConsentType,
    toSqliteUtc
} = require("../utils/validators");

function generateUserUid() {
    return `USR-${crypto.randomUUID().toUpperCase()}`;
}

function issueSessionToken(userUid) {
    const token = jwt.sign(
        { sub: userUid, jti: crypto.randomUUID() },
        env.JWT_SECRET,
        { algorithm: "HS256", expiresIn: env.JWT_EXPIRES_IN }
    );
    const decoded = jwt.decode(token);
    const expiresAtDate = new Date(decoded.exp * 1000);
    return {
        token,
        tokenHash: hashToken(token),
        expiresAtSql: toSqliteUtc(expiresAtDate),
        expiresAtMs: decoded.exp * 1000,
        maxAgeMs: Math.max(decoded.exp * 1000 - Date.now(), 0)
    };
}

function formatUserResponse(userRow, personalInfoRow) {
    return {
        user: {
            user_uid: userRow.user_uid,
            consent_type: userRow.consent_type,
            consent_updated_at: userRow.consent_updated_at,
            account_status: userRow.account_status,
            created_at: userRow.created_at
        },
        personal_information: personalInfoRow
            ? {
                  name: personalInfoRow.name,
                  email: personalInfoRow.email,
                  phone: personalInfoRow.phone || null,
                  address: personalInfoRow.address || null,
                  retention_status: personalInfoRow.retention_status,
                  updated_at: personalInfoRow.updated_at
              }
            : null
    };
}

async function registerUser(payload) {
    const name = payload?.name;
    const email = payload?.email;
    const password = payload?.password;
    const phone = payload?.phone;
    const address = payload?.address;
    const rawConsentType = payload?.consent_type;

    const fieldErrors = {};
    const nameErr = validateName(name);
    if (nameErr) fieldErrors.name = nameErr;

    const emailErr = validateEmail(email);
    if (emailErr) fieldErrors.email = emailErr;

    const passwordErr = validatePassword(password, { isLogin: false });
    if (passwordErr) fieldErrors.password = passwordErr;

    const consentErr = validateConsentType(rawConsentType);
    if (consentErr) fieldErrors.consent_type = consentErr;

    const consentType = consentErr ? null : rawConsentType.trim().toUpperCase();
    const phoneErr = validatePhone(phone, { required: false });
    if (phoneErr) fieldErrors.phone = phoneErr;

    const addressErr = validateAddress(address, { required: false });
    if (addressErr) fieldErrors.address = addressErr;

    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(
            "Please fix the highlighted fields.",
            400,
            "VALIDATION_ERROR",
            fieldErrors
        );
    }

    const normalizedEmail = normalizeEmail(email);
    const existing = queryOne(
        "SELECT id FROM personal_information WHERE email = ?",
        [normalizedEmail]
    );
    if (existing) {
        throw new AppError(
            "An account with this email already exists.",
            409,
            "EMAIL_EXISTS"
        );
    }

    const passwordHash = await bcrypt.hash(password, env.BCRYPT_ROUNDS);
    const userUid = generateUserUid();
    const nowUtc = toSqliteUtc(new Date());
    const session = issueSessionToken(userUid);

    const created = withTransaction((tx) => {
        const userInsert = tx.execute(
            `INSERT INTO users
                (user_uid, password_hash, consent_type, consent_updated_at, account_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?)`,
            [userUid, passwordHash, consentType, nowUtc, nowUtc, nowUtc]
        );
        const userId = userInsert.lastInsertRowid;

        tx.execute(
            `INSERT INTO personal_information
                (user_id, name, email, phone, address, retention_status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
            [
                userId,
                name.trim(),
                normalizedEmail,
                phone && phone.trim() ? phone.trim() : null,
                address && address.trim() ? address.trim() : null,
                nowUtc,
                nowUtc
            ]
        );

        tx.execute(
            `INSERT INTO sessions (user_id, token_hash, expires_at, created_at)
             VALUES (?, ?, ?, ?)`,
            [userId, session.tokenHash, session.expiresAtSql, nowUtc]
        );

        logAudit(
            {
                userUid,
                actor: "USER",
                action: "USER_REGISTERED",
                triggerReason: `CONSENT_${consentType}`,
                result: "SUCCESS"
            },
            tx
        );

        const userRow = tx.queryOne(
            `SELECT user_uid, consent_type, consent_updated_at, account_status, created_at
             FROM users WHERE id = ?`,
            [userId]
        );
        const personalInfoRow = tx.queryOne(
            `SELECT name, email, phone, address, retention_status, updated_at
             FROM personal_information WHERE user_id = ?`,
            [userId]
        );
        return { userRow, personalInfoRow };
    });

    return {
        data: formatUserResponse(created.userRow, created.personalInfoRow),
        session
    };
}

async function loginUser(payload) {
    const email = payload?.email;
    const password = payload?.password;

    const fieldErrors = {};
    const emailErr = validateEmail(email);
    if (emailErr) fieldErrors.email = emailErr;

    const passwordErr = validatePassword(password, { isLogin: true });
    if (passwordErr) fieldErrors.password = passwordErr;

    if (Object.keys(fieldErrors).length > 0) {
        throw new AppError(
            "Please provide a valid email and password.",
            400,
            "VALIDATION_ERROR",
            fieldErrors
        );
    }

    const normalizedEmail = normalizeEmail(email);
    const account = queryOne(
        `SELECT
            u.id,
            u.user_uid,
            u.password_hash,
            u.consent_type,
            u.consent_updated_at,
            u.account_status,
            u.created_at,
            pi.name,
            pi.email,
            pi.phone,
            pi.address,
            pi.retention_status,
            pi.updated_at AS pi_updated_at
         FROM personal_information pi
         INNER JOIN users u ON u.id = pi.user_id
         WHERE pi.email = ?`,
        [normalizedEmail]
    );

    if (!account || !account.password_hash) {
        throw new AppError(
            "Invalid email or password.",
            401,
            "INVALID_CREDENTIALS"
        );
    }

    if (account.account_status !== "ACTIVE") {
        throw new AppError(
            "This account is not active.",
            403,
            "ACCOUNT_INACTIVE"
        );
    }

    const passwordValid = await bcrypt.compare(password, account.password_hash);
    if (!passwordValid) {
        logAudit({
            userUid: account.user_uid,
            actor: "USER",
            action: "LOGIN_FAILED",
            triggerReason: "INVALID_CREDENTIALS",
            result: "DENIED"
        });
        throw new AppError(
            "Invalid email or password.",
            401,
            "INVALID_CREDENTIALS"
        );
    }

    const nowUtc = toSqliteUtc(new Date());
    const session = issueSessionToken(account.user_uid);

    withTransaction((tx) => {
        tx.execute(
            `INSERT INTO sessions (user_id, token_hash, expires_at, created_at)
             VALUES (?, ?, ?, ?)`,
            [account.id, session.tokenHash, session.expiresAtSql, nowUtc]
        );

        logAudit(
            {
                userUid: account.user_uid,
                actor: "USER",
                action: "USER_LOGGED_IN",
                triggerReason: "PASSWORD_AUTH",
                result: "SUCCESS"
            },
            tx
        );
    });

    const personalInfoRow = {
        name: account.name,
        email: account.email,
        phone: account.phone,
        address: account.address,
        retention_status: account.retention_status,
        updated_at: account.pi_updated_at
    };

    return {
        data: formatUserResponse(account, personalInfoRow),
        session
    };
}

function logoutSession({ tokenHash, userUid }) {
    if (!tokenHash) return;
    const nowUtc = toSqliteUtc(new Date());
    withTransaction((tx) => {
        tx.execute(
            `UPDATE sessions
             SET revoked_at = ?
             WHERE token_hash = ? AND revoked_at IS NULL`,
            [nowUtc, tokenHash]
        );
        if (userUid) {
            logAudit(
                {
                    userUid,
                    actor: "USER",
                    action: "USER_LOGGED_OUT",
                    triggerReason: "SESSION_REVOKED",
                    result: "SUCCESS"
                },
                tx
            );
        }
    });
}

function getCurrentUser(userId) {
    const userRow = queryOne(
        `SELECT user_uid, consent_type, consent_updated_at, account_status, created_at
         FROM users
         WHERE id = ?`,
        [userId]
    );

    if (!userRow) {
        throw new AppError("Account not found.", 404, "USER_NOT_FOUND");
    }

    const personalInfoRow = queryOne(
        `SELECT name, email, phone, address, retention_status, updated_at
         FROM personal_information
         WHERE user_id = ?`,
        [userId]
    );

    return formatUserResponse(userRow, personalInfoRow);
}

module.exports = {
    registerUser,
    loginUser,
    logoutSession,
    getCurrentUser
};
