# Testing SurfFlow

[Development](DEVELOPMENT.md) · [Release checklist](../release/RELEASE_CHECKLIST.md)

## Local checks

From the repository root, run `npm run check` or `node scripts/check.cjs` with Node.js 22 or 24. The script checks syntax and runs every `tests/*.test.cjs` file. A failed check returns a nonzero exit code.

## Browser checks

Install Playwright and a test browser if needed. For a local setup, run `npm install --no-save --package-lock=false playwright` followed by `npx playwright install chromium`. The protocol tests also need OpenSSL.

| Command | Coverage |
| --- | --- |
| `npm run test:ui` | Popup and settings with a simulated browser API, including failed reads after successful writes, theme changes and long proxy lists |
| `npm run test:extension` | Unpacked extension, local proxy, saved profiles, shared theme preference and the browser storage quota |
| `npm run test:toolbar` | Site counts, status indicators and changes in proxy control |
| `npm run test:matrix` | HTTP, HTTPS, SOCKS4, SOCKS5, worker restarts and restoration of routing rules |

To run the checks with installed Chrome on Windows, use PowerShell. To repeat them in Edge, set both browser paths to the location of `msedge.exe`.

```powershell
$env:UI_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:EXTENSION_BROWSER = $env:UI_BROWSER
$env:OPENSSL_PATH = 'C:\Program Files\Git\usr\bin\openssl.exe'

node tests/browser-smoke.cjs
node tests/extension-smoke.cjs
node tests/toolbar-smoke.cjs
node tests/proxy-matrix.cjs
```

Set `EXTENSION_ROOT` to the extracted release folder for the three real extension tests. It defaults to the repository root. The simulated UI test always uses the working tree. For extra screenshots, create a directory and set `SCREENSHOT_DIR` to its path.

Browser checks use isolated temporary profiles. The quota test fills storage in its disposable profile. Local servers exercise the protocols. Check your own external provider separately using **Test** in the settings page.
