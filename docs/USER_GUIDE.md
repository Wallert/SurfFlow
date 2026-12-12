# SurfFlow user guide

[Overview](../README.md) · [Installation](../README.md#install) · [Privacy](../release/PRIVACY.md)

## Set up your first proxy

You need a proxy server, its address and its port. Open **Settings** from the SurfFlow popup. If you see Ukrainian labels, click **UA** to switch to English.

1. Go to **Proxy Servers → Add Proxy**.
2. Choose a type and enter the address and port. You can paste a server address with Ctrl+V. The **Paste Proxy** button asks for permission to read your clipboard.
3. Give the profile a short name, such as *Work*. For HTTP and HTTPS, enter a username and password if required. SOCKS4 and SOCKS5 profiles work without credentials.
4. Click **Test Connection** to check the server before saving, then click **Add Proxy**.
5. Find the profile in **Saved proxies**. If another profile is active, click **Make Active**.

![The proxy editor above three saved profiles](images/new-proxy-dark.png)

The active profile applies to every site on your list. Switch profiles from the popup without opening settings. To change a profile, click **Edit** in its row. **Close** returns you to the same row, even in a long list.

## Choose sites

Open a website and click **Add site to the list** in the popup. To add several sites, open **Site List**, enter one domain per line and click **Update List**. Turn on SurfFlow in the popup to apply your rules.

```text
example.org
docs.example.net
```

The first rule covers both `example.org` and `news.example.org`. The second covers `docs.example.net` and its subdomains, leaving `example.net` outside that rule. Omit protocols, paths and ports.

![Site List with one domain per line and backup controls](images/sites.png)

**Auto-Detect** starts enabled. When a page fails to load because of a DNS error, timeout or another supported connection error, SurfFlow may save the domain and retry it through the active proxy. A temporary outage can trigger this too. Turn off **Auto-Detect** in the popup to manage the list manually. Existing entries remain until you remove them.

## Check your connection

Click **Test** next to a saved profile or **Test Connection** in the editor. SurfFlow uses the selected server for a request to `cloudflare.com`, keeps the other site rules in place and restores the previous routing after the check. The result includes the exit country when available.

In **Browser toolbar icon**, choose **Site count** or **Status only**. A mint dot means the browser has applied the rules. Use the connection test to check whether the server responds. If the icon shows **!**, open the popup to read the error.

## Change the theme or language

Click the moon next to the language button to switch to dark mode. Click the sun to return to light mode. The popup and settings share the same preference in this browser. Light mode is the default. Click **EN** for Ukrainian or **UA** for English.

## Back up and restore

| Action in Site List | What it does |
| --- | --- |
| **Export (.txt)** | Saves domains only. Paste the text back into the editor and click **Update List** to reuse it. |
| **Export (.json)** | Saves profiles, domains and the active server selection. Usernames and passwords are excluded. |
| **Import (.json)** | Displays a preview so you can review the replacement before applying it. |
| **Apply backup** | Replaces the current profiles and site list and turns SurfFlow off. |

Export the current settings before replacing them. After a restore, re-enter any required credentials, check the active profile and turn SurfFlow back on. If a save or restore succeeds but the page cannot refresh, **Retry loading settings** only reads the saved data.

SurfFlow stores proxy passwords locally without its own encryption. See the [privacy notice](../release/PRIVACY.md) for details.

## Update an unpacked installation

Export a JSON backup, then download the [latest release](https://github.com/Wallert/SurfFlow/releases/latest). Extract the new files into the same folder you loaded previously. Reload SurfFlow on the browser’s extensions page. Check the version at the bottom of the settings sidebar, then confirm your active profile and site list.
