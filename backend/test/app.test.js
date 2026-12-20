const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const dbPath = path.join(os.tmpdir(), `consent-paradox-test-${process.pid}.db`);
const adminKey = "test-admin-access-key";
const auditorKey = "test-auditor-access-key";

process.env.DB_PATH = dbPath;
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-jwt-secret-for-consent-paradox";
process.env.ADMIN_ACCESS_KEY = adminKey;
process.env.AUDITOR_ACCESS_KEY = auditorKey;

const connectDatabase = require("../src/config/database");
const { getDb } = require("../src/config/database");
const { createApp } = require("../server");

let server;
let origin;

function dbOne(sql, params = []) {
    const statement = getDb().prepare(sql);
    try {
        statement.bind(params);
        return statement.step() ? statement.getAsObject() : null;
    } finally {
        statement.free();
    }
}

async function request(route, { method = "GET", body, cookie, headers = {} } = {}) {
    const response = await fetch(`${origin}${route}`, {
        method,
        headers: {
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
            ...(cookie ? { Cookie: cookie } : {}),
            ...headers
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
    });
    const payload = await response.json();
    const setCookie = response.headers.get("set-cookie");
    return {
        response,
        payload,
        cookie: setCookie ? setCookie.split(";")[0] : cookie
    };
}

async function register(consentType) {
    const result = await request("/api/auth/register", {
        method: "POST",
        body: {
            name: `Test ${consentType}`,
            email: `${consentType.toLowerCase()}-${crypto.randomUUID()}@example.test`,
            password: "TemporaryPass123!",
            consent_type: consentType
        }
    });
    assert.equal(result.response.status, 201);
    return {
        cookie: result.cookie,
        user: result.payload.data.user
    };
}

async function createOrder(cookie, productId, name) {
    return request("/api/orders", {
        method: "POST",
        cookie,
        body: {
            items: [{ product_id: productId, quantity: 1 }],
            delivery: {
                recipient_name: name,
                phone: "+1 555 234 5678",
                delivery_address: "42 Privacy Lane, Portland, OR 97201"
            }
        }
    });
}

test("guest storefront, consent, checkout, deletion, and dashboards", async (t) => {
    fs.rmSync(dbPath, { force: true });
    await connectDatabase();

    const app = createApp();
    app.locals.db = getDb();
    server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    origin = `http://127.0.0.1:${server.address().port}`;

    t.after(async () => {
        await new Promise((resolve, reject) =>
            server.close((error) => (error ? reject(error) : resolve()))
        );
        fs.rmSync(dbPath, { force: true });
        fs.rmSync(`${dbPath}.tmp`, { force: true });
    });

    const products = await request("/api/products");
    assert.equal(products.response.status, 200);
    assert.ok(products.payload.data.products.length > 0);

    const category = products.payload.data.categories[0];
    const filtered = await request(`/api/products?category=${encodeURIComponent(category)}`);
    assert.ok(filtered.payload.data.products.length > 0);
    assert.ok(filtered.payload.data.products.every((product) => product.category === category));

    const searched = await request("/api/products?q=backpack");
    assert.ok(searched.payload.data.products.some((product) => product.name.includes("Backpack")));
    const productId = products.payload.data.products[0].id;
    assert.equal((await request(`/api/products/${productId}`)).response.status, 200);

    const guestCheckout = await request("/api/orders", {
        method: "POST",
        body: { items: [{ product_id: productId, quantity: 1 }] }
    });
    assert.equal(guestCheckout.response.status, 401);

    const invalidConsent = await request("/api/auth/register", {
        method: "POST",
        body: {
            name: "Rejected Consent",
            email: `retired-${crypto.randomUUID()}@example.test`,
            password: "TemporaryPass123!",
            consent_type: "NO"
        }
    });
    assert.equal(invalidConsent.response.status, 400);

    const once = await register("ONCE");
    const onceUserId = dbOne("SELECT id FROM users WHERE user_uid = ?", [once.user.user_uid]).id;
    let profile = dbOne("SELECT phone, address FROM personal_information WHERE user_id = ?", [onceUserId]);
    assert.equal(profile.phone, null);
    assert.equal(profile.address, null);

    const onceOrderResult = await createOrder(once.cookie, productId, "Once Recipient");
    assert.equal(onceOrderResult.response.status, 201);
    const onceOrder = onceOrderResult.payload.data.order;
    profile = dbOne(
        "SELECT phone, address, retention_status FROM personal_information WHERE user_id = ?",
        [onceUserId]
    );
    assert.equal(profile.phone, "+1 555 234 5678");
    assert.equal(profile.address, "42 Privacy Lane, Portland, OR 97201");
    assert.equal(profile.retention_status, "REQUIRED_FOR_DELIVERY");
    assert.equal((await request("/api/orders", { cookie: once.cookie })).response.status, 200);

    for (const status of ["PROCESSING", "SHIPPED"]) {
        const transition = await request(`/api/orders/${onceOrder.order_uid}/status`, {
            method: "PATCH",
            cookie: once.cookie,
            body: { status }
        });
        assert.equal(transition.response.status, 200);
    }
    const delivered = await request(`/api/orders/${onceOrder.order_uid}/status`, {
        method: "PATCH",
        cookie: once.cookie,
        body: { status: "DELIVERED" }
    });
    assert.equal(delivered.response.status, 200);
    assert.equal(delivered.payload.data.auto_deletion.executed, true);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM personal_information WHERE user_id = ?", [onceUserId]).count, 0);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM order_delivery_info WHERE user_id = ?", [onceUserId]).count, 0);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM orders WHERE user_id = ?", [onceUserId]).count, 1);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM order_items WHERE order_id = (SELECT id FROM orders WHERE user_id = ?)", [onceUserId]).count, 1);

    const adminView = await request("/api/admin/deletions", {
        headers: { "x-admin-key": adminKey }
    });
    assert.equal(adminView.response.status, 200);
    const adminVerification = await request(
        `/api/admin/deletions/${encodeURIComponent(once.user.user_uid)}/verify`,
        { headers: { "x-admin-key": adminKey } }
    );
    assert.equal(adminVerification.response.status, 200);
    assert.equal(adminVerification.payload.data.verification_report.all_checks_passed, true);

    const auditorLogs = await request(`/api/auditor/logs?user_uid=${encodeURIComponent(once.user.user_uid)}`, {
        headers: { "x-auditor-key": auditorKey }
    });
    assert.equal(auditorLogs.response.status, 200);
    assert.ok(auditorLogs.payload.data.logs.length > 0);
    const auditorVerification = await request(
        `/api/auditor/deletions/${encodeURIComponent(once.user.user_uid)}/verify`,
        { headers: { "x-auditor-key": auditorKey } }
    );
    assert.equal(auditorVerification.response.status, 200);
    assert.equal(auditorVerification.payload.data.verification_report.all_checks_passed, true);

    const store = await register("STORE");
    const storeUserId = dbOne("SELECT id FROM users WHERE user_uid = ?", [store.user.user_uid]).id;
    getDb().run("UPDATE users SET consent_type = 'NO' WHERE id = ?", [storeUserId]);
    const legacyConsent = await request("/api/consent", { cookie: store.cookie });
    assert.equal(legacyConsent.payload.data.consent_type, "NO");
    assert.equal(legacyConsent.payload.data.checkout_allowed, false);
    const legacyCheckout = await createOrder(store.cookie, productId + 1, "Store Recipient");
    assert.equal(legacyCheckout.response.status, 403);
    const explicitConsentUpdate = await request("/api/consent", {
        method: "PATCH",
        cookie: store.cookie,
        body: { consent_type: "STORE" }
    });
    assert.equal(explicitConsentUpdate.response.status, 200);
    assert.equal(dbOne("SELECT consent_type FROM users WHERE id = ?", [storeUserId]).consent_type, "STORE");

    const storeOrderResult = await createOrder(store.cookie, productId + 1, "Store Recipient");
    assert.equal(storeOrderResult.response.status, 201);
    profile = dbOne(
        "SELECT phone, address, retention_status FROM personal_information WHERE user_id = ?",
        [storeUserId]
    );
    assert.equal(profile.phone, "+1 555 234 5678");
    assert.equal(profile.address, "42 Privacy Lane, Portland, OR 97201");
    assert.equal(profile.retention_status, "ACTIVE");

    const userDeletion = await request("/api/privacy/delete-my-data", {
        method: "POST",
        cookie: store.cookie,
        body: { confirm: true, confirmation_text: "DELETE MY DATA" }
    });
    assert.equal(userDeletion.response.status, 200);
    assert.equal(userDeletion.payload.data.deletion_request.trigger_type, "USER_REQUESTED");
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM personal_information WHERE user_id = ?", [storeUserId]).count, 0);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM order_delivery_info WHERE user_id = ?", [storeUserId]).count, 0);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM orders WHERE user_id = ?", [storeUserId]).count, 1);
    assert.equal(dbOne("SELECT COUNT(*) AS count FROM order_items WHERE order_id = (SELECT id FROM orders WHERE user_id = ?)", [storeUserId]).count, 1);
});

