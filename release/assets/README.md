# SurfFlow release images

These images use demonstration data from an isolated test profile. The extension ZIP excludes them. The [128 px icon](../../icons/icon128.png) is shared with the extension.

| Image | Contents |
| --- | --- |
| [Promotion](promo-440x280.png) | 440 × 280 graphic with the SurfFlow logo |
| [Proxy profiles](01-proxy-en-1280x800.png) | Editor and a successful connection test against a local server |
| [Site list](02-sites-en-1280x800.png) | Example domains and export options |
| [Backup](03-backup-en-1280x800.png) | Preview of a sample JSON backup before applying it |

Run `node scripts/capture-store.cjs` with Playwright, OpenSSL and a supported test browser to refresh the images. See the [testing guide](../../docs/TESTING.md) for environment variables. Temporary layout checks go to `test-results/store/` by default.

The proxy port is temporary. The example backup uses a local endpoint for demonstration. No external Tor connection is tested.
