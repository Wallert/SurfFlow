# SurfFlow — Per-site proxy routing

[![Build status](https://github.com/Wallert/SurfFlow/actions/workflows/checks.yml/badge.svg?branch=main)](https://github.com/Wallert/SurfFlow/actions/workflows/checks.yml)
[![Version 1.1.0](https://img.shields.io/badge/version-1.1.0-007ec6)](docs/CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-805ad5)](LICENSE)

Choose which sites use your proxy. Add `example.com` once to cover the domain and all its subdomains. Other sites connect directly.

[![Download ZIP](https://img.shields.io/badge/Download_ZIP-087f68?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Wallert/SurfFlow/archive/refs/heads/main.zip) &nbsp; **[Installation guide](#install)** · [Privacy](release/PRIVACY.md)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/proxies-dark.png">
  <img src="docs/images/proxies-light.png" alt="SurfFlow settings showing three saved proxy profiles, the active server and two toolbar indicators.">
</picture>

## ✨ Features

- Add the current site from the popup or paste a list of domains into **Site List**.
- Save multiple proxy profiles and switch the active server from the toolbar.
- Test a connection before saving it and see the exit country when available.
- Show a domain count or a status dot on the toolbar icon.
- Switch between [light](docs/images/proxies-light.png) and [dark](docs/images/proxies-dark.png) themes with the moon or sun button. Both the popup and settings remember your choice.
- Use SurfFlow in English or Ukrainian.

<a id="install"></a>
## 🚀 Getting started

SurfFlow works in Chrome and Edge. Bring your own **HTTP, HTTPS, SOCKS4 or SOCKS5** proxy. HTTP and HTTPS profiles support a username and password.

1. [Download the ZIP](https://github.com/Wallert/SurfFlow/archive/refs/heads/main.zip) and extract it to a folder you plan to keep.
2. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the folder containing `manifest.json`.
4. Open SurfFlow settings. If the interface is in Ukrainian, click **UA** to switch to English.
5. Choose **Proxy Servers → Add Proxy**, enter your server details and save. Click **Make Active** if another profile is selected.
6. Visit a site, open the SurfFlow popup, click **Add site to the list** and turn SurfFlow on.

> [!TIP]
> **Auto-Detect** is on by default. After certain connection failures, such as a DNS error or timeout, SurfFlow can add the domain to your saved list and retry through the proxy. Turn it off in the popup if you prefer to choose every site yourself.

<details>
<summary>Preview the proxy editor in dark mode</summary>

![The Add Proxy form above the full-width list of saved profiles.](docs/images/new-proxy-dark.png)

</details>

## 💾 Backups and privacy

In **Site List**, choose **Export (.json)** to save profiles and domains. Use **Import (.json)** to preview a backup. **Apply backup** replaces your current profiles and domains, then turns SurfFlow off.

Usernames and passwords stay out of the backup. SurfFlow stores them locally without its own encryption. After restoring, re-enter credentials where needed and check the active profile before turning SurfFlow back on. [Read the privacy notice](release/PRIVACY.md).

## 🛠️ Built with

HTML · CSS · JavaScript · Manifest V3 · [Fredoka and Nunito](fonts/README.md)

## 📚 Documentation

[Privacy](release/PRIVACY.md) · [Release notes](release/GITHUB_RELEASE.md)

Available in Ukrainian — [User guide](docs/USER_GUIDE.md) · [Development](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) · [Changelog](docs/CHANGELOG.md)

## 📜 License

SurfFlow code is available under the [MIT License](LICENSE) © 2026 Vitalii (Wallert).

The bundled [Fredoka](fonts/Fredoka-OFL.txt) and [Nunito](fonts/Nunito-OFL.txt) fonts retain their SIL Open Font Licenses. The [Public Suffix List](public_suffix_list.dat) is distributed under [MPL 2.0](https://mozilla.org/MPL/2.0/).
