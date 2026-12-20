const initSqlJs = require("sql.js");
const path = require("path");
const fs = require("fs");
const env = require("./env");
const { runMigrations, seedDatabase } = require("./migrate");

let db = null;
let inTransaction = false;

/**
 * Initialize SQLite (sql.js), load existing database file if present,
 * run safe non-destructive migrations, seed initial products if empty,
 * and persist changes atomically.
 */
async function connectDatabase() {
    const SQL = await initSqlJs();

    fs.mkdirSync(path.dirname(env.DB_PATH), { recursive: true });

    if (fs.existsSync(env.DB_PATH)) {
        const fileBuffer = fs.readFileSync(env.DB_PATH);
        db = new SQL.Database(fileBuffer);
    } else {
        db = new SQL.Database();
    }

    db.run("PRAGMA foreign_keys = ON;");

    runMigrations(db, {
        dbPath: env.DB_PATH,
        schemaPath: env.SCHEMA_PATH,
        backupDir: env.BACKUP_DIR,
        saveDatabase
    });

    seedDatabase(db, {
        seedPath: env.SEED_PATH,
        saveDatabase
    });

    // Re-ensure foreign keys remain active after migrations
    db.run("PRAGMA foreign_keys = ON;");
    saveDatabase();

    console.log("Consent Paradox database connected and ready.");
    return db;
}

function getDb() {
    if (!db) {
        throw new Error("Database is not initialized");
    }
    return db;
}

/**
 * Persist the in-memory sql.js database to disk atomically using
 * a temporary file + rename so crashes never corrupt the database file.
 */
function saveDatabase() {
    if (!db) {
        throw new Error("Database is not initialized");
    }

    fs.mkdirSync(path.dirname(env.DB_PATH), { recursive: true });

    const data = db.export();
    const buffer = Buffer.from(data);
    const tmpPath = `${env.DB_PATH}.tmp`;

    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, env.DB_PATH);
}

/**
 * Run a parameterized SELECT returning all matching rows as plain objects.
 */
function queryAll(sql, params = []) {
    const database = getDb();
    const stmt = database.prepare(sql);
    try {
        stmt.bind(params);
        const rows = [];
        while (stmt.step()) {
            rows.push(stmt.getAsObject());
        }
        return rows;
    } finally {
        stmt.free();
    }
}

/**
 * Run a parameterized SELECT returning the first matching row or null.
 */
function queryOne(sql, params = []) {
    const rows = queryAll(sql, params);
    return rows.length > 0 ? rows[0] : null;
}

/**
 * Run a parameterized write query (INSERT/UPDATE/DELETE).
 * Persists to disk immediately unless inside an active transaction
 * or explicitly opted out via { persist: false }.
 */
function execute(sql, params = [], options = { persist: true }) {
    const database = getDb();
    const stmt = database.prepare(sql);
    try {
        stmt.run(params);
    } finally {
        stmt.free();
    }

    const changes = database.getRowsModified();
    const lastIdRow = queryOne("SELECT last_insert_rowid() AS id");
    const lastInsertRowid = lastIdRow ? Number(lastIdRow.id) : null;

    if (options.persist && !inTransaction) {
        saveDatabase();
    }

    return { changes, lastInsertRowid };
}

/**
 * Execute multiple operations inside an atomic SQLite transaction.
 * Calls saveDatabase() once after COMMIT succeeds. Rolls back cleanly on error.
 */
function withTransaction(workFn) {
    const database = getDb();
    if (inTransaction) {
        return workFn({ queryAll, queryOne, execute });
    }

    inTransaction = true;
    database.run("BEGIN TRANSACTION;");
    try {
        const result = workFn({
            queryAll,
            queryOne,
            execute: (sql, params = []) => execute(sql, params, { persist: false })
        });
        database.run("COMMIT;");
        inTransaction = false;
        saveDatabase();
        return result;
    } catch (error) {
        try {
            database.run("ROLLBACK;");
        } catch (rollbackError) {
            // Preserve original error
        }
        inTransaction = false;
        throw error;
    }
}

module.exports = connectDatabase;
module.exports.getDb = getDb;
module.exports.saveDatabase = saveDatabase;
module.exports.queryAll = queryAll;
module.exports.queryOne = queryOne;
module.exports.execute = execute;
module.exports.withTransaction = withTransaction;
