const CONSENT_TYPES = Object.freeze(["ONCE", "STORE"]);
const ORDER_STATUSES = Object.freeze([
    "PLACED",
    "PROCESSING",
    "SHIPPED",
    "DELIVERED",
    "CANCELLED"
]);
const ACTIVE_ORDER_STATUSES = Object.freeze(["PLACED", "PROCESSING", "SHIPPED"]);

const ALLOWED_ORDER_TRANSITIONS = Object.freeze({
    PLACED: ["PROCESSING", "CANCELLED"],
    PROCESSING: ["SHIPPED", "CANCELLED"],
    SHIPPED: ["DELIVERED"],
    DELIVERED: [],
    CANCELLED: []
});

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_REGEX = /^[+\d][\d\s\-()]{6,19}$/;

function isNonEmptyString(value) {
    return typeof value === "string" && value.trim().length > 0;
}

function normalizeEmail(email) {
    return String(email || "").trim().toLowerCase();
}

function validateEmail(email) {
    if (!isNonEmptyString(email)) {
        return "Email address is required.";
    }
    const normalized = normalizeEmail(email);
    if (normalized.length > 254 || !EMAIL_REGEX.test(normalized)) {
        return "Please enter a valid email address.";
    }
    return null;
}

function validatePassword(password, { isLogin = false } = {}) {
    if (typeof password !== "string" || password.length === 0) {
        return "Password is required.";
    }
    if (password.length > 128) {
        return "Password must be 128 characters or fewer.";
    }
    if (!isLogin && password.length < 8) {
        return "Password must be at least 8 characters long.";
    }
    return null;
}

function validateName(name, label = "Full name") {
    if (!isNonEmptyString(name)) {
        return `${label} is required.`;
    }
    const trimmed = name.trim();
    if (trimmed.length < 2 || trimmed.length > 100) {
        return `${label} must be between 2 and 100 characters.`;
    }
    return null;
}

function validatePhone(phone, { required = true } = {}) {
    if (!isNonEmptyString(phone)) {
        return required ? "Phone number is required." : null;
    }
    if (!PHONE_REGEX.test(phone.trim())) {
        return "Please enter a valid phone number.";
    }
    return null;
}

function validateAddress(address, { required = true } = {}) {
    if (!isNonEmptyString(address)) {
        return required ? "Delivery address is required." : null;
    }
    const trimmed = address.trim();
    if (trimmed.length < 8 || trimmed.length > 300) {
        return "Delivery address must be between 8 and 300 characters.";
    }
    return null;
}

function validateConsentType(consentType) {
    if (typeof consentType !== "string") {
        return "Consent choice is required (ONCE or STORE).";
    }
    const normalized = consentType.trim().toUpperCase();
    if (!CONSENT_TYPES.includes(normalized)) {
        return "Consent choice must be ONCE or STORE.";
    }
    return null;
}

function validatePositiveInt(value) {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed <= 0) {
        return null;
    }
    return parsed;
}

function validateOrderItems(items) {
    if (!Array.isArray(items) || items.length === 0) {
        return { error: "Order must contain at least one item.", items: null };
    }
    if (items.length > 50) {
        return { error: "Order cannot contain more than 50 distinct line items.", items: null };
    }

    // Aggregate quantities by product_id to prevent duplicate-line stock bypasses
    const quantityByProduct = new Map();
    for (const rawItem of items) {
        if (!rawItem || typeof rawItem !== "object") {
            return { error: "Each order item must be an object.", items: null };
        }
        const productId = validatePositiveInt(rawItem.product_id ?? rawItem.productId);
        const quantity = validatePositiveInt(rawItem.quantity);

        if (!productId) {
            return { error: "Each item must include a valid product ID.", items: null };
        }
        if (!quantity || quantity > 99) {
            return { error: "Item quantity must be an integer between 1 and 99.", items: null };
        }

        const totalQty = (quantityByProduct.get(productId) || 0) + quantity;
        if (totalQty > 99) {
            return { error: "Total quantity per product cannot exceed 99.", items: null };
        }
        quantityByProduct.set(productId, totalQty);
    }

    const aggregated = Array.from(quantityByProduct.entries()).map(([product_id, quantity]) => ({
        product_id,
        quantity
    }));

    return { error: null, items: aggregated };
}

function toSqliteUtc(date) {
    return date.toISOString().slice(0, 19).replace("T", " ");
}

function roundCurrency(amount) {
    return Math.round((Number(amount) + Number.EPSILON) * 100) / 100;
}

module.exports = {
    CONSENT_TYPES,
    ORDER_STATUSES,
    ACTIVE_ORDER_STATUSES,
    ALLOWED_ORDER_TRANSITIONS,
    isNonEmptyString,
    normalizeEmail,
    validateEmail,
    validatePassword,
    validateName,
    validatePhone,
    validateAddress,
    validateConsentType,
    validatePositiveInt,
    validateOrderItems,
    toSqliteUtc,
    roundCurrency
};
