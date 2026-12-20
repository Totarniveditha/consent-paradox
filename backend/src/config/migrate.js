const fs = require("fs");
const path = require("path");

function tableExists(db, tableName) {
    const stmt = db.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
    );
    try {
        stmt.bind([tableName]);
        return stmt.step();
    } finally {
        stmt.free();
    }
}

function getTableColumns(db, tableName) {
    if (!tableExists(db, tableName)) return [];
    const stmt = db.prepare(`PRAGMA table_info("${tableName}")`);
    try {
        const columns = [];
        while (stmt.step()) {
            columns.push(stmt.getAsObject().name);
        }
        return columns;
    } finally {
        stmt.free();
    }
}

function hasColumn(db, tableName, columnName) {
    return getTableColumns(db, tableName).includes(columnName);
}

function getScalar(db, sql, params = []) {
    const stmt = db.prepare(sql);
    try {
        stmt.bind(params);
        if (stmt.step()) {
            const row = stmt.get();
            return row[0];
        }
        return null;
    } finally {
        stmt.free();
    }
}

function createBackupIfExists(dbPath, backupDir) {
    if (!fs.existsSync(dbPath)) return null;
    fs.mkdirSync(backupDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupPath = path.join(backupDir, `consent-paradox-pre-migration-${stamp}.db`);
    fs.copyFileSync(dbPath, backupPath);
    return backupPath;
}

function ensureMigrationsTable(db) {
    db.run(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );
    `);
}

function isMigrationApplied(db, version) {
    const count = getScalar(
        db,
        "SELECT COUNT(*) FROM schema_migrations WHERE version = ?",
        [version]
    );
    return Number(count) > 0;
}

function recordMigration(db, version, name) {
    const stmt = db.prepare(
        "INSERT INTO schema_migrations (version, name) VALUES (?, ?)"
    );
    try {
        stmt.run([version, name]);
    } finally {
        stmt.free();
    }
}

function ensureIndexes(db) {
    const indexStatements = [
        "CREATE INDEX IF NOT EXISTS idx_users_uid ON users(user_uid);",
        "CREATE INDEX IF NOT EXISTS idx_personal_info_user ON personal_information(user_id);",
        "CREATE INDEX IF NOT EXISTS idx_personal_info_email ON personal_information(email);",
        "CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);",
        "CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);",
        "CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);",
        "CREATE INDEX IF NOT EXISTS idx_orders_user_status ON orders(user_id, status);",
        "CREATE INDEX IF NOT EXISTS idx_order_delivery_order ON order_delivery_info(order_id);",
        "CREATE INDEX IF NOT EXISTS idx_order_delivery_user ON order_delivery_info(user_id);",
        "CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);",
        "CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);",
        "CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);",
        "CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);",
        "CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_uid);"
    ];
    if (tableExists(db, "deletion_requests")) {
        indexStatements.push(
            "CREATE INDEX IF NOT EXISTS idx_deletion_requests_user ON deletion_requests(user_id);",
            "CREATE INDEX IF NOT EXISTS idx_deletion_requests_user_uid ON deletion_requests(user_uid);",
            "CREATE INDEX IF NOT EXISTS idx_deletion_requests_status ON deletion_requests(status);"
        );
    }
    for (const stmt of indexStatements) {
        db.run(stmt);
    }
}

function ensurePersonalInfoTable(db) {
    db.run(`
        CREATE TABLE IF NOT EXISTS personal_information (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER UNIQUE NOT NULL,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            phone TEXT,
            address TEXT,
            retention_status TEXT NOT NULL DEFAULT 'ACTIVE'
                CHECK (retention_status IN ('ACTIVE', 'REQUIRED_FOR_DELIVERY', 'ELIGIBLE_FOR_DELETION', 'DELETED')),
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
    `);
}

function ensureOrderDeliveryTable(db) {
    db.run(`
        CREATE TABLE IF NOT EXISTS order_delivery_info (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            order_id INTEGER UNIQUE NOT NULL,
            user_id INTEGER NOT NULL,
            recipient_name TEXT NOT NULL,
            phone TEXT NOT NULL,
            delivery_address TEXT NOT NULL,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
        );
    `);
}

function ensureDeletionRequestsTable(db) {
    db.run(`
        CREATE TABLE IF NOT EXISTS deletion_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            request_uid TEXT UNIQUE NOT NULL,
            user_id INTEGER NOT NULL,
            user_uid TEXT NOT NULL,
            trigger_type TEXT NOT NULL
                CHECK (trigger_type IN ('AUTOMATIC_ONCE', 'USER_REQUESTED')),
            status TEXT NOT NULL DEFAULT 'PENDING'
                CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
            personal_info_deleted INTEGER NOT NULL DEFAULT 0,
            delivery_info_deleted INTEGER NOT NULL DEFAULT 0,
            sessions_revoked INTEGER NOT NULL DEFAULT 0,
            orders_preserved INTEGER NOT NULL DEFAULT 0,
            order_items_preserved INTEGER NOT NULL DEFAULT 0,
            failure_reason TEXT,
            requested_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            completed_at DATETIME,
            FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
        );
    `);
}

const MIGRATIONS = [
    {
        version: "001",
        name: "separate_personal_information_from_users",
        up(db) {
            ensurePersonalInfoTable(db);

            const legacyColumns = ["name", "email", "phone"];
            const userCols = getTableColumns(db, "users");
            const hasLegacyPii = legacyColumns.some((col) => userCols.includes(col));

            if (!hasLegacyPii) {
                return;
            }

            const hasOrdersDelivery = hasColumn(db, "orders", "delivery_address");

            // Migrate existing PII rows out of users into personal_information
            const nameExpr = userCols.includes("name")
                ? "COALESCE(NULLIF(TRIM(u.name), ''), 'Account Holder')"
                : "'Account Holder'";
            const emailExpr = userCols.includes("email")
                ? "u.email"
                : "NULL";
            const phoneExpr = userCols.includes("phone") ? "u.phone" : "NULL";
            const addressExpr = hasOrdersDelivery
                ? "(SELECT o.delivery_address FROM orders o WHERE o.user_id = u.id AND o.delivery_address IS NOT NULL AND TRIM(o.delivery_address) != '' ORDER BY o.created_at DESC, o.id DESC LIMIT 1)"
                : "NULL";

            if (userCols.includes("email")) {
                const nullEmailCount = Number(
                    getScalar(db, "SELECT COUNT(*) FROM users WHERE email IS NULL OR TRIM(email) = ''")
                );
                if (nullEmailCount > 0) {
                    throw new Error(
                        `Cannot safely migrate ${nullEmailCount} legacy user row(s) with missing email.`
                    );
                }
            }

            db.run(`
                INSERT OR IGNORE INTO personal_information
                    (user_id, name, email, phone, address, retention_status, created_at, updated_at)
                SELECT
                    u.id,
                    ${nameExpr},
                    LOWER(TRIM(${emailExpr})),
                    ${phoneExpr},
                    ${addressExpr},
                    'ACTIVE',
                    COALESCE(u.created_at, CURRENT_TIMESTAMP),
                    COALESCE(u.created_at, CURRENT_TIMESTAMP)
                FROM users u;
            `);

            // Rebuild users without personal information columns, preserving IDs
            db.run(`
                CREATE TABLE users_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_uid TEXT UNIQUE NOT NULL,
                    password_hash TEXT NOT NULL,
                    consent_type TEXT NOT NULL
                        CHECK (consent_type IN ('ONCE', 'STORE', 'NO')),
                    consent_updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    account_status TEXT NOT NULL DEFAULT 'ACTIVE'
                        CHECK (account_status IN ('ACTIVE', 'DELETION_PENDING', 'DELETED')),
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    deleted_at DATETIME
                );
            `);

            const passwordExpr = userCols.includes("password_hash")
                ? "COALESCE(password_hash, '')"
                : "''";

            db.run(`
                INSERT INTO users_new
                    (id, user_uid, password_hash, consent_type, consent_updated_at, account_status, created_at, updated_at, deleted_at)
                SELECT
                    id,
                    user_uid,
                    ${passwordExpr},
                    consent_type,
                    COALESCE(created_at, CURRENT_TIMESTAMP),
                    COALESCE(account_status, 'ACTIVE'),
                    COALESCE(created_at, CURRENT_TIMESTAMP),
                    COALESCE(created_at, CURRENT_TIMESTAMP),
                    deleted_at
                FROM users;
            `);

            db.run("DROP TABLE users;");
            db.run("ALTER TABLE users_new RENAME TO users;");
        }
    },
    {
        version: "002",
        name: "separate_order_delivery_info",
        up(db) {
            ensureOrderDeliveryTable(db);

            if (!hasColumn(db, "orders", "delivery_address")) {
                return;
            }

            // Preserve any existing delivery addresses in order_delivery_info
            db.run(`
                INSERT OR IGNORE INTO order_delivery_info
                    (order_id, user_id, recipient_name, phone, delivery_address, created_at)
                SELECT
                    o.id,
                    o.user_id,
                    COALESCE(NULLIF(TRIM(pi.name), ''), 'Recipient'),
                    COALESCE(NULLIF(TRIM(pi.phone), ''), ''),
                    o.delivery_address,
                    COALESCE(o.created_at, CURRENT_TIMESTAMP)
                FROM orders o
                LEFT JOIN personal_information pi ON pi.user_id = o.user_id
                WHERE o.delivery_address IS NOT NULL AND TRIM(o.delivery_address) != '';
            `);

            // Rebuild orders without delivery_address, preserving IDs & history
            db.run(`
                CREATE TABLE orders_new (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_uid TEXT UNIQUE NOT NULL,
                    user_id INTEGER NOT NULL,
                    total_amount REAL NOT NULL CHECK (total_amount >= 0),
                    status TEXT NOT NULL DEFAULT 'PLACED'
                        CHECK (status IN ('PLACED', 'PROCESSING', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                    delivered_at DATETIME,
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT
                );
            `);

            db.run(`
                INSERT INTO orders_new
                    (id, order_uid, user_id, total_amount, status, created_at, updated_at, delivered_at)
                SELECT
                    id,
                    order_uid,
                    user_id,
                    total_amount,
                    COALESCE(status, 'PLACED'),
                    COALESCE(created_at, CURRENT_TIMESTAMP),
                    COALESCE(created_at, CURRENT_TIMESTAMP),
                    delivered_at
                FROM orders;
            `);

            db.run("DROP TABLE orders;");
            db.run("ALTER TABLE orders_new RENAME TO orders;");
        }
    },
    {
        version: "003",
        name: "add_tracking_columns_and_indexes",
        up(db) {
            if (!hasColumn(db, "users", "consent_updated_at")) {
                db.run("ALTER TABLE users ADD COLUMN consent_updated_at DATETIME;");
                db.run("UPDATE users SET consent_updated_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE consent_updated_at IS NULL;");
            }
            if (!hasColumn(db, "users", "updated_at")) {
                db.run("ALTER TABLE users ADD COLUMN updated_at DATETIME;");
                db.run("UPDATE users SET updated_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE updated_at IS NULL;");
            }
            if (!hasColumn(db, "personal_information", "retention_status")) {
                db.run("ALTER TABLE personal_information ADD COLUMN retention_status TEXT NOT NULL DEFAULT 'ACTIVE';");
            }
            if (!hasColumn(db, "personal_information", "updated_at")) {
                db.run("ALTER TABLE personal_information ADD COLUMN updated_at DATETIME;");
                db.run("UPDATE personal_information SET updated_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE updated_at IS NULL;");
            }
            if (!hasColumn(db, "products", "category")) {
                db.run("ALTER TABLE products ADD COLUMN category TEXT NOT NULL DEFAULT 'General';");
            }
            if (!hasColumn(db, "orders", "updated_at")) {
                db.run("ALTER TABLE orders ADD COLUMN updated_at DATETIME;");
                db.run("UPDATE orders SET updated_at = COALESCE(created_at, CURRENT_TIMESTAMP) WHERE updated_at IS NULL;");
            }
            if (!hasColumn(db, "sessions", "revoked_at")) {
                db.run("ALTER TABLE sessions ADD COLUMN revoked_at DATETIME;");
            }

            ensureIndexes(db);
        }
    },
    {
        version: "004",
        name: "create_deletion_requests_table",
        up(db) {
            ensureDeletionRequestsTable(db);
            ensureIndexes(db);
        }
    }
];

function runMigrations(db, { dbPath, schemaPath, backupDir }) {
    const existingTables = Number(
        getScalar(
            db,
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'"
        )
    );

    // Brand-new empty database: apply canonical schema.sql directly
    if (existingTables === 0) {
        const schemaSql = fs.readFileSync(schemaPath, "utf8");
        db.run(schemaSql);
        for (const migration of MIGRATIONS) {
            recordMigration(db, migration.version, migration.name);
        }
        console.log("[migrate] Initialized fresh database from schema.sql");
        return;
    }

    ensureMigrationsTable(db);

    // Ensure any completely new tables exist without altering existing ones
    ensurePersonalInfoTable(db);
    ensureOrderDeliveryTable(db);

    const pending = MIGRATIONS.filter((m) => !isMigrationApplied(db, m.version));
    if (pending.length === 0) {
        ensureIndexes(db);
        return;
    }

    const backupPath = createBackupIfExists(dbPath, backupDir);
    if (backupPath) {
        console.log(`[migrate] Created safety backup at ${backupPath}`);
    }

    // Disable foreign keys while rebuilding tables safely
    db.run("PRAGMA foreign_keys = OFF;");
    db.run("BEGIN TRANSACTION;");

    try {
        for (const migration of pending) {
            migration.up(db);
            recordMigration(db, migration.version, migration.name);
            console.log(`[migrate] Applied ${migration.version}_${migration.name}`);
        }

        ensureIndexes(db);

        // Verify relational integrity before committing
        const fkErrors = db.exec("PRAGMA foreign_key_check;");
        if (fkErrors.length > 0 && fkErrors[0].values.length > 0) {
            throw new Error(
                `Foreign key check failed after migration (${fkErrors[0].values.length} issue(s)).`
            );
        }

        db.run("COMMIT;");
    } catch (error) {
        try {
            db.run("ROLLBACK;");
        } catch (rollbackError) {
            // Preserve original error
        }
        db.run("PRAGMA foreign_keys = ON;");
        throw error;
    }

    db.run("PRAGMA foreign_keys = ON;");
}

function seedDatabase(db, { seedPath, saveDatabase }) {
    if (!fs.existsSync(seedPath)) return;

    const productCount = Number(getScalar(db, "SELECT COUNT(*) FROM products"));
    if (productCount > 0) {
        return;
    }

    const seedSql = fs.readFileSync(seedPath, "utf8").trim();
    if (!seedSql) return;

    db.run("BEGIN TRANSACTION;");
    try {
        db.run(seedSql);
        db.run("COMMIT;");
        saveDatabase();
        const seededCount = Number(getScalar(db, "SELECT COUNT(*) FROM products"));
        console.log(`[seed] Seeded ${seededCount} sample products.`);
    } catch (error) {
        try {
            db.run("ROLLBACK;");
        } catch (rollbackError) {
            // Preserve original error
        }
        throw error;
    }
}

module.exports = {
    runMigrations,
    seedDatabase
};
