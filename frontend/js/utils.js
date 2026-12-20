// Consent Paradox — Shared frontend helpers (XSS-safe escaping & formatting)

window.CPUtils = (function () {
    function escapeHtml(value) {
        if (value === null || value === undefined) return "";
        return String(value)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;")
            .replace(/'/g, "&#39;");
    }

    function formatCurrency(amount) {
        const num = Number(amount) || 0;
        return new Intl.NumberFormat("en-US", {
            style: "currency",
            currency: "USD"
        }).format(num);
    }

    function formatDateTime(value) {
        if (!value) return "—";
        const normalized = String(value).includes("T")
            ? String(value)
            : `${String(value).replace(" ", "T")}Z`;
        const date = new Date(normalized);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    const CONSENT_META = {
        ONCE: {
            code: "ONCE",
            label: "Use Once",
            short: "ONCE · Active Orders",
            pillClass: "consent-once",
            badgeClass: "badge-once",
            selectedClass: "selected-once",
            summary:
                "Personal information is used temporarily for active orders and marked eligible for deletion once all active orders are delivered.",
            bullets: [
                "Checkout and delivery tracking enabled",
                "Delivery info retained while any order is active",
                "Eligible for deletion after all active orders complete"
            ]
        },
        STORE: {
            code: "STORE",
            label: "Store Profile",
            short: "STORE · Retained",
            pillClass: "consent-store",
            badgeClass: "badge-store",
            selectedClass: "selected-store",
            summary:
                "Personal information is kept securely in your separate profile table until you explicitly request deletion.",
            bullets: [
                "Checkout enabled with prefilled delivery details",
                "Delivery info retained across orders",
                "You can switch to ONCE at any time"
            ]
        }
    };

    const RETENTION_LABELS = {
        ACTIVE: "Retained (Active)",
        REQUIRED_FOR_DELIVERY: "Retained for Active Delivery",
        ELIGIBLE_FOR_DELETION: "Eligible for Automatic Deletion",
        DELETED: "Deleted"
    };

    function showToast(message, type = "info") {
        const root = document.getElementById("toast-root");
        if (!root) return;
        const toast = document.createElement("div");
        toast.className = `toast toast-${type}`;
        toast.textContent = message;
        root.appendChild(toast);

        setTimeout(() => {
            toast.style.opacity = "0";
            toast.style.transition = "opacity 0.25s ease";
            setTimeout(() => toast.remove(), 260);
        }, 3600);
    }

    return {
        escapeHtml,
        formatCurrency,
        formatDateTime,
        CONSENT_META,
        RETENTION_LABELS,
        showToast
    };
})();
