# SurfFlow — Privacy Policy

Updated 12 December 2026. This notice accompanies the GitHub release.

SurfFlow routes selected website domains through a proxy server chosen by the user. It does not include analytics, advertising, telemetry or a developer-operated data collection endpoint.

## Data processed on your device

The extension stores your selected domains, saved proxy profiles and which one is active, enable and automatic-detection preferences, language, light or dark theme, toolbar display preference, routing status, and the latest connection-test result in the browser's local extension storage. Each profile includes the proxy type, address and port, an optional name, and optional HTTP/HTTPS credentials. The latest test result contains its time, server endpoint, duration, country code when available, whether entered credentials went unverified, and any error.

If the routing status cannot be saved locally, SurfFlow keeps a temporary copy of the status in browser session storage until the next successful status update or the end of the session.

Proxy passwords are stored locally and are not encrypted by SurfFlow. They are used only to answer authentication challenges from the configured HTTP/HTTPS proxy endpoint. Access to the browser profile or device may expose local settings. SurfFlow does not synchronize settings through Chrome Sync.

The Paste Proxy button requests optional permission to read text from the clipboard when clicked. SurfFlow processes the text locally to fill the proxy form. The form is saved when you select Add Proxy or Save Changes. You can also paste into the address field with Ctrl+V.

The extension reads the active tab URL to display its domain and optionally reload the same tab after adding a route. With automatic detection enabled, it checks failed main-frame HTTP(S) navigations and adds domains from regular tabs to the saved route list. Automatic detection checks domain suffixes against a bundled copy of the Public Suffix List and excludes home.arpa. Incognito tabs can use existing routes when you grant the extension access. Automatic detection skips private tabs. Request identifiers are held temporarily to limit repeated authentication attempts.

## Network connections and third parties

Websites you select are contacted through your configured proxy; the proxy provider receives traffic and connection metadata according to the protocols in use. Other websites use the routing described in the extension documentation. Their handling of data is governed by those services' policies.

When you press Test or Test Connection, SurfFlow requests https://cloudflare.com/cdn-cgi/trace through the proxy being tested. If the active browser policy does not already route cloudflare.com through that exact proxy, SurfFlow installs a temporary PAC script for cloudflare.com only (preserving any active routes for your other sites) and restores the previous proxy settings immediately after the check finishes or fails. Unsaved test credentials are used only for the extension's own diagnostic request. Cloudflare receives the exit IP and normal request metadata. The extension stores the country code when available and discards the response IP.

## Exports and imports

Domain-list exports contain the domains you enter. JSON backups contain selected domains, saved proxy names and endpoints, and the choice of active proxy. Usernames and passwords stay in local extension storage. Backups are downloaded locally. You control sharing and deletion of downloaded files. Importing a backup replaces the saved proxies and domain list and disables SurfFlow until you enable it again.

## Your controls and deletion

You can disable SurfFlow, turn off automatic detection, remove selected domains, delete saved proxies, and change the language. Deleting a profile removes its saved credentials. The latest test result and domain list are stored independently. Removing the extension removes its extension-local storage. Separately downloaded backups remain until you delete them.

SurfFlow has no mechanism for the developer to view or sell local settings. Permissions and data are used to provide the described routing, authentication, diagnostics and user-interface functions. It is a browser proxy routing tool and does not promise VPN coverage or anonymity.
