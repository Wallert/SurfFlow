# Release images for SurfFlow 1.0.9

Prepared 5 October 2026. These files are excluded from the extension ZIP.

- `icon-128.png`: the existing extension icon, copied without changes, 128 × 128.
- `promo-440x280.png`: 440 × 280 promotional image using the existing logo, type and palette.
- `01-proxy-en-1280x800.png`: real extension settings and a successful local-fixture diagnostic.
- `02-sites-en-1280x800.png`: real site-list interface with demonstration domains.
- `03-backup-en-1280x800.png`: real backup preview; importing this example has not been applied.

Screenshots use a separate Chrome profile and local test data. The displayed server is an ephemeral loopback fixture, not a supplied proxy service. The backup example shows a conventional Tor Browser endpoint; it is demonstration data, not evidence of a tested Tor connection. No user profile or real credentials appear.

Regenerate with Playwright, OpenSSL and a supported test browser:

```powershell
node scripts/capture-store.cjs
```

`EXTENSION_BROWSER`, `OPENSSL_PATH` and optional `SCREENSHOT_DIR` work as documented in the [testing guide](../../docs/TESTING.md).
