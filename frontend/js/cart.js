// Consent Paradox — Local Cart Store
// Stores strictly [{ product_id, quantity }] — ZERO PII, ZERO client-trusted pricing.

window.CPCart = (function () {
    const STORAGE_KEY = "cp_cart";

    function read() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed
                .map((item) => ({
                    product_id: Number(item.product_id),
                    quantity: Number(item.quantity)
                }))
                .filter(
                    (item) =>
                        Number.isInteger(item.product_id) &&
                        item.product_id > 0 &&
                        Number.isInteger(item.quantity) &&
                        item.quantity > 0
                );
        } catch {
            return [];
        }
    }

    function write(items) {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(items));
        } catch {
            // Ignore storage quota errors
        }
        window.dispatchEvent(new CustomEvent("cp:cart-updated", { detail: { items } }));
    }

    function getItems() {
        return read();
    }

    function getTotalCount() {
        return read().reduce((sum, item) => sum + item.quantity, 0);
    }

    function addItem(productId, quantity = 1, maxStock = 99) {
        const pid = Number(productId);
        const qty = Math.max(1, Math.floor(Number(quantity) || 1));
        const limit = Math.max(1, Math.min(99, Number(maxStock) || 99));

        const items = read();
        const existing = items.find((i) => i.product_id === pid);
        if (existing) {
            existing.quantity = Math.min(existing.quantity + qty, limit);
        } else {
            items.push({ product_id: pid, quantity: Math.min(qty, limit) });
        }
        write(items);
        return items;
    }

    function setQuantity(productId, quantity, maxStock = 99) {
        const pid = Number(productId);
        const qty = Math.floor(Number(quantity) || 0);
        const limit = Math.max(1, Math.min(99, Number(maxStock) || 99));

        let items = read();
        if (qty <= 0) {
            items = items.filter((i) => i.product_id !== pid);
        } else {
            const existing = items.find((i) => i.product_id === pid);
            if (existing) {
                existing.quantity = Math.min(qty, limit);
            }
        }
        write(items);
        return items;
    }

    function removeItem(productId) {
        const pid = Number(productId);
        write(read().filter((i) => i.product_id !== pid));
    }

    function clear() {
        write([]);
    }

    return {
        getItems,
        getTotalCount,
        addItem,
        setQuantity,
        removeItem,
        clear
    };
})();
