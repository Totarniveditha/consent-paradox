-- Consent Paradox — Canonical Database Schema
-- Design principle: Separate pseudonymous account identity & order records
-- from removable personal information (PII) and per-order delivery snapshots.

PRAGMA foreign_keys = ON;

-- SCHEMA MIGRATIONS: Tracks applied non-destructive migrations
CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- USERS: Pseudonymous account identity, credentials, and explicit consent
-- Contains ZERO personal information (no name, email, phone, or address).
CREATE TABLE IF NOT EXISTS users (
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

-- PERSONAL INFORMATION: Stored separately so it can be retained or deleted
-- independently of pseudonymous order history and audit logs.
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

-- PRODUCTS: Public catalog (browsable without authentication)
CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'General',
    description TEXT,
    price REAL NOT NULL CHECK (price >= 0),
    image_url TEXT,
    stock INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0),
    is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- ORDERS: Pseudonymous order history (preservable after PII deletion)
-- Contains ZERO delivery names, phones, or addresses.
CREATE TABLE IF NOT EXISTS orders (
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

-- ORDER DELIVERY INFO: Separately removable shipping snapshot per order
-- Retained while active orders require fulfillment (including for ONCE users).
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

-- ORDER ITEMS: Line items tied to pseudonymous orders
CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    unit_price REAL NOT NULL CHECK (unit_price >= 0),
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE,
    FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE RESTRICT
);

-- SESSIONS: Server-side session tracking (stores SHA-256 hash, never raw JWT)
CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- PRIVACY AUDIT LOGS: Non-PII operational and consent audit trail
-- Always references pseudonymous user_uid; never stores names, emails, or addresses.
CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_uid TEXT,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    trigger_reason TEXT,
    result TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

-- DELETION REQUESTS: Tracks automatic ONCE and user-requested erasures
-- Stores ONLY pseudonymous references and aggregate counts (zero PII).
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

-- INDEXES
CREATE INDEX IF NOT EXISTS idx_users_uid ON users(user_uid);
CREATE INDEX IF NOT EXISTS idx_personal_info_user ON personal_information(user_id);
CREATE INDEX IF NOT EXISTS idx_personal_info_email ON personal_information(email);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_active ON products(is_active);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_user_status ON orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_order_delivery_order ON order_delivery_info(order_id);
CREATE INDEX IF NOT EXISTS idx_order_delivery_user ON order_delivery_info(user_id);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items(product_id);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_token ON sessions(token_hash);
CREATE INDEX IF NOT EXISTS idx_audit_user ON audit_logs(user_uid);
CREATE INDEX IF NOT EXISTS idx_deletion_requests_user ON deletion_requests(user_id);
CREATE INDEX IF NOT EXISTS idx_deletion_requests_user_uid ON deletion_requests(user_uid);
CREATE INDEX IF NOT EXISTS idx_deletion_requests_status ON deletion_requests(status);
