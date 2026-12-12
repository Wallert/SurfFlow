# Developing SurfFlow

[Overview](../README.md) · [Testing](TESTING.md) · [Release checklist](../release/RELEASE_CHECKLIST.md)

## Run locally

Load the repository root as an unpacked extension from the browser’s extensions page. The extension runs directly from the checked-out files. Node.js is only needed for tests and packaging. After changing the background worker, reload the extension and reopen its settings.

## Project map

| Area | Files |
| --- | --- |
| Version, permissions and entry points | [manifest.json](../manifest.json) |
| Worker startup, browser events and command queue | [background.js](../background.js) |
| Applying and restoring proxy rules, toolbar state | [routing.js](../src/background/routing.js), [toolbar.js](../src/background/toolbar.js) |
| Profiles, connection tests, automatic detection and backup restore | [src/background](../src/background/) |
| Domain and server validation, PAC rules and backup formats | [common.js](../src/shared/common.js) |
| Popup | [popup.html](../popup.html), [src/popup](../src/popup/) |
| Profile editor and settings controls | [options.html](../options.html), [options.js](../src/options/options.js) |
| Bulk site editing, import and export | [sites.js](../src/options/sites.js) |
| Theme controls and colours | [theme.js](../src/shared/theme.js), [theme.css](../src/shared/theme.css) |
| English and Ukrainian strings | [Settings](../src/options/strings.js), [popup](../src/popup/strings.js) |
| Packaging and tests | [scripts](../scripts/), [tests](../tests/), [GitHub Actions](../.github/workflows/checks.yml) |

## How a routing change works

1. The popup or settings page sends a command with `chrome.runtime.sendMessage`.
2. The worker queues updates, validates the data and saves it. It applies the requested settings and checks the effective browser configuration. If that fails, it attempts to restore the previous state.
3. The proxy auto-configuration (PAC) script matches whole domain labels and their subdomains. Unlisted hosts use `DIRECT`.
4. The worker normally saves the verified status under `proxyStatus` in local storage. If the write fails, the popup and toolbar use `routingStatusFallback` in session storage. The next successful status write clears that fallback.
5. Once a write succeeds, the UI finishes the operation. If refreshing profiles fails, retrying only reads the saved profiles.

## Build a package

Use Node.js 22 or 24. Run `npm run release` to check the code and create the ZIP, SHA-256 checksum and file inventory in `dist/`. Without npm, run `node scripts/check.cjs` first and then `node scripts/package-release.cjs` if the checks pass.

The archive contains only paths in `FILES` in [package-release.cjs](../scripts/package-release.cjs). Add each new runtime file there. The syntax check automatically covers JavaScript in that list.

Match each [validation report](../release/validation/) to the archive version and SHA-256 before relying on its results.
