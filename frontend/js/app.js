// Consent Paradox — Vanilla JS Single-Page Storefront

(function () {
    const { escapeHtml, formatCurrency, formatDateTime, CONSENT_META, RETENTION_LABELS, showToast } = window.CPUtils;
    const api = window.CPApi;
    const cart = window.CPCart;
    const privacyUI = window.CPPrivacyUI;

    const appEl = document.getElementById("app");
    const navOrdersLink = document.getElementById("nav-orders-link");
    const navConsentPill = document.getElementById("nav-consent-pill");
    const navConsentLabel = document.getElementById("nav-consent-label");
    const navCartCount = document.getElementById("nav-cart-count");
    const navAuthSlot = document.getElementById("nav-auth-slot");

    const state = {
        authChecked: false,
        user: null,
        personalInfo: null,
        catalog: [],
        categories: [],
        selectedCategory: "All",
        searchQuery: "",
        detailQty: 1,
        lastDeletionResult: null
    };

    function isAuthenticated() {
        return Boolean(state.user);
    }

    function isCheckoutReturnPending() {
        const query = window.location.hash.split("?")[1] || "";
        return new URLSearchParams(query).get("return") === "checkout";
    }

    function getPostAuthHash(defaultHash) {
        return isCheckoutReturnPending() ? "#/checkout" : defaultHash;
    }

    function getAuthLinkHash(route) {
        return `${route}${isCheckoutReturnPending() ? "?return=checkout" : ""}`;
    }

    function updateNavbar() {
        const count = cart.getTotalCount();
        navCartCount.textContent = String(count);

        const hash = window.location.hash || "#/";
        document.querySelectorAll(".nav-links a").forEach((link) => {
            const target = link.getAttribute("href");
            const active =
                (target === "#/" && (hash === "#/" || hash === "" || hash.startsWith("#/product/"))) ||
                (target !== "#/" && hash.startsWith(target));
            link.classList.toggle("active", active);
        });

        if (isAuthenticated()) {
            navOrdersLink.classList.remove("hidden");
            const meta = CONSENT_META[state.user.consent_type];
            navConsentPill.className = `consent-pill ${meta ? meta.pillClass : "consent-guest"}`;
            navConsentLabel.textContent = meta ? meta.short : "Update Consent";

            const shortUid = state.user.user_uid.slice(0, 12);
            navAuthSlot.innerHTML = `
                <span class="user-chip mono" title="Pseudonymous account ID">${escapeHtml(shortUid)}</span>
                <button type="button" class="btn btn-outline btn-sm" id="btn-logout">Sign Out</button>
            `;
            const logoutBtn = document.getElementById("btn-logout");
            if (logoutBtn) {
                logoutBtn.addEventListener("click", handleLogout);
            }
        } else {
            navOrdersLink.classList.add("hidden");
            navConsentPill.className = "consent-pill consent-guest";
            navConsentLabel.textContent = "Guest Mode";
            navAuthSlot.innerHTML = `
                <a href="#/login" class="btn btn-ghost btn-sm">Sign In</a>
                <a href="#/register" class="btn btn-dark btn-sm">Create Account</a>
            `;
        }
    }

    async function checkSession() {
        try {
            const res = await api.me();
            state.user = res.data.user;
            state.personalInfo = res.data.personal_information;
        } catch {
            state.user = null;
            state.personalInfo = null;
        } finally {
            state.authChecked = true;
            updateNavbar();
        }
    }

    async function handleLogout() {
        try {
            await api.logout();
            showToast("Signed out and session revoked.", "success");
        } catch {
            showToast("Signed out locally.", "warn");
        }
        state.user = null;
        state.personalInfo = null;
        updateNavbar();
        window.location.hash = "#/";
    }

    function setLoading(label = "Loading...") {
        appEl.innerHTML = `
            <div class="container">
                <div class="loading-panel">
                    <div class="spinner" aria-hidden="true"></div>
                    <p>${escapeHtml(label)}</p>
                </div>
            </div>
        `;
    }

    function renderConsentCardOptions(name, selectedValue = null) {
        return ["ONCE", "STORE"]
            .map((code) => {
                const meta = CONSENT_META[code];
                const isSelected = selectedValue === code;
                const selectedCls = isSelected ? meta.selectedClass : "";
                return `
                    <label class="consent-card ${selectedCls}" data-consent-option="${code}">
                        <input type="radio" name="${escapeHtml(name)}" value="${code}" ${isSelected ? "checked" : ""} />
                        <div>
                            <div class="consent-card-head">
                                <span class="badge ${meta.badgeClass}">${code}</span>
                                <strong>${escapeHtml(meta.label)}</strong>
                            </div>
                            <p>${escapeHtml(meta.summary)}</p>
                            <ul>
                                ${meta.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
                            </ul>
                        </div>
                    </label>
                `;
            })
            .join("");
    }

    function bindConsentOptionHighlights(container, radioName, onChange) {
        const radios = container.querySelectorAll(`input[name="${radioName}"]`);
        radios.forEach((radio) => {
            radio.addEventListener("change", () => {
                container.querySelectorAll("[data-consent-option]").forEach((card) => {
                    card.classList.remove("selected-once", "selected-store");
                });
                const selectedCard = container.querySelector(`[data-consent-option="${radio.value}"]`);
                if (selectedCard) {
                    selectedCard.classList.add(CONSENT_META[radio.value].selectedClass);
                }
                if (typeof onChange === "function") onChange(radio.value);
            });
        });
    }

    function renderProductCard(product) {
        const stock = Number(product.stock) || 0;
        const stockLabel =
            stock === 0
                ? `<span class="stock-out">Out of stock</span>`
                : stock <= 10
                  ? `<span class="stock-low">Only ${stock} left</span>`
                  : `<span>${stock} in stock</span>`;

        return `
            <article class="product-card">
                <a href="#/product/${product.id}" class="product-media">
                    <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" loading="lazy" />
                </a>
                <div class="product-body">
                    <div class="product-meta">
                        <span>${escapeHtml(product.category)}</span>
                        ${stockLabel}
                    </div>
                    <h3 class="product-title">
                        <a href="#/product/${product.id}">${escapeHtml(product.name)}</a>
                    </h3>
                    <p class="product-desc">${escapeHtml(product.description || "")}</p>
                    <div class="product-footer">
                        <span class="price">${formatCurrency(product.price)}</span>
                        <button
                            type="button"
                            class="btn btn-primary btn-sm"
                            data-add-cart="${product.id}"
                            data-stock="${stock}"
                            ${stock === 0 ? "disabled" : ""}
                        >
                            ${stock === 0 ? "Unavailable" : "Add to Cart"}
                        </button>
                    </div>
                </div>
            </article>
        `;
    }

    // ─── View 1: Home / Product Catalog ────────────────────────────────────────
    async function renderCatalogView() {
        setLoading("Loading catalog...");
        try {
            const res = await api.listProducts({
                category: state.selectedCategory,
                q: state.searchQuery
            });
            state.catalog = res.data.products;
            state.categories = ["All", ...(res.data.categories || [])];
        } catch (err) {
            appEl.innerHTML = `
                <div class="container">
                    <div class="banner banner-danger">
                        <div>
                            <strong>Could not load products</strong>
                            ${escapeHtml(err.message)}
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        const heroHtml = `
            <section class="hero">
                <div>
                    <span class="hero-eyebrow">Consent-Driven Commerce</span>
                    <h1>Shop freely. Own your data footprint.</h1>
                    <p>
                        Consent Paradox separates your pseudonymous account from your personal information.
                        Browse without signing in, then choose whether delivery details are used once or stored when you check out.
                    </p>
                    <div class="hero-actions">
                        <a href="#catalog-grid" class="btn btn-dark btn-lg" id="btn-browse-jump">Browse Catalog</a>
                        ${
                            isAuthenticated()
                                ? `<a href="#/consent" class="btn btn-outline btn-lg">Manage Consent</a>`
                                : `<a href="#/register" class="btn btn-outline btn-lg">Choose Consent &amp; Join</a>`
                        }
                    </div>
                </div>
                <div class="consent-trio">
                    <div class="consent-mini">
                        <span class="mode-tag mode-once">ONCE</span>
                        <div>
                            <strong>Temporary Delivery Use</strong>
                            <span>Kept while active orders need shipping; eligible for deletion once delivered.</span>
                        </div>
                    </div>
                    <div class="consent-mini">
                        <span class="mode-tag mode-store">STORE</span>
                        <div>
                            <strong>Retain Until Deletion</strong>
                            <span>Saved separately from order history for faster repeat checkout.</span>
                        </div>
                    </div>
                </div>
            </section>
        `;

        const chipsHtml = state.categories
            .map(
                (cat) => `
                    <button
                        type="button"
                        class="chip ${state.selectedCategory === cat ? "active" : ""}"
                        data-category="${escapeHtml(cat)}"
                    >
                        ${escapeHtml(cat)}
                    </button>
                `
            )
            .join("");

        const gridWrapHtml =
            state.catalog.length > 0
                ? `<div class="product-grid">${state.catalog.map(renderProductCard).join("")}</div>`
                : `
                    <div class="empty-state">
                        <h2>No matching products</h2>
                        <p>Try a different category or search keyword.</p>
                        <button type="button" class="btn btn-outline" id="btn-reset-filters">Clear Filters</button>
                    </div>
                `;

        appEl.innerHTML = `
            <div class="container">
                ${heroHtml}
                <div class="toolbar">
                    <div class="filter-chips">${chipsHtml}</div>
                    <div class="search-box">
                        <input
                            type="search"
                            id="catalog-search"
                            placeholder="Search products..."
                            value="${escapeHtml(state.searchQuery)}"
                            aria-label="Search products"
                        />
                    </div>
                </div>
                <div id="catalog-grid">${gridWrapHtml}</div>
            </div>
        `;

        function bindGridEvents() {
            const resetBtn = document.getElementById("btn-reset-filters");
            if (resetBtn) {
                resetBtn.addEventListener("click", () => {
                    state.selectedCategory = "All";
                    state.searchQuery = "";
                    renderCatalogView();
                });
            }

            appEl.querySelectorAll("[data-add-cart]").forEach((btn) => {
                btn.addEventListener("click", () => {
                    const pid = Number(btn.getAttribute("data-add-cart"));
                    const stock = Number(btn.getAttribute("data-stock"));
                    cart.addItem(pid, 1, stock);
                    showToast("Added item to cart.", "success");
                });
            });
        }

        async function refreshCatalogGrid() {
            const gridContainer = document.getElementById("catalog-grid");
            if (!gridContainer) return;
            try {
                const res = await api.listProducts({
                    category: state.selectedCategory,
                    q: state.searchQuery
                });
                state.catalog = res.data.products;
                gridContainer.innerHTML =
                    state.catalog.length > 0
                        ? `<div class="product-grid">${state.catalog.map(renderProductCard).join("")}</div>`
                        : `
                            <div class="empty-state">
                                <h2>No matching products</h2>
                                <p>Try a different category or search keyword.</p>
                                <button type="button" class="btn btn-outline" id="btn-reset-filters">Clear Filters</button>
                            </div>
                        `;
                bindGridEvents();
            } catch (err) {
                showToast(err.message, "error");
            }
        }

        const browseJump = document.getElementById("btn-browse-jump");
        if (browseJump) {
            browseJump.addEventListener("click", (e) => {
                e.preventDefault();
                document.getElementById("catalog-grid")?.scrollIntoView({ behavior: "smooth" });
            });
        }

        appEl.querySelectorAll("[data-category]").forEach((btn) => {
            btn.addEventListener("click", () => {
                state.selectedCategory = btn.getAttribute("data-category");
                appEl.querySelectorAll("[data-category]").forEach((c) => {
                    c.classList.toggle("active", c.getAttribute("data-category") === state.selectedCategory);
                });
                refreshCatalogGrid();
            });
        });

        const searchInput = document.getElementById("catalog-search");
        if (searchInput) {
            let timer;
            searchInput.addEventListener("input", () => {
                clearTimeout(timer);
                timer = setTimeout(() => {
                    state.searchQuery = searchInput.value;
                    refreshCatalogGrid();
                }, 220);
            });
        }

        bindGridEvents();
    }

    // ─── View 2: Product Details ───────────────────────────────────────────────
    async function renderProductDetailView(productId) {
        setLoading("Loading product details...");
        let product;
        try {
            const res = await api.getProduct(productId);
            product = res.data.product;
        } catch (err) {
            appEl.innerHTML = `
                <div class="container">
                    <a href="#/" class="back-link">&larr; Back to Catalog</a>
                    <div class="empty-state">
                        <h2>Product not found</h2>
                        <p>${escapeHtml(err.message)}</p>
                        <a href="#/" class="btn btn-dark">Return to Shop</a>
                    </div>
                </div>
            `;
            return;
        }

        state.detailQty = 1;
        const stock = Number(product.stock) || 0;
        const consentMode = state.user?.consent_type;
        let consentNoteHtml = "";
        if (!isAuthenticated()) {
            consentNoteHtml = `
                <div class="banner banner-info">
                    <div>
                        <strong>Browsing as guest</strong>
                        Add items to your cart now. You'll choose ONCE or STORE when creating an account at checkout.
                    </div>
                </div>
            `;
        } else if (consentMode !== "ONCE" && consentMode !== "STORE") {
            consentNoteHtml = `
                <div class="banner banner-info">
                    <div>
                        <strong>Consent choice needs updating</strong>
                        Select ONCE or STORE in Privacy &amp; Consent before checkout.
                    </div>
                </div>
            `;
        } else if (consentMode === "ONCE") {
            consentNoteHtml = `
                <div class="banner banner-warn">
                    <div>
                        <strong>ONCE consent active</strong>
                        If you order this item, delivery details are retained while active orders need shipping, then marked eligible for deletion.
                    </div>
                </div>
            `;
        } else {
            consentNoteHtml = `
                <div class="banner banner-success">
                    <div>
                        <strong>STORE consent active</strong>
                        Delivery details remain saved in your separate personal information record until you request deletion.
                    </div>
                </div>
            `;
        }

        appEl.innerHTML = `
            <div class="container">
                <a href="#/" class="back-link">&larr; Back to Catalog</a>
                <div class="detail-layout">
                    <div class="detail-media">
                        <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" />
                    </div>
                    <div class="card detail-panel">
                        <span class="badge">${escapeHtml(product.category)}</span>
                        <h1>${escapeHtml(product.name)}</h1>
                        <div class="detail-price">${formatCurrency(product.price)}</div>
                        <p class="detail-desc">${escapeHtml(product.description || "")}</p>

                        <div class="kv-list" style="margin-bottom:20px;">
                            <div class="kv-row">
                                <span class="kv-key">Availability</span>
                                <span class="kv-val ${stock === 0 ? "stock-out" : stock <= 10 ? "stock-low" : ""}">
                                    ${stock === 0 ? "Out of stock" : `${stock} units available`}
                                </span>
                            </div>
                            <div class="kv-row">
                                <span class="kv-key">Product ID</span>
                                <span class="kv-val mono">#${product.id}</span>
                            </div>
                        </div>

                        <div class="qty-row">
                            <div class="qty-stepper" aria-label="Quantity selector">
                                <button type="button" id="qty-dec" aria-label="Decrease quantity">&minus;</button>
                                <span id="qty-val">1</span>
                                <button type="button" id="qty-inc" aria-label="Increase quantity">+</button>
                            </div>
                            <button
                                type="button"
                                class="btn btn-primary btn-lg"
                                id="btn-detail-add"
                                style="flex:1;"
                                ${stock === 0 ? "disabled" : ""}
                            >
                                ${stock === 0 ? "Out of Stock" : "Add to Cart"}
                            </button>
                        </div>

                        ${consentNoteHtml}
                    </div>
                </div>
            </div>
        `;

        const qtyVal = document.getElementById("qty-val");
        document.getElementById("qty-dec")?.addEventListener("click", () => {
            if (state.detailQty > 1) {
                state.detailQty -= 1;
                qtyVal.textContent = String(state.detailQty);
            }
        });
        document.getElementById("qty-inc")?.addEventListener("click", () => {
            if (state.detailQty < Math.min(stock, 99)) {
                state.detailQty += 1;
                qtyVal.textContent = String(state.detailQty);
            }
        });
        document.getElementById("btn-detail-add")?.addEventListener("click", () => {
            cart.addItem(product.id, state.detailQty, stock);
            showToast(`Added ${state.detailQty} item(s) to cart.`, "success");
        });
    }

    // ─── View 3: Registration ──────────────────────────────────────────────────
    function renderRegisterView() {
        appEl.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Create your account</h1>
                        <p>Your account identity is pseudonymous. Personal details are stored in a separate table under your chosen consent rule.</p>
                    </div>
                </div>

                <form id="register-form" class="register-grid" novalidate>
                    <div class="card">
                        <div class="card-header">
                            <div>
                                <h2 class="card-title">Account Details</h2>
                                <p class="card-subtitle">Your name and email are stored separately from your pseudonymous account identity.</p>
                            </div>
                        </div>

                        <div id="register-error" class="banner banner-danger hidden"></div>

                        <div class="form-group">
                            <label class="form-label" for="reg-name">Full name</label>
                            <input class="form-control" id="reg-name" name="name" type="text" autocomplete="name" required placeholder="Alex Morgan" />
                            <span class="field-error" data-err="name"></span>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="reg-email">Email address</label>
                            <input class="form-control" id="reg-email" name="email" type="email" autocomplete="email" required placeholder="alex@example.com" />
                            <span class="field-error" data-err="email"></span>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="reg-password">Password</label>
                            <input class="form-control" id="reg-password" name="password" type="password" autocomplete="new-password" required placeholder="Minimum 8 characters" />
                            <span class="field-error" data-err="password"></span>
                        </div>

                    </div>

                    <div class="card">
                        <div class="card-header">
                            <div>
                                <h2 class="card-title">Choose your consent mode</h2>
                                <p class="card-subtitle">Choose how your personal information is retained. No option is pre-selected.</p>
                            </div>
                        </div>

                        <div class="consent-options" id="reg-consent-options">
                            ${renderConsentCardOptions("consent_type", null)}
                        </div>
                        <span class="field-error" data-err="consent_type" style="margin-bottom:12px;"></span>

                        <div style="margin-top:18px;">
                            <button type="submit" class="btn btn-primary btn-lg btn-block" id="btn-register-submit">
                                Create Account
                            </button>
                        </div>

                        <div class="form-footer-link">
                            Already have an account? <a href="${getAuthLinkHash("#/login")}">Sign in</a>
                        </div>
                    </div>
                </form>
            </div>
        `;

        const form = document.getElementById("register-form");
        const errorBox = document.getElementById("register-error");
        bindConsentOptionHighlights(form, "consent_type");

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            errorBox.classList.add("hidden");
            form.querySelectorAll("[data-err]").forEach((el) => (el.textContent = ""));

            const selectedConsent = form.querySelector('input[name="consent_type"]:checked')?.value || "";
            if (!selectedConsent) {
                form.querySelector('[data-err="consent_type"]').textContent =
                    "Please choose ONCE or STORE to continue.";
                return;
            }

            const submitBtn = document.getElementById("btn-register-submit");
            submitBtn.disabled = true;
            submitBtn.textContent = "Creating account...";

            try {
                const res = await api.register({
                    name: form.name.value.trim(),
                    email: form.email.value.trim(),
                    password: form.password.value,
                    consent_type: selectedConsent
                });

                state.user = res.data.user;
                state.personalInfo = res.data.personal_information;
                updateNavbar();
                showToast(`Account created with ${selectedConsent} consent.`, "success");
                window.location.hash = getPostAuthHash("#/consent");
            } catch (err) {
                errorBox.innerHTML = `<div><strong>Registration failed</strong>${escapeHtml(err.message)}</div>`;
                errorBox.classList.remove("hidden");
                if (err.details && typeof err.details === "object") {
                    Object.entries(err.details).forEach(([field, msg]) => {
                        const slot = form.querySelector(`[data-err="${field}"]`);
                        if (slot) slot.textContent = msg;
                    });
                }
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = "Create Account";
            }
        });
    }

    // ─── View 4: Login ─────────────────────────────────────────────────────────
    function renderLoginView() {
        appEl.innerHTML = `
            <div class="container">
                <div class="auth-shell">
                    <div class="card">
                        <div class="card-header">
                            <div>
                                <h1 class="card-title" style="font-size:1.5rem;">Sign in</h1>
                                <p class="card-subtitle">Sessions are secured via HttpOnly cookies and tracked server-side.</p>
                            </div>
                        </div>

                        <div id="login-error" class="banner banner-danger hidden"></div>

                        <form id="login-form" novalidate>
                            <div class="form-group">
                                <label class="form-label" for="login-email">Email address</label>
                                <input class="form-control" id="login-email" name="email" type="email" autocomplete="email" required placeholder="alex@example.com" />
                            </div>
                            <div class="form-group">
                                <label class="form-label" for="login-password">Password</label>
                                <input class="form-control" id="login-password" name="password" type="password" autocomplete="current-password" required placeholder="Enter your password" />
                            </div>
                            <button type="submit" class="btn btn-primary btn-lg btn-block" id="btn-login-submit">
                                Sign In
                            </button>
                        </form>

                        <div class="form-footer-link">
                            New to Consent Paradox? <a href="${getAuthLinkHash("#/register")}">Create an account</a>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const form = document.getElementById("login-form");
        const errorBox = document.getElementById("login-error");

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            errorBox.classList.add("hidden");
            const submitBtn = document.getElementById("btn-login-submit");
            submitBtn.disabled = true;
            submitBtn.textContent = "Signing in...";

            try {
                const res = await api.login({
                    email: form.email.value.trim(),
                    password: form.password.value
                });
                state.user = res.data.user;
                state.personalInfo = res.data.personal_information;
                updateNavbar();
                showToast("Welcome back!", "success");
                window.location.hash = getPostAuthHash("#/");
            } catch (err) {
                errorBox.innerHTML = `<div><strong>Sign in failed</strong>${escapeHtml(err.message)}</div>`;
                errorBox.classList.remove("hidden");
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = "Sign In";
            }
        });
    }

    // ─── View 5: Consent Management ────────────────────────────────────────────
    async function renderConsentView() {
        if (!isAuthenticated()) {
            appEl.innerHTML = `
                <div class="container">
                    <div class="page-header">
                        <div>
                            <h1>Privacy &amp; Consent Modes</h1>
                            <p>Consent Paradox never tracks or silently modifies your preferences. Sign in to view or change your active mode.</p>
                        </div>
                    </div>
                    <div class="consent-options" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr));margin-bottom:22px;">
                        ${["ONCE", "STORE"]
                            .map((code) => {
                                const m = CONSENT_META[code];
                                return `
                                    <div class="card">
                                        <div class="consent-card-head">
                                            <span class="badge ${m.badgeClass}">${code}</span>
                                            <strong>${escapeHtml(m.label)}</strong>
                                        </div>
                                        <p style="font-size:0.88rem;color:var(--ink-secondary);margin:8px 0 12px;">${escapeHtml(m.summary)}</p>
                                        <ul style="margin:0;padding-left:18px;font-size:0.82rem;color:var(--ink-muted);">
                                            ${m.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
                                        </ul>
                                    </div>
                                `;
                            })
                            .join("")}
                    </div>
                    <div class="empty-state">
                        <h2>Sign in to manage your consent</h2>
                        <p>Create an account to choose ONCE or STORE mode and inspect your non-PII privacy audit trail.</p>
                        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                            <a href="#/register" class="btn btn-primary">Create Account</a>
                            <a href="#/login" class="btn btn-outline">Sign In</a>
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        setLoading("Loading privacy & consent status...");
        let consentData;
        try {
            const res = await api.getConsent();
            consentData = res.data;
            state.user.consent_type = consentData.consent_type;
            state.user.consent_updated_at = consentData.consent_updated_at;
            updateNavbar();
        } catch (err) {
            appEl.innerHTML = `<div class="container"><div class="banner banner-danger">${escapeHtml(err.message)}</div></div>`;
            return;
        }

        const currentMeta = CONSENT_META[consentData.consent_type] || {
            code: "Update required",
            badgeClass: "badge-restricted"
        };
        const legacyConsent = !CONSENT_META[consentData.consent_type];
        const retentionKey = String(consentData.retention_status || "ACTIVE").toLowerCase();
        const retentionLabel =
            RETENTION_LABELS[consentData.retention_status] || consentData.retention_status;

        const bannerType = legacyConsent
            ? "banner-info"
            : consentData.consent_type === "ONCE"
              ? "banner-warn"
              : "banner-success";

        const eventsHtml =
            consentData.recent_events && consentData.recent_events.length > 0
                ? consentData.recent_events
                      .map(
                          (ev) => `
                            <div class="audit-row">
                                <div>
                                    <div class="audit-action">${escapeHtml(ev.action)}</div>
                                    <div class="audit-meta">${escapeHtml(ev.actor)}${ev.trigger_reason ? ` · ${escapeHtml(ev.trigger_reason)}` : ""}</div>
                                </div>
                                <div style="text-align:right;">
                                    <span class="badge">${escapeHtml(ev.result)}</span>
                                    <div class="audit-meta">${escapeHtml(formatDateTime(ev.created_at))}</div>
                                </div>
                            </div>
                        `
                      )
                      .join("")
                : `<p style="color:var(--ink-muted);font-size:0.86rem;">No audit events recorded yet.</p>`;

        const pi = state.personalInfo;
        const personalInfoCard = pi
            ? `
                <div class="card" style="margin-bottom:20px;">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">Personal Information Record</h2>
                            <p class="card-subtitle">Stored in <span class="mono">personal_information</span>, separately from <span class="mono">users</span>.</p>
                        </div>
                        <span class="badge badge-${escapeHtml(retentionKey)}">${escapeHtml(retentionLabel)}</span>
                    </div>
                    <div class="kv-list">
                        <div class="kv-row"><span class="kv-key">Name</span><span class="kv-val">${escapeHtml(pi.name)}</span></div>
                        <div class="kv-row"><span class="kv-key">Email</span><span class="kv-val">${escapeHtml(pi.email)}</span></div>
                        <div class="kv-row"><span class="kv-key">Phone</span><span class="kv-val">${escapeHtml(pi.phone || "Not provided")}</span></div>
                        <div class="kv-row"><span class="kv-key">Address</span><span class="kv-val">${escapeHtml(pi.address || "Not provided")}</span></div>
                    </div>
                </div>
            `
            : "";

        appEl.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Privacy &amp; Consent Center</h1>
                        <p>Review your pseudonymous identity, consent timestamp, and data retention lifecycle.</p>
                    </div>
                    <span class="badge ${currentMeta.badgeClass}">Active: ${currentMeta.code}</span>
                </div>

                <div class="stats-grid">
                    <div class="stat-card">
                        <div class="stat-label">Pseudonymous UID</div>
                        <div class="stat-value mono" style="font-size:0.85rem;">${escapeHtml(consentData.user_uid)}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Consent Updated</div>
                        <div class="stat-value" style="font-size:0.95rem;">${escapeHtml(formatDateTime(consentData.consent_updated_at))}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Active Orders</div>
                        <div class="stat-value">${consentData.active_order_count}</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-label">Checkout Status</div>
                        <div class="stat-value" style="color:${consentData.checkout_allowed ? "var(--success)" : "var(--ink-secondary)"};">
                            ${consentData.checkout_allowed ? "Enabled" : "Update consent"}
                        </div>
                    </div>
                </div>

                <div class="banner ${bannerType}">
                    <div>
                        <strong>Current Retention Policy (${currentMeta.code})</strong>
                        ${escapeHtml(consentData.policy_summary)}
                    </div>
                </div>

                <div class="split-layout">
                    <div class="card">
                        <div class="card-header">
                            <div>
                                <h2 class="card-title">Update Consent Choice</h2>
                                <p class="card-subtitle">Changes apply only when you explicitly click Save below.</p>
                            </div>
                        </div>
                        <form id="consent-update-form">
                            <div class="consent-options">
                                ${renderConsentCardOptions("consent_update", consentData.consent_type)}
                            </div>
                            <div style="margin-top:18px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;">
                                <button type="submit" class="btn btn-primary" id="btn-save-consent" disabled>
                                    Save Consent Preference
                                </button>
                                <span id="consent-dirty-note" style="font-size:0.82rem;color:var(--ink-muted);">
                                    No unsaved changes.
                                </span>
                            </div>
                        </form>
                    </div>

                    <div>
                        ${personalInfoCard}
                        <div class="card">
                            <div class="card-header">
                                <div>
                                    <h2 class="card-title">Privacy Audit Log</h2>
                                    <p class="card-subtitle">Non-PII ledger linked strictly to your <span class="mono">user_uid</span>.</p>
                                </div>
                            </div>
                            <div class="audit-list">${eventsHtml}</div>
                        </div>
                    </div>
                </div>

                <div class="card danger-zone">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">Delete My Data</h2>
                            <p class="card-subtitle">Permanently erase your personal information and delivery records from the active database while preserving non-personal order history.</p>
                        </div>
                        <button type="button" class="btn btn-danger-solid" id="btn-open-delete-modal">
                            Delete My Data
                        </button>
                    </div>
                    <div class="erasure-grid" style="margin-bottom:0;">
                        <div class="erasure-box delete-box">
                            <strong>Erased &amp; revoked immediately</strong>
                            <ul>
                                <li><span class="mono">personal_information</span> row</li>
                                <li><span class="mono">order_delivery_info</span> snapshots</li>
                                <li>All active sessions</li>
                            </ul>
                        </div>
                        <div class="erasure-box keep-box">
                            <strong>Preserved for integrity (non-PII)</strong>
                            <ul>
                                <li>Pseudonymous <span class="mono">user_uid</span></li>
                                <li><span class="mono">orders</span> &amp; <span class="mono">order_items</span></li>
                                <li>Privacy-safe <span class="mono">audit_logs</span></li>
                            </ul>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const form = document.getElementById("consent-update-form");
        const saveBtn = document.getElementById("btn-save-consent");
        const dirtyNote = document.getElementById("consent-dirty-note");

        bindConsentOptionHighlights(form, "consent_update", (nextVal) => {
            const changed = nextVal !== consentData.consent_type;
            saveBtn.disabled = !changed;
            dirtyNote.textContent = changed
                ? `Ready to switch from ${consentData.consent_type} to ${nextVal}.`
                : "No unsaved changes.";
        });

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            const nextVal = form.querySelector('input[name="consent_update"]:checked')?.value;
            if (!nextVal || nextVal === consentData.consent_type) return;

            saveBtn.disabled = true;
            saveBtn.textContent = "Saving...";
            try {
                const res = await api.updateConsent(nextVal);
                if (res.data?.auto_deletion?.executed) {
                    state.lastDeletionResult = res.data.auto_deletion;
                    state.user = null;
                    state.personalInfo = null;
                    updateNavbar();
                    showToast("ONCE consent triggered automatic personal-data deletion.", "success");
                    window.location.hash = "#/deleted";
                    return;
                }
                // Refresh profile so retention_status reflects latest DB state
                const meRes = await api.me();
                state.user = meRes.data.user;
                state.personalInfo = meRes.data.personal_information;
                showToast(`Consent updated to ${nextVal}.`, "success");
                renderConsentView();
            } catch (err) {
                showToast(err.message, "error");
                saveBtn.disabled = false;
                saveBtn.textContent = "Save Consent Preference";
            }
        });

        document.getElementById("btn-open-delete-modal")?.addEventListener("click", () => {
            privacyUI.openDeleteConfirmModal(consentData, (deletionResult) => {
                state.lastDeletionResult = deletionResult;
                state.user = null;
                state.personalInfo = null;
                updateNavbar();
                showToast("Personal data deleted and verified.", "success");
                window.location.hash = "#/deleted";
            });
        });
    }

    // ─── Helper: hydrate cart against live catalog ─────────────────────────────
    async function loadHydratedCart() {
        const rawItems = cart.getItems();
        if (rawItems.length === 0) return [];
        const res = await api.listProducts();
        const productMap = new Map(res.data.products.map((p) => [Number(p.id), p]));

        const hydrated = [];
        for (const item of rawItems) {
            const product = productMap.get(item.product_id);
            if (!product) {
                cart.removeItem(item.product_id);
                continue;
            }
            const clampedQty = Math.min(item.quantity, Math.max(Number(product.stock) || 0, 1));
            hydrated.push({
                product,
                quantity: clampedQty,
                lineTotal: Number(product.price) * clampedQty
            });
        }
        return hydrated;
    }

    // ─── View 6: Cart ──────────────────────────────────────────────────────────
    async function renderCartView() {
        setLoading("Loading cart...");
        let lines;
        try {
            lines = await loadHydratedCart();
        } catch (err) {
            appEl.innerHTML = `<div class="container"><div class="banner banner-danger">${escapeHtml(err.message)}</div></div>`;
            return;
        }

        if (lines.length === 0) {
            appEl.innerHTML = `
                <div class="container">
                    <div class="page-header"><h1>Your cart</h1></div>
                    <div class="empty-state">
                        <h2>Your cart is empty</h2>
                        <p>Browse our privacy-first catalog and add items to get started.</p>
                        <a href="#/" class="btn btn-dark">Explore Products</a>
                    </div>
                </div>
            `;
            return;
        }

        const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
        const itemCount = lines.reduce((sum, l) => sum + l.quantity, 0);
        const consentType = state.user?.consent_type;

        let ctaHtml;
        if (!isAuthenticated()) {
            ctaHtml = `
                <div class="banner banner-info" style="margin-top:14px;">
                    <div><strong>Sign in to checkout</strong>Your cart stays in this browser while you sign in or create an account.</div>
                </div>
                <a href="#/login?return=checkout" class="btn btn-dark btn-lg btn-block">Sign In to Checkout</a>
                <a href="#/register?return=checkout" class="btn btn-outline btn-block" style="margin-top:8px;">Create Account</a>
            `;
        } else if (consentType !== "ONCE" && consentType !== "STORE") {
            ctaHtml = `
                <div class="banner banner-info" style="margin-top:14px;">
                    <div><strong>Consent choice needs updating</strong>Select ONCE or STORE to continue to checkout.</div>
                </div>
                <button type="button" class="btn btn-dark btn-lg btn-block" disabled>Checkout unavailable</button>
                <a href="#/consent" class="btn btn-primary btn-block" style="margin-top:8px;">Update Consent Mode</a>
            `;
        } else {
            ctaHtml = `
                <div class="banner ${consentType === "ONCE" ? "banner-warn" : "banner-success"}" style="margin-top:14px;">
                    <div>
                        <strong>${consentType} consent active</strong>
                        ${
                            consentType === "ONCE"
                                ? "Delivery info will be retained only while active orders need shipping."
                                : "Delivery info will be stored separately from order history."
                        }
                    </div>
                </div>
                <a href="#/checkout" class="btn btn-primary btn-lg btn-block">Proceed to Checkout</a>
            `;
        }

        const itemsHtml = lines
            .map(({ product, quantity, lineTotal }) => {
                const stock = Number(product.stock) || 0;
                return `
                    <div class="cart-item">
                        <a href="#/product/${product.id}">
                            <img src="${escapeHtml(product.image_url)}" alt="${escapeHtml(product.name)}" />
                        </a>
                        <div>
                            <div class="cart-item-title">
                                <a href="#/product/${product.id}">${escapeHtml(product.name)}</a>
                            </div>
                            <div class="cart-item-meta">${formatCurrency(product.price)} each · ${stock} in stock</div>
                        </div>
                        <div class="cart-item-actions">
                            <span class="price">${formatCurrency(lineTotal)}</span>
                            <div style="display:flex;align-items:center;gap:8px;">
                                <div class="qty-stepper">
                                    <button type="button" data-cart-dec="${product.id}" data-qty="${quantity}" data-stock="${stock}">&minus;</button>
                                    <span>${quantity}</span>
                                    <button type="button" data-cart-inc="${product.id}" data-qty="${quantity}" data-stock="${stock}">+</button>
                                </div>
                                <button type="button" class="btn btn-ghost btn-sm" data-cart-remove="${product.id}">Remove</button>
                            </div>
                        </div>
                    </div>
                `;
            })
            .join("");

        appEl.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Your cart</h1>
                        <p>${itemCount} item(s) — live prices verified on the server at checkout.</p>
                    </div>
                    <button type="button" class="btn btn-ghost btn-sm" id="btn-clear-cart">Clear Cart</button>
                </div>

                <div class="split-layout">
                    <div class="cart-list">${itemsHtml}</div>
                    <div class="card">
                        <h2 class="card-title" style="margin-bottom:14px;">Order Summary</h2>
                        <div class="summary-row"><span>Items (${itemCount})</span><span>${formatCurrency(subtotal)}</span></div>
                        <div class="summary-row"><span>Shipping</span><span style="color:var(--success);font-weight:600;">Free</span></div>
                        <div class="summary-row total"><span>Estimated Total</span><span>${formatCurrency(subtotal)}</span></div>
                        ${ctaHtml}
                    </div>
                </div>
            </div>
        `;

        document.getElementById("btn-clear-cart")?.addEventListener("click", () => {
            cart.clear();
            renderCartView();
        });

        appEl.querySelectorAll("[data-cart-dec]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const pid = Number(btn.getAttribute("data-cart-dec"));
                const qty = Number(btn.getAttribute("data-qty"));
                const stock = Number(btn.getAttribute("data-stock"));
                cart.setQuantity(pid, qty - 1, stock);
                renderCartView();
            });
        });

        appEl.querySelectorAll("[data-cart-inc]").forEach((btn) => {
            btn.addEventListener("click", () => {
                const pid = Number(btn.getAttribute("data-cart-inc"));
                const qty = Number(btn.getAttribute("data-qty"));
                const stock = Number(btn.getAttribute("data-stock"));
                if (qty < stock) {
                    cart.setQuantity(pid, qty + 1, stock);
                    renderCartView();
                } else {
                    showToast(`Only ${stock} unit(s) available.`, "warn");
                }
            });
        });

        appEl.querySelectorAll("[data-cart-remove]").forEach((btn) => {
            btn.addEventListener("click", () => {
                cart.removeItem(Number(btn.getAttribute("data-cart-remove")));
                renderCartView();
            });
        });
    }

    // ─── View 7: Checkout ──────────────────────────────────────────────────────
    async function renderCheckoutView() {
        if (!isAuthenticated()) {
            showToast("Please sign in to proceed to checkout.", "warn");
            window.location.hash = "#/login?return=checkout";
            return;
        }

        if (state.user.consent_type !== "ONCE" && state.user.consent_type !== "STORE") {
            appEl.innerHTML = `
                <div class="container">
                    <div class="empty-state">
                        <span class="badge badge-restricted" style="margin-bottom:12px;">Consent update required</span>
                        <h2>Choose a current consent option to continue</h2>
                        <p>Your existing consent choice has not been changed. Select ONCE or STORE to place an order.</p>
                        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
                            <a href="#/consent" class="btn btn-primary">Manage Consent</a>
                            <a href="#/cart" class="btn btn-outline">Back to Cart</a>
                        </div>
                    </div>
                </div>
            `;
            return;
        }

        setLoading("Preparing checkout...");
        let lines;
        try {
            lines = await loadHydratedCart();
        } catch (err) {
            appEl.innerHTML = `<div class="container"><div class="banner banner-danger">${escapeHtml(err.message)}</div></div>`;
            return;
        }

        if (lines.length === 0) {
            appEl.innerHTML = `
                <div class="container">
                    <div class="empty-state">
                        <h2>No items to check out</h2>
                        <p>Add a product to your cart before checking out.</p>
                        <a href="#/" class="btn btn-dark">Browse Products</a>
                    </div>
                </div>
            `;
            return;
        }

        const total = lines.reduce((sum, l) => sum + l.lineTotal, 0);
        const pi = state.personalInfo || {};
        const isOnce = state.user.consent_type === "ONCE";

        appEl.innerHTML = `
            <div class="container">
                <a href="#/cart" class="back-link">&larr; Back to Cart</a>
                <div class="page-header">
                    <div>
                        <h1>Checkout</h1>
                        <p>Delivery details are stored separately in <span class="mono">order_delivery_info</span>, keeping order history pseudonymous.</p>
                    </div>
                    <span class="badge ${CONSENT_META[state.user.consent_type].badgeClass}">
                        ${state.user.consent_type} Consent
                    </span>
                </div>

                <div class="banner ${isOnce ? "banner-warn" : "banner-success"}">
                    <div>
                        <strong>${isOnce ? "ONCE mode active — Temporary Retention" : "STORE mode active — Retained Profile"}</strong>
                        ${
                            isOnce
                                ? "Your delivery information will remain available while any active order needs delivery, then become eligible for deletion once all active orders are delivered."
                                : "Your delivery information stays saved in your separate personal information record until you request deletion."
                        }
                    </div>
                </div>

                <div class="split-layout">
                    <form id="checkout-form" class="card" novalidate>
                        <h2 class="card-title" style="margin-bottom:14px;">Delivery Details</h2>
                        <div id="checkout-error" class="banner banner-danger hidden"></div>

                        <div class="form-group">
                            <label class="form-label" for="co-name">Recipient name</label>
                            <input class="form-control" id="co-name" name="recipient_name" type="text" required value="${escapeHtml(pi.name || "")}" />
                            <span class="field-error" data-err="recipient_name"></span>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="co-phone">Phone number</label>
                            <input class="form-control" id="co-phone" name="phone" type="tel" required value="${escapeHtml(pi.phone || "")}" placeholder="+1 555 234 5678" />
                            <span class="field-error" data-err="phone"></span>
                        </div>

                        <div class="form-group">
                            <label class="form-label" for="co-address">Delivery address</label>
                            <textarea class="form-control" id="co-address" name="delivery_address" required placeholder="Street, apartment, city, postal code">${escapeHtml(pi.address || "")}</textarea>
                            <span class="field-error" data-err="delivery_address"></span>
                        </div>

                        <button type="submit" class="btn btn-primary btn-lg btn-block" id="btn-place-order">
                            Place Order · ${formatCurrency(total)}
                        </button>
                    </form>

                    <div class="card">
                        <h2 class="card-title" style="margin-bottom:14px;">Order Items</h2>
                        ${lines
                            .map(
                                ({ product, quantity, lineTotal }) => `
                                    <div class="order-item-row">
                                        <div>
                                            <strong>${escapeHtml(product.name)}</strong>
                                            <div class="audit-meta">Qty ${quantity} &times; ${formatCurrency(product.price)}</div>
                                        </div>
                                        <span class="price" style="font-size:0.95rem;">${formatCurrency(lineTotal)}</span>
                                    </div>
                                `
                            )
                            .join("")}
                        <div class="summary-row total">
                            <span>Total (server-verified)</span>
                            <span>${formatCurrency(total)}</span>
                        </div>
                    </div>
                </div>
            </div>
        `;

        const form = document.getElementById("checkout-form");
        const errorBox = document.getElementById("checkout-error");

        form.addEventListener("submit", async (e) => {
            e.preventDefault();
            errorBox.classList.add("hidden");
            form.querySelectorAll("[data-err]").forEach((el) => (el.textContent = ""));

            const submitBtn = document.getElementById("btn-place-order");
            submitBtn.disabled = true;
            submitBtn.textContent = "Placing order...";

            try {
                const res = await api.createOrder({
                    items: lines.map((l) => ({
                        product_id: l.product.id,
                        quantity: l.quantity
                    })),
                    delivery: {
                        recipient_name: form.recipient_name.value.trim(),
                        phone: form.phone.value.trim(),
                        delivery_address: form.delivery_address.value.trim()
                    }
                });
                cart.clear();
                const meRes = await api.me();
                state.user = meRes.data.user;
                state.personalInfo = meRes.data.personal_information;
                showToast(`Order ${res.data.order.order_uid} placed!`, "success");
                window.location.hash = "#/orders";
            } catch (err) {
                errorBox.innerHTML = `<div><strong>Checkout failed</strong>${escapeHtml(err.message)}</div>`;
                errorBox.classList.remove("hidden");
                if (err.details && typeof err.details === "object") {
                    Object.entries(err.details).forEach(([field, msg]) => {
                        const slot = form.querySelector(`[data-err="${field}"]`);
                        if (slot) slot.textContent = msg;
                    });
                }
            } finally {
                submitBtn.disabled = false;
                submitBtn.textContent = `Place Order · ${formatCurrency(total)}`;
            }
        });
    }

    // ─── View 8: Order History ─────────────────────────────────────────────────
    function renderOrderProgress(status) {
        if (status === "CANCELLED") {
            return `<div class="banner banner-danger" style="margin:12px 0;"><div><strong>Order Cancelled</strong>Product stock has been restored automatically.</div></div>`;
        }
        const steps = ["PLACED", "PROCESSING", "SHIPPED", "DELIVERED"];
        const idx = steps.indexOf(status);
        return `
            <div class="order-progress">
                ${steps
                    .map((step, i) => {
                        const cls = i < idx ? "done" : i === idx ? "current" : "";
                        return `<div class="progress-step ${cls}">${step}</div>`;
                    })
                    .join("")}
            </div>
        `;
    }

    async function renderOrdersView() {
        if (!isAuthenticated()) {
            window.location.hash = "#/login";
            return;
        }

        setLoading("Loading order history...");
        let orders = [];
        let consentInfo = null;
        try {
            const [ordersRes, consentRes] = await Promise.all([
                api.listOrders(),
                api.getConsent()
            ]);
            orders = ordersRes.data.orders;
            consentInfo = consentRes.data;
        } catch (err) {
            appEl.innerHTML = `<div class="container"><div class="banner banner-danger">${escapeHtml(err.message)}</div></div>`;
            return;
        }

        const retentionKey = String(consentInfo.retention_status || "ACTIVE").toLowerCase();
        const retentionLabel =
            RETENTION_LABELS[consentInfo.retention_status] || consentInfo.retention_status;

        const summaryHtml = `
            <div class="stats-grid">
                <div class="stat-card">
                    <div class="stat-label">Total Orders</div>
                    <div class="stat-value">${orders.length}</div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Active Orders</div>
                    <div class="stat-value">${consentInfo.active_order_count}</div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Consent Mode</div>
                    <div class="stat-value">${escapeHtml(consentInfo.consent_type)}</div>
                </div>
                <div class="stat-card">
                    <div class="stat-label">Data Retention</div>
                    <div class="stat-value" style="font-size:0.86rem;">
                        <span class="badge badge-${escapeHtml(retentionKey)}">${escapeHtml(retentionLabel)}</span>
                    </div>
                </div>
            </div>
        `;

        const onceBanner =
            consentInfo.consent_type === "ONCE"
                ? `
                    <div class="banner banner-warn">
                        <div>
                            <strong>ONCE Retention Lifecycle</strong>
                            ${escapeHtml(consentInfo.policy_summary)}
                        </div>
                    </div>
                `
                : "";

        if (orders.length === 0) {
            appEl.innerHTML = `
                <div class="container">
                    <div class="page-header">
                        <div>
                            <h1>Order history</h1>
                            <p>Pseudonymous order records stay preserved separately from removable delivery data.</p>
                        </div>
                    </div>
                    ${summaryHtml}
                    <div class="empty-state">
                        <h2>No orders yet</h2>
                        <p>When you place an order, it will appear here with real-time delivery status tracking.</p>
                        <a href="#/" class="btn btn-dark">Shop Now</a>
                    </div>
                </div>
            `;
            return;
        }

        const ordersHtml = orders
            .map((order) => {
                const statusKey = order.status.toLowerCase();
                const itemsHtml = order.items
                    .map(
                        (item) => `
                            <div class="order-item-row">
                                <div>
                                    <strong>${escapeHtml(item.product_name)}</strong>
                                    <div class="audit-meta">Qty ${item.quantity} &times; ${formatCurrency(item.unit_price)}</div>
                                </div>
                                <span class="mono" style="font-weight:600;">${formatCurrency(item.line_total)}</span>
                            </div>
                        `
                    )
                    .join("");

                const deliveryHtml = order.delivery_info
                    ? `
                        <div class="delivery-box">
                            <div class="delivery-box-title">Delivery Info (order_delivery_info)</div>
                            <div><strong>${escapeHtml(order.delivery_info.recipient_name)}</strong></div>
                            <div>${escapeHtml(order.delivery_info.phone)}</div>
                            <div style="color:var(--ink-secondary);margin-top:3px;">${escapeHtml(order.delivery_info.delivery_address)}</div>
                        </div>
                    `
                    : `
                        <div class="delivery-box">
                            <div class="delivery-box-title">Delivery Info</div>
                            <div style="color:var(--ink-muted);">No delivery record stored for this order.</div>
                        </div>
                    `;

                const actionButtons = (order.allowed_transitions || [])
                    .map((nextStatus) => {
                        const isCancel = nextStatus === "CANCELLED";
                        const label =
                            nextStatus === "PROCESSING"
                                ? "Advance to Processing"
                                : nextStatus === "SHIPPED"
                                  ? "Advance to Shipped"
                                  : nextStatus === "DELIVERED"
                                    ? "Mark Delivered"
                                    : "Cancel Order";
                        return `
                            <button
                                type="button"
                                class="btn btn-sm ${isCancel ? "btn-danger" : "btn-outline"}"
                                data-order-uid="${escapeHtml(order.order_uid)}"
                                data-next-status="${nextStatus}"
                            >
                                ${label}
                            </button>
                        `;
                    })
                    .join("");

                return `
                    <article class="order-card">
                        <div class="order-top">
                            <div>
                                <div class="order-uid">${escapeHtml(order.order_uid)}</div>
                                <div class="order-date">
                                    Placed ${escapeHtml(formatDateTime(order.created_at))}
                                    ${order.delivered_at ? ` · Delivered ${escapeHtml(formatDateTime(order.delivered_at))}` : ""}
                                </div>
                            </div>
                            <div style="display:flex;align-items:center;gap:12px;">
                                <span class="badge badge-${statusKey}">${escapeHtml(order.status)}</span>
                                <span class="price">${formatCurrency(order.total_amount)}</span>
                            </div>
                        </div>
                        ${renderOrderProgress(order.status)}
                        <div class="order-body-grid">
                            <div>${itemsHtml}</div>
                            ${deliveryHtml}
                        </div>
                        ${
                            actionButtons
                                ? `
                                    <div class="order-actions">
                                        <span class="audit-meta">Demo fulfillment controls (tracks ONCE retention live)</span>
                                        <div class="order-action-buttons">${actionButtons}</div>
                                    </div>
                                `
                                : ""
                        }
                    </article>
                `;
            })
            .join("");

        appEl.innerHTML = `
            <div class="container">
                <div class="page-header">
                    <div>
                        <h1>Order history</h1>
                        <p>Pseudonymous order records stay preserved separately from removable delivery data.</p>
                    </div>
                    <a href="#/consent" class="btn btn-outline btn-sm">View Privacy Center</a>
                </div>
                ${summaryHtml}
                ${onceBanner}
                <div class="orders-list">${ordersHtml}</div>
            </div>
        `;

        appEl.querySelectorAll("[data-next-status]").forEach((btn) => {
            btn.addEventListener("click", async () => {
                const orderUid = btn.getAttribute("data-order-uid");
                const nextStatus = btn.getAttribute("data-next-status");
                btn.disabled = true;
                try {
                    const res = await api.updateOrderStatus(orderUid, nextStatus);
                    if (res.data?.auto_deletion?.executed) {
                        state.lastDeletionResult = res.data.auto_deletion;
                        state.user = null;
                        state.personalInfo = null;
                        updateNavbar();
                        showToast(`Order ${nextStatus}. Personal data automatically deleted under ONCE consent.`, "success");
                        window.location.hash = "#/deleted";
                        return;
                    }
                    const extra =
                        res.data.retention_status === "REQUIRED_FOR_DELIVERY"
                            ? " Delivery data retained for remaining active orders."
                            : "";
                    showToast(`Order updated to ${nextStatus}.${extra}`, "success");
                    const meRes = await api.me();
                    state.personalInfo = meRes.data.personal_information;
                    renderOrdersView();
                } catch (err) {
                    showToast(err.message, "error");
                    btn.disabled = false;
                }
            });
        });
    }

    // ─── Router ────────────────────────────────────────────────────────────────
    async function router() {
        if (!state.authChecked) {
            await checkSession();
        }
        updateNavbar();

        const hash = window.location.hash || "#/";
        const route = hash.split("?")[0];
        window.scrollTo({ top: 0, behavior: "instant" });

        if (route === "#/" || route === "") {
            await renderCatalogView();
        } else if (route.startsWith("#/product/")) {
            const productId = route.slice("#/product/".length);
            await renderProductDetailView(productId);
        } else if (route === "#/register") {
            renderRegisterView();
        } else if (route === "#/login") {
            renderLoginView();
        } else if (route === "#/consent") {
            await renderConsentView();
        } else if (route === "#/cart") {
            await renderCartView();
        } else if (route === "#/checkout") {
            await renderCheckoutView();
        } else if (route === "#/orders") {
            await renderOrdersView();
        } else if (route === "#/deleted") {
            privacyUI.renderDeletedSuccessView(appEl, state.lastDeletionResult);
        } else if (route === "#/admin") {
            await privacyUI.renderAdminView(appEl);
        } else if (route === "#/auditor") {
            await privacyUI.renderAuditorView(appEl);
        } else {
            await renderCatalogView();
        }
    }

    window.addEventListener("hashchange", router);
    window.addEventListener("cp:cart-updated", updateNavbar);
    document.addEventListener("DOMContentLoaded", router);
})();
