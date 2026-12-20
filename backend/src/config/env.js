const crypto = require("crypto");
const path = require("path");
const fs = require("fs");
const dotenv = require("dotenv");

// Load backend/.env first if present, then project-root .env as fallback
const backendEnvPath = path.resolve(__dirname, "../../.env");
const rootEnvPath = path.resolve(__dirname, "../../../.env");

if (fs.existsSync(backendEnvPath)) {
    dotenv.config({ path: backendEnvPath });
} else if (fs.existsSync(rootEnvPath)) {
    dotenv.config({ path: rootEnvPath });
}

const NODE_ENV = process.env.NODE_ENV || "development";
const PORT = Number.parseInt(process.env.PORT, 10) || 5000;
const BCRYPT_ROUNDS = Number.parseInt(process.env.BCRYPT_ROUNDS, 10) || 10;
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || "24h";
const SESSION_COOKIE_NAME = process.env.SESSION_COOKIE_NAME || "cp_session";
const ADMIN_COOKIE_NAME = process.env.ADMIN_COOKIE_NAME || "cp_admin_session";
const AUDITOR_COOKIE_NAME = process.env.AUDITOR_COOKIE_NAME || "cp_auditor_session";
const ROLE_JWT_EXPIRES_IN = process.env.ROLE_JWT_EXPIRES_IN || "4h";

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET || JWT_SECRET.trim().length < 16) {
    if (NODE_ENV === "production") {
        throw new Error(
            "JWT_SECRET environment variable (min 16 characters) is required in production."
        );
    }
    // Generate a strong ephemeral secret in development rather than hardcoding a weak value
    JWT_SECRET = crypto.randomBytes(48).toString("hex");
    console.warn(
        "[config] JWT_SECRET not set. Generated an ephemeral secret for this session. " +
        "Set JWT_SECRET in backend/.env to keep sessions valid across restarts."
    );
}

let ADMIN_ACCESS_KEY = process.env.ADMIN_ACCESS_KEY;
if (!ADMIN_ACCESS_KEY || ADMIN_ACCESS_KEY.trim().length < 12) {
    if (NODE_ENV === "production") {
        throw new Error(
            "ADMIN_ACCESS_KEY environment variable (min 12 characters) is required in production."
        );
    }
    ADMIN_ACCESS_KEY = crypto.randomBytes(18).toString("hex");
    if (NODE_ENV !== "test") {
        console.warn(
            `[config] ADMIN_ACCESS_KEY not set. Ephemeral dev key: ${ADMIN_ACCESS_KEY}`
        );
    }
}

let AUDITOR_ACCESS_KEY = process.env.AUDITOR_ACCESS_KEY;
if (!AUDITOR_ACCESS_KEY || AUDITOR_ACCESS_KEY.trim().length < 12) {
    if (NODE_ENV === "production") {
        throw new Error(
            "AUDITOR_ACCESS_KEY environment variable (min 12 characters) is required in production."
        );
    }
    AUDITOR_ACCESS_KEY = crypto.randomBytes(18).toString("hex");
    if (NODE_ENV !== "test") {
        console.warn(
            `[config] AUDITOR_ACCESS_KEY not set. Ephemeral dev key: ${AUDITOR_ACCESS_KEY}`
        );
    }
}

const DB_PATH = process.env.DB_PATH
    ? path.resolve(process.env.DB_PATH)
    : path.resolve(__dirname, "../../../database/consent-paradox.db");

const SCHEMA_PATH = path.resolve(__dirname, "../../../database/schema.sql");
const SEED_PATH = path.resolve(__dirname, "../../../database/seed.sql");
const BACKUP_DIR = path.resolve(path.dirname(DB_PATH), "backups");
const FRONTEND_DIR = path.resolve(__dirname, "../../../frontend");

const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || `http://localhost:${PORT}`;

module.exports = {
    NODE_ENV,
    IS_PRODUCTION: NODE_ENV === "production",
    PORT,
    BCRYPT_ROUNDS,
    JWT_SECRET,
    JWT_EXPIRES_IN,
    SESSION_COOKIE_NAME,
    ADMIN_COOKIE_NAME,
    AUDITOR_COOKIE_NAME,
    ROLE_JWT_EXPIRES_IN,
    ADMIN_ACCESS_KEY,
    AUDITOR_ACCESS_KEY,
    DB_PATH,
    SCHEMA_PATH,
    SEED_PATH,
    BACKUP_DIR,
    FRONTEND_DIR,
    FRONTEND_ORIGIN
};
