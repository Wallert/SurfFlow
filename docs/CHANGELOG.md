# SurfFlow changelog

[Overview](../README.md) · [Testing](TESTING.md) · [Releases](https://github.com/Wallert/SurfFlow/releases)

## 1.1.1 — 12 December 2026

- Updated the MIT license, settings, screenshots and README to credit Wallert.
- Rewrote the user guide, development notes, test instructions and release checklist in English. The interface still supports both English and Ukrainian.
- Linked the README download button to the packaged extension. The ZIP contains the runtime files and license notices.
- Consolidated historical validation records and removed duplicate images.

[Validation report](../release/validation/1.1.1.json)

## 1.1.0 — 12 December 2026

- Moved saved profiles below the full-width proxy editor. Closing the editor returns keyboard focus to the selected profile.
- Added light and dark themes. The popup and settings share the preference. Light is the default.
- Added checks for theme persistence, language changes, contrast and navigation through long lists.
- Adopted the [MIT License](../LICENSE) for SurfFlow code and included it in the ZIP. Bundled fonts and the domain suffix list retain their original licenses.
- Introduced an English README with screenshots in both themes.

[Validation report](../release/validation/1.1.0.json)

## 1.0.18 — 12 December 2026

- Closed the backup preview after a successful restore. Retrying a failed refresh now keeps site edits made since the restore.
- Prevented a failed refresh after saving a new profile from leaving the creation form open and creating duplicates.
- Kept routing status consistent between the popup and toolbar when local storage fills up. Settings now display the installed version from the manifest.
- Grouped the worker, shared logic, styles and interface strings under `src/` while keeping extension entry points at the repository root.
- Added tests for failed reads, real browser quota limits, the version label and packaged UI assets.
- Preserved existing routes when testing a different server. Only `cloudflare.com` uses the temporary test route.

[Validation report](../release/validation/1.0.18.json)

## 1.0.17 and earlier

The [historical audit summary](audits/2026-12-03.md) records the three issues addressed in 1.0.18 and links to the original reports.
