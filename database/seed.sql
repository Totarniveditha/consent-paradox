-- Consent Paradox — Sample Product Catalog Seed
-- Executed automatically on startup ONLY when the products table is empty.

INSERT INTO products (name, category, description, price, image_url, stock, is_active) VALUES
(
    'Aegis Webcam Privacy Cover (3-Pack)',
    'Privacy',
    'Ultra-thin 0.6mm anodized aluminum camera shutters engineered for laptops, tablets, and external monitors. Slide open only when you choose to be seen.',
    14.99,
    '/assets/products/webcam-cover.svg',
    45,
    1
),
(
    'Faraday Signal-Blocking Phone Pouch',
    'Privacy',
    'Dual-layer conductive shielding sleeve blocks cellular, Wi-Fi, Bluetooth, GPS, and RFID signals instantly. Water-resistant ballistic weave exterior.',
    34.50,
    '/assets/products/faraday-pouch.svg',
    28,
    1
),
(
    'Nomad USB Data Blocker Duo',
    'Security',
    'Charge safely on public power outlets without risking juice-jacking or unauthorized data syncing. Physically severs USB data pins while passing fast charge power.',
    19.00,
    '/assets/products/usb-blocker.svg',
    60,
    1
),
(
    'Solstice Mechanical Keyboard (TKL)',
    'Workspace',
    'Compact tenkeyless mechanical keyboard with hot-swappable tactile switches, PBT matte keycaps, and wired USB-C connectivity with zero telemetry software required.',
    129.00,
    '/assets/products/keyboard.svg',
    18,
    1
),
(
    'Cipher Matte RFID Card Wallet',
    'Security',
    'Slim aerospace-grade aluminum cardholder storing up to 8 cards with integrated 13.56MHz RFID shielding and a quick-thumb eject tab.',
    48.00,
    '/assets/products/rfid-wallet.svg',
    35,
    1
),
(
    'Horizon 16" Anti-Spy Privacy Screen',
    'Privacy',
    'Micro-louver optical filter narrows display viewing angles to 30 degrees while cutting blue light and glare. Snap-on magnetic mounting for clean removal.',
    54.99,
    '/assets/products/privacy-screen.svg',
    22,
    1
),
(
    'Kanso Insulated Ceramic Tumbler',
    'Everyday',
    'Double-walled vacuum stainless vessel lined with pure ceramic interior for clean taste. Leakproof flip lid, 420ml capacity, warm forest matte finish.',
    32.00,
    '/assets/products/tumbler.svg',
    50,
    1
),
(
    'Vektor FIDO2 Hardware Security Key',
    'Security',
    'USB-C and NFC phishing-resistant security key supporting FIDO2, WebAuthn, and U2F. Keep cryptographic authentication offline and strictly under your physical control.',
    59.00,
    '/assets/products/security-key.svg',
    30,
    1
),
(
    'Linen Minimalist Desk Mat',
    'Workspace',
    'Generous 800 x 350mm woven acoustic desk mat with natural cork non-slip underside. Softens typing sound and frames a calm, distraction-free workspace.',
    38.00,
    '/assets/products/desk-mat.svg',
    40,
    1
),
(
    'Vault Recycled Canvas Backpack',
    'Everyday',
    'Structured 20L commuter pack crafted from weatherproof recycled canvas with a hidden back-panel pocket, padded 16" laptop cradle, and quiet magnetic clasps.',
    89.00,
    '/assets/products/backpack.svg',
    15,
    1
);
