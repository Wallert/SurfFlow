// Options Page JavaScript for SurfFlow

(async () => {

  // Elements - Tab Navigation
  const tabLinks = {
    proxy: document.getElementById("tab-link-proxy"),
    sites: document.getElementById("tab-link-sites"),
    help: document.getElementById("tab-link-help")
  };
  
  const sections = {
    proxy: document.getElementById("section-proxy"),
    sites: document.getElementById("section-sites"),
    help: document.getElementById("section-help")
  };

  // Elements - Proxy Form
  const proxyForm = document.getElementById("proxy-form");
  const proxyWorkspace = document.getElementById("proxy-workspace");
  const proxyList = document.getElementById("proxy-profile-list");
  const proxyListEmpty = document.getElementById("proxy-list-empty");
  const proxyProfileTemplate = document.getElementById("proxy-profile-template");
  const proxyEditor = document.getElementById("proxy-editor");
  const proxyEditorTitle = document.getElementById("proxy-editor-title");
  const inputName = document.getElementById("proxy-name");
  const btnNewProxy = document.getElementById("btn-new-proxy");
  const btnCloseProxy = document.getElementById("btn-close-proxy");
  const btnSaveProxy = document.getElementById("btn-save-proxy");
  const btnActivateProxy = document.getElementById("btn-activate-proxy");
  const activateNote = document.getElementById("proxy-activate-note");
  const editorTestStatus = document.getElementById("last-test");
  const inputType = document.getElementById("proxy-type");
  const inputHost = document.getElementById("proxy-host");
  const btnPasteProxy = document.getElementById("btn-paste-proxy");
  const inputPort = document.getElementById("proxy-port");
  const inputUser = document.getElementById("proxy-username");
  const inputPass = document.getElementById("proxy-password");
  const deleteDialog = document.getElementById("proxy-delete-dialog");
  const confirmDeleteButton = document.getElementById("btn-confirm-delete-proxy");
  
  // Elements - Connection Test
  const btnTestConn = document.getElementById("btn-test-connection");

  // Accordion
  const accordion = document.getElementById("auth-accordion");
  const accordionHeader = accordion.querySelector(".accordion-header");
  const accordionContent = accordion.querySelector(".accordion-content");

  // Elements - Sites List Control
  const sitesTextarea = document.getElementById("sites-textarea");
  const btnSaveSites = document.getElementById("btn-save-sites");
  const btnExportSites = document.getElementById("btn-export-sites");
  const retrySettings = document.getElementById("retry-settings");
  const backupLimitMiB = 16;
  const backupLimitBytes = backupLimitMiB * 1024 * 1024;
  let baseSites = null;
  const backupFile = document.getElementById("backup-file");
  const backupButtons = ["btn-export-backup", "btn-import-backup", "btn-apply-backup", "btn-cancel-backup"].map(id => document.getElementById(id));
  let pendingBackup = null, backupBusy = false, backupGeneration = 0;

  // Elements - Global Alert Banner
  const globalAlert = document.getElementById("global-status-alert");
  const alerts = new Map(), fieldErrors = new Map();
  let activeSection = "proxy";

  let currentLanguage = "uk"; // Default language

  // i18n Translations Dictionary
  const TRANSLATIONS = {
    "uk": {
      "sidebar-subtitle": "Панель Конфігурації",
      "nav-proxy": "Проксі-сервери",
      "nav-sites": "Список сайтів",
      "nav-help": "Довідка & Tor",
      "copyright": "© 2026 Всі права захищено",
      "proxy-list-title": "Збережені проксі",
      "proxy-list-empty": "Додайте перший проксі, щоб спрямувати через нього вибрані сайти.",
      "label-proxy-name": "Коротка назва (необов’язково)",
      "btn-new-proxy": "Додати проксі",
      "btn-close-proxy": "Закрити",
      "btn-paste-proxy": "Вставити проксі",
      "proxy-paste-unavailable": "Немає доступу до буфера обміну. Вставте рядок у поле адреси через Ctrl+V.",
      "proxy-paste-empty": "Буфер обміну порожній. Скопіюйте дані проксі й повторіть спробу.",
      "proxy-paste-invalid": "Перевірте формат рядка. Наприклад, IP:порт:логін:пароль або IP:порт.",
      "btn-activate-proxy": "Зробити активним",
      "proxy-activate-note": "Збережіть зміни, щоб зробити цей проксі активним.",
      "profile-new": "Новий проксі",
      "profile-edit": "Редагувати",
      "profile-edit-title": "Редагування проксі",
      "profile-active": "Активний",
      "profile-activated": "Проксі вибрано для маршрутизації.",
      "profile-discard": "Відкинути незбережені зміни?",
      "profile-removed": "Цей проксі вже видалено в іншій вкладці. Додайте його як новий або виберіть інший.",
      "test-country": "Країна вихідної IP-адреси",
      "test-country-unknown": "не визначено",
      "label-type": "Тип проксі",
      "label-host": "Адреса сервера (IP або Хост)",
      "host-placeholder": "Наприклад: 127.0.0.1 або vps.server",
      "label-port": "Порт підключення",
      "port-placeholder": "9150 (Tor) або 1080",
      "btn-test": "Тестувати з'єднання",
      "auth-title": "Авторизація HTTP/HTTPS (необов'язково)",
      "auth-unavailable": "Авторизація доступна лише для HTTP/HTTPS. SOCKS працює без логіна й пароля.",
      "dismiss-message": "Закрити повідомлення",
      "backup-title": "Резервна копія",
      "backup-note": "Копія містить збережені проксі й домени. Їхні логіни та паролі залишаються в браузері.",
      "backup-export": "Експорт (.json)",
      "backup-import": "Імпорт (.json)",
      "backup-warning": "Застосування замінить збережені проксі й список сайтів та вимкне SurfFlow. За потреби введіть логіни й паролі знову.",
      "backup-apply": "Застосувати копію",
      "backup-cancel": "Скасувати",
      "backup-summary": "Доменів: {count}. Проксі: {proxies}. Активний: {server}.",
      "backup-none": "не налаштовано",
      "backup-restored": "Резервну копію застосовано. Перевірте активний проксі та введіть дані авторизації за потреби.",
      "backup-large": "Максимальний розмір резервної копії — {limit} МіБ.",
      "backup-quota": "Дані цієї копії не помістяться у сховище браузера. Виберіть копію з меншою кількістю доменів або проксі.",
      "retry-settings": "Повторити завантаження налаштувань",
      "auth-unverified": "Браузер не перевірив введені облікові дані.",
      "row-auth-hint": "З’єднання працює. Браузер не запитував введений логін і пароль.",
      "backup-invalid-json": "Файл містить некоректний JSON.",
      "last-test": "Останній тест",
      "test-success": "успішно",
      "label-user": "Користувач",
      "user-placeholder": "Введіть логін",
      "label-pass": "Пароль",
      "pass-placeholder": "Введіть пароль",
      "btn-save": "Зберегти зміни",
      "btn-clear": "Видалити",
      "btn-row-test": "Тестувати",
      "row-test-success": "З’єднання працює",
      "row-test-error": "Помилка",
      "proxy-delete-title": "Видалити проксі?",
      "proxy-delete-active-note": "Це активний проксі. Його видалення вимкне SurfFlow.",
      "btn-clear-active-confirm": "Видалити й вимкнути SurfFlow",
      "sites-title": "Масове керування списком сайтів",
      "sites-desc": "Вставте список доменів (по одному на рядок, без http:// та www.).",
      "label-sites-list": "Домени для маршрутизації через проксі",
      "sites-placeholder": "reddit.com\ninstagram.com\nx.com",
      "btn-save-sites": "Оновити список",
      "btn-export-sites": "Експорт (.txt)",
      "help-title": "Довідка та налаштування Tor",
      "help-desc": "Tor, HTTP/HTTPS-проксі та SSH-тунель: що потрібно для підключення.",
      "help-tor-title": "🚀 Як використовувати безкоштовний Tor як проксі?",
      "help-tor-step1": "Завантажте та запустіть <strong>Tor Browser</strong> (можна згорнути, він має працювати у фоні).",
      "help-tor-step2": "Tor автоматично створює локальний SOCKS5-проксі на вашому комп'ютері.",
      "help-tor-step3-head": "Введіть такі налаштування в першій вкладці SurfFlow:",
      "help-tor-step3-type": "Тип проксі",
      "help-tor-step3-host": "Адреса",
      "help-tor-step3-port": "Порт",
      "help-tor-step4": "Збережіть налаштування, додайте потрібні домени та увімкніть SurfFlow у спливаючому вікні. Tor Browser має залишатися запущеним.",
      "help-comm-title": "🔑 Використання комерційних проксі-сервісів (Найпростіший спосіб)",
      "help-comm-desc": "Використайте параметри свого постачальника. Підтримка авторизації залежить від протоколу.",
      "help-comm-step1": "Для логіна та пароля використовуйте <strong>HTTP або HTTPS</strong>. Chrome не підтримує авторизацію SOCKS4/SOCKS5.",
      "help-comm-step2": "Сервіс надасть вам IP-адресу (хост), порт підключення, а також логін та пароль для авторизації.",
      "help-comm-step3": "Введіть адресу та порт на вкладці <strong>Проксі-сервери</strong>.",
      "help-comm-step4": "Для HTTP/HTTPS заповніть блок <strong>Авторизація</strong> та збережіть налаштування. Паролі зберігаються локально у профілі браузера.",
      "help-vps-title": "🛡️ Використання власного VPS-сервера",
      "help-vps-desc": "Відкрийте PowerShell і запустіть SSH-тунель. Залишайте це вікно відкритим, поки потрібне підключення:",
      "help-vps-step": "В налаштуваннях SurfFlow вкажіть: тип",
      "help-vps-port": "порт",
      "help-vps-host": "хост",
      "alert-auto-parsed": "Поля проксі заповнено.",
      "alert-add-success": "Проксі додано до списку.",
      "alert-save-success": "Зміни збережено.",
      "alert-save-error": "Помилка збереження: {error}",
      "alert-clear-success": "Проксі видалено.",
      "alert-clear-error": "Помилка очищення: {error}",
      "alert-sites-saved": "Успішно збережено {count} сайтів!",
      "alert-sites-error": "Помилка: {error}",
      "alert-export-empty": "Список сайтів порожній. Немає чого експортувати.",
      "btn-testing": "Перевірка...",
      "btn-test-connection": "Тестувати з'єднання",
      "alert-test-setup-failed": "<strong>З'єднання не вдалося.</strong> <br>Помилка: <code>{error}</code>",
      "alert-test-error-generic": "Не вдалося підключитися через цей проксі-сервер (перевірте хост/IP, порт, тип проксі та авторизаційні дані)",
      "alert-test-failed-details": "<strong>З'єднання не вдалося.</strong> <br>Помилка: <code>{error}</code>.",
      "delete-cancel": "Скасувати",
      "test-route-required": "Для перевірки збережіть і виберіть цей проксі, додайте cloudflare.com до списку сайтів та увімкніть SurfFlow.",
      "test-control-blocked": "Тест не розпочато: проксі контролює інше розширення або політика браузера. Вимкніть інше проксі-розширення або зверніться до адміністратора.",
      "badge-title": "Значок у браузері",
      "badge-note": "Оберіть позначку на панелі браузера. Зміни зберігаються одразу.",
      "badge-count": "Кількість сайтів",
      "badge-count-note": "Число доменів у списку",
      "badge-status": "Лише стан",
      "badge-status-note": "М'ятна крапка, коли маршрути активні",
      "badge-saving": "Збереження…",
      "badge-saved": "Збережено",
      "badge-error": "Не вдалося зберегти: {error}"
    },
    "en": {
      "sidebar-subtitle": "Configuration Panel",
      "nav-proxy": "Proxy Servers",
      "nav-sites": "Site List",
      "nav-help": "Help & Tor",
      "copyright": "© 2026 All rights reserved",
      "proxy-list-title": "Saved proxies",
      "proxy-list-empty": "Add your first proxy to route selected sites through it.",
      "label-proxy-name": "Short name (optional)",
      "btn-new-proxy": "Add Proxy",
      "btn-close-proxy": "Close",
      "btn-paste-proxy": "Paste Proxy",
      "proxy-paste-unavailable": "Clipboard access is unavailable. Press Ctrl+V in the server address field.",
      "proxy-paste-empty": "The clipboard is empty. Copy the proxy details and try again.",
      "proxy-paste-invalid": "Check the format. For example, IP:port:username:password or IP:port.",
      "btn-activate-proxy": "Make Active",
      "proxy-activate-note": "Save changes to make this proxy active.",
      "profile-new": "New proxy",
      "profile-edit": "Edit",
      "profile-edit-title": "Edit proxy",
      "profile-active": "Active",
      "profile-activated": "Proxy selected for routing.",
      "profile-discard": "Discard unsaved changes?",
      "profile-removed": "This proxy was removed in another tab. Add it as a new proxy or select another one.",
      "test-country": "Exit IP country",
      "test-country-unknown": "unknown",
      "label-type": "Proxy Type",
      "label-host": "Server Address (IP or Host)",
      "host-placeholder": "For example: 127.0.0.1 or vps.server",
      "label-port": "Connection Port",
      "port-placeholder": "9150 (Tor) or 1080",
      "btn-test": "Test Connection",
      "auth-title": "HTTP/HTTPS authentication (optional)",
      "auth-unavailable": "Authentication is available for HTTP/HTTPS only. SOCKS works without a username or password.",
      "dismiss-message": "Dismiss message",
      "backup-title": "Backup",
      "backup-note": "The backup includes saved proxies and domains. Usernames and passwords stay in the browser.",
      "backup-export": "Export (.json)",
      "backup-import": "Import (.json)",
      "backup-warning": "Applying replaces saved proxies and the site list and disables SurfFlow. Re-enter your usernames and passwords if needed.",
      "backup-apply": "Apply backup",
      "backup-cancel": "Cancel",
      "backup-summary": "Domains: {count}. Proxies: {proxies}. Active: {server}.",
      "backup-none": "not configured",
      "backup-restored": "Backup applied. Check the active proxy and enter authentication if needed.",
      "backup-large": "The maximum backup size is {limit} MiB.",
      "backup-quota": "This backup will not fit in browser storage. Choose a backup with fewer domains or proxies.",
      "retry-settings": "Retry loading settings",
      "auth-unverified": "The browser did not verify the entered credentials.",
      "row-auth-hint": "The connection works. The browser did not request the entered username and password.",
      "backup-invalid-json": "The file contains invalid JSON.",
      "last-test": "Last test",
      "test-success": "successful",
      "label-user": "Username",
      "user-placeholder": "Enter username",
      "label-pass": "Password",
      "pass-placeholder": "Enter password",
      "btn-save": "Save Changes",
      "btn-clear": "Delete",
      "btn-row-test": "Test",
      "row-test-success": "Connection works",
      "row-test-error": "Failed",
      "proxy-delete-title": "Delete proxy?",
      "proxy-delete-active-note": "This is the active proxy. Deleting it will disable SurfFlow.",
      "btn-clear-active-confirm": "Delete and Disable SurfFlow",
      "sites-title": "Bulk Site Management",
      "sites-desc": "Paste domain list (one per line, without http:// and www.).",
      "label-sites-list": "Domains routed through the proxy",
      "sites-placeholder": "reddit.com\ninstagram.com\nx.com",
      "btn-save-sites": "Update List",
      "btn-export-sites": "Export (.txt)",
      "help-title": "Help & Tor Configuration",
      "help-desc": "What you need to connect with Tor, HTTP/HTTPS or an SSH tunnel.",
      "help-tor-title": "🚀 How to use free Tor as a proxy?",
      "help-tor-step1": "Download and run <strong>Tor Browser</strong> (you can minimize it, it should run in the background).",
      "help-tor-step2": "Tor automatically creates a local SOCKS5 proxy on your computer.",
      "help-tor-step3-head": "Enter the following settings in the first tab of SurfFlow:",
      "help-tor-step3-type": "Proxy type",
      "help-tor-step3-host": "Address",
      "help-tor-step3-port": "Port",
      "help-tor-step4": "Save settings, add the required domains and enable SurfFlow in its popup. Keep Tor Browser running.",
      "help-comm-title": "🔑 Using commercial proxy services (Easiest way)",
      "help-comm-desc": "Use your provider's settings. Authentication support depends on the protocol.",
      "help-comm-step1": "Use <strong>HTTP or HTTPS</strong> with a username and password. Chrome does not support SOCKS4/SOCKS5 authentication.",
      "help-comm-step2": "The service will provide you with an IP address (host), port, and a username & password for authorization.",
      "help-comm-step3": "Enter the address and port on the <strong>Proxy Servers</strong> tab.",
      "help-comm-step4": "For HTTP/HTTPS fill in <strong>Authentication</strong> and save. Passwords are stored locally in the browser profile.",
      "help-vps-title": "🛡️ Using your own VPS server",
      "help-vps-desc": "Open PowerShell and run the SSH tunnel. Keep that window open while you need the connection:",
      "help-vps-step": "In SurfFlow settings specify: type",
      "help-vps-port": "port",
      "help-vps-host": "host",
      "alert-auto-parsed": "Proxy fields filled in.",
      "alert-add-success": "Proxy added to the list.",
      "alert-save-success": "Changes saved.",
      "alert-save-error": "Save error: {error}",
      "alert-clear-success": "Proxy deleted.",
      "alert-clear-error": "Clear error: {error}",
      "alert-sites-saved": "Successfully saved {count} sites!",
      "alert-sites-error": "Error: {error}",
      "alert-export-empty": "Site list is empty. Nothing to export.",
      "btn-testing": "Testing...",
      "btn-test-connection": "Test Connection",
      "alert-test-setup-failed": "<strong>Connection failed.</strong> <br>Error: <code>{error}</code>",
      "alert-test-error-generic": "Failed to connect via this proxy server (check host/IP, port, proxy type, and credentials)",
      "alert-test-failed-details": "<strong>Connection failed.</strong> <br>Error: <code>{error}</code>.",
      "delete-cancel": "Cancel",
      "test-route-required": "To test, save and select this proxy, add cloudflare.com to the site list, and enable SurfFlow.",
      "test-control-blocked": "Test not started: another extension or browser policy controls the proxy. Disable the other proxy extension or contact your administrator.",
      "badge-title": "Browser toolbar icon",
      "badge-note": "Choose the indicator in your browser toolbar. Changes save immediately.",
      "badge-count": "Site count",
      "badge-count-note": "Number of domains in the list",
      "badge-status": "Status only",
      "badge-status-note": "A mint dot when proxy routes are active",
      "badge-saving": "Saving…",
      "badge-saved": "Saved",
      "badge-error": "Could not save: {error}"
    }
  };

  const Core = SurfFlowCore;
  let proxyDirty = false, sitesDirty = false, proxyBusy = false, sitesBusy = false;
  let storedProxySettings = {}, proxySettings = {}, proxySelection;
  let pendingDeleteId, savedProxyDraft, baseProxyProfile, activeTest, editorTest;
  const profileTests = new Map();
  const badgeChoices = [...document.querySelectorAll('input[name="badge-display"]')];
  let badgeDisplay = "count", badgeBusy = false, badgeFeedback = null;


  function applyLanguage(lang) {
    currentLanguage = Object.hasOwn(TRANSLATIONS, lang) ? lang : "uk";
    document.documentElement.lang = currentLanguage;
    const t = TRANSLATIONS[currentLanguage];
    document.querySelectorAll("[data-i18n]").forEach(element => {
      const key = element.dataset.i18n;
      if (key === "btn-test" && activeTest && activeTest.profileId === undefined) element.textContent = t["btn-testing"];
      else if (t[key]) element.innerHTML = t[key];
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
      const text = t[element.dataset.i18nPlaceholder];
      if (text) element.placeholder = text;
    });
    const languageButton = document.getElementById("lang-toggle-options");
    languageButton.textContent = currentLanguage === "uk" ? "UA" : "EN";
    languageButton.setAttribute("aria-label", currentLanguage === "uk" ? "Змінити мову" : "Change language");
    const passwordButton = document.getElementById("btn-toggle-password");
    passwordButton.title = currentLanguage === "uk" ? "Показати або приховати пароль" : "Show or hide password";
    passwordButton.setAttribute("aria-label", passwordButton.title);
    document.title = currentLanguage === "uk" ? "Налаштування SurfFlow" : "SurfFlow Settings";
    for (const [field, message] of fieldErrors) document.getElementById(field.id + "-error").textContent = message();
    renderProxyWorkspace(); renderLastTest(); renderBackupPreview(); renderBadgeFeedback();
    renderAlert();
  }
  function proxyEndpoint(config) { return config.type + "://" + config.host + ":" + config.port; }
  function proxyLabel(profile) {
    const endpoint = proxyEndpoint(profile.config);
    return profile.name ? profile.name + " · " + endpoint : endpoint;
  }
  function countryName(code) {
    const country = typeof code === "string" && /^[A-Z]{2}$/.test(code)
      ? new Intl.DisplayNames([currentLanguage], { type: "region", fallback: "none" }).of(code)
      : null;
    return country || TRANSLATIONS[currentLanguage]["test-country-unknown"];
  }
  function countrySummary(code) {
    return TRANSLATIONS[currentLanguage]["test-country"] + ": " + countryName(code);
  }
  function renderLastTest() {
    const t = TRANSLATIONS[currentLanguage];
    editorTestStatus.hidden = proxySelection === undefined || !editorTest || editorTest.draftKey !== JSON.stringify(proxyDraftConfig());
    if (editorTestStatus.hidden) return;
    const { config, result, error, checkedAt } = editorTest;
    editorTestStatus.classList.toggle("is-success", !!result);
    editorTestStatus.classList.toggle("is-error", !!error);
    if (error) editorTestStatus.textContent = error.uiMessage?.() || localizedCoreError(error);
    else if (result) {
      const date = new Intl.DateTimeFormat(currentLanguage === "uk" ? "uk-UA" : "en-GB", { dateStyle: "short", timeStyle: "short" }).format(checkedAt);
      editorTestStatus.textContent = t["last-test"] + ": " + t["test-success"] + " · " + date
        + " · " + proxyEndpoint(config) + " · " + countrySummary(result.country);
      if (result.authUnverified) editorTestStatus.textContent += ". " + t["auth-unverified"];
    } else editorTestStatus.textContent = t["btn-testing"];
  }
  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]);
  }
  function renderAlert() {
    const alert = alerts.get(activeSection);
    const slot = document.getElementById("feedback-" + activeSection);
    if (globalAlert.parentElement !== slot) slot.append(globalAlert);
    globalAlert.hidden = !alert;
    globalAlert.className = "status-alert-box" + (alert ? " " + alert.type + " show" : "");
    if (!alert) return;
    globalAlert.setAttribute("role", alert.type === "error" ? "alert" : "status");
    globalAlert.setAttribute("aria-live", alert.type === "error" ? "assertive" : "polite");
    globalAlert.querySelector(".alert-error").toggleAttribute("hidden", alert.type !== "error");
    globalAlert.querySelector(".alert-success").toggleAttribute("hidden", alert.type === "error");
    globalAlert.querySelector(".alert-msg").innerHTML = typeof alert.message === "function" ? alert.message() : alert.message;
    document.getElementById("dismiss-options-alert").setAttribute("aria-label", TRANSLATIONS[currentLanguage]["dismiss-message"]);
  }
  function hideAlert(section = activeSection) {
    const alert = alerts.get(section), restoreFocus = section === activeSection && globalAlert.contains(document.activeElement);
    clearTimeout(alert?.timeout); alerts.delete(section); renderAlert();
    if (restoreFocus) (alert?.focus?.isConnected && !alert.focus.disabled ? alert.focus : tabLinks[activeSection]).focus();
  }
  function showStatusAlert(message, type = "success", section = activeSection, field = null) {
    clearTimeout(alerts.get(section)?.timeout);
    const alert = { message, type, field, focus: document.activeElement };
    alerts.set(section, alert); renderAlert();
    if (section === activeSection && !field) globalAlert.scrollIntoView({ block: "nearest" });
    if (type !== "error") alert.timeout = setTimeout(() => hideAlertIfCurrent(section, alert), 5000);
  }
  function hideAlertIfCurrent(section, alert) { if (alerts.get(section) === alert) hideAlert(section); }
  function showError(error, section = activeSection) { showStatusAlert(() => escapeHtml(error.uiMessage ? error.uiMessage() : error.message || String(error)), "error", section, error.field); }
  document.getElementById("dismiss-options-alert").addEventListener("click", () => hideAlert());
  function localizedCoreError(error) {
    const text = error.message || String(error);
    const lines = text.match(/^Некоректні рядки \/ Invalid lines: ([\d, ]+)$/);
    if (lines) return (currentLanguage === "uk" ? "Некоректні рядки: " : "Invalid lines: ") + lines[1];
    // Only shared validation messages are bilingual; runtime diagnostics stay intact.
    const parts = text.split(" / ");
    return parts.length === 2 ? parts[currentLanguage === "uk" ? 0 : 1] : text;
  }
  function clearFieldError(field) {
    fieldErrors.delete(field); field.removeAttribute("aria-invalid"); field.removeAttribute("aria-describedby");
    document.getElementById(field.id + "-error")?.remove();
    for (const [section, alert] of alerts) if (alert.field === field) hideAlert(section);
  }
  function fieldError(field, message, focus = true) {
    clearFieldError(field);
    const text = document.createElement("span"); text.className = "field-error"; text.id = field.id + "-error"; text.textContent = message();
    (field.closest(".password-input-wrapper, .proxy-address-entry") || field).after(text);
    field.setAttribute("aria-invalid", "true"); field.setAttribute("aria-describedby", text.id); fieldErrors.set(field, message);
    if (focus) field.focus();
    const error = new Error(message()); error.uiMessage = message; error.field = field; return error;
  }
  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => chrome.runtime.sendMessage(message, response => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else if (!response?.success) {
        const failure = new Error(response?.error || "Немає відповіді / No response");
        failure.code = response?.code;
        if (failure.code === "PROXY_CONTROL_BLOCKED") failure.uiMessage = () => TRANSLATIONS[currentLanguage]["test-control-blocked"];
        if (failure.code === "TEST_ROUTE_REQUIRED") failure.uiMessage = () => TRANSLATIONS[currentLanguage]["test-route-required"];
        if (failure.code === "BACKUP_QUOTA") failure.uiMessage = () => TRANSLATIONS[currentLanguage]["backup-quota"];
        if (failure.code === "PROXY_PROFILE_MISSING") failure.uiMessage = () => TRANSLATIONS[currentLanguage]["profile-removed"];
        if (failure.code === "PROXY_PROFILE_CONFLICT") failure.uiMessage = () => currentLanguage === "uk"
          ? "Цей профіль змінили в іншій вкладці. Відкрийте його знову, щоб переглянути актуальні параметри."
          : "This profile changed in another tab. Reopen it to review the latest settings.";
        reject(failure);
      }
      else resolve(response);
    }));
  }
  function fillBadgeDisplay(display) {
    badgeDisplay = display === "status" ? "status" : "count";
    for (const choice of badgeChoices) choice.checked = choice.value === badgeDisplay;
  }
  function renderBadgeFeedback() {
    const element = document.getElementById("badge-feedback"), t = TRANSLATIONS[currentLanguage];
    element.hidden = !badgeFeedback;
    element.className = "badge-feedback " + (badgeFeedback?.state === "error" ? "field-error" : "field-note");
    element.textContent = !badgeFeedback ? "" : badgeFeedback.state === "error" ? t["badge-error"].replace("{error}", localizedCoreError(badgeFeedback.error)) : t["badge-" + badgeFeedback.state];
  }
  function renderBadgeCount(sites) {
    let count = 0;
    try { count = Core.normalizeSites(sites || []).length; } catch {}
    document.getElementById("badge-count-preview").textContent = count > 999 ? "999+" : String(count);
  }
  for (const choice of badgeChoices) choice.addEventListener("change", async () => {
    if (!choice.checked || badgeBusy) return;
    badgeBusy = true; for (const radio of badgeChoices) radio.disabled = true;
    const previous = badgeDisplay;
    badgeFeedback = { state: "saving" }; renderBadgeFeedback();
    try {
      await sendRuntimeMessage({ action: "SET_BADGE_DISPLAY", display: choice.value });
      fillBadgeDisplay(choice.value); badgeFeedback = { state: "saved" };
    } catch (error) { fillBadgeDisplay(previous); badgeFeedback = { state: "error", error }; }
    finally { badgeBusy = false; for (const radio of badgeChoices) radio.disabled = false; renderBadgeFeedback(); }
  });
  function switchTab(name) {
    if (!Object.hasOwn(sections, name)) name = "proxy";
    activeSection = name;
    for (const key of Object.keys(sections)) {
      sections[key].hidden = key !== name;
      tabLinks[key].classList.toggle("active", key === name);
      if (key === name) tabLinks[key].setAttribute("aria-current", "page");
      else tabLinks[key].removeAttribute("aria-current");
    }
    renderAlert();
  }
  for (const key of Object.keys(tabLinks)) tabLinks[key].addEventListener("click", () => switchTab(key));
  window.addEventListener("hashchange", () => switchTab(location.hash.slice(1)));
  switchTab(location.hash.slice(1));
  function setAuthOpen(open) {
    accordion.classList.toggle("open", open);
    accordionHeader.setAttribute("aria-expanded", String(open));
    accordionContent.setAttribute("aria-hidden", String(!open));
    accordionContent.inert = !open;
  }
  function supportsAuth() { return inputType.value === "http" || inputType.value === "https"; }
  function syncAuth() {
    const allowed = supportsAuth();
    accordionHeader.disabled = proxyBusy || !allowed;
    inputUser.disabled = inputPass.disabled = passwordButton.disabled = proxyBusy || !allowed;
    document.getElementById("auth-note").hidden = allowed;
    if (allowed) accordionHeader.removeAttribute("aria-describedby");
    else { accordionHeader.setAttribute("aria-describedby", "auth-note"); setAuthOpen(false); setPasswordVisible(false); }
  }
  accordionHeader.addEventListener("click", () => { if (supportsAuth()) setAuthOpen(!accordion.classList.contains("open")); });
  const passwordButton = document.getElementById("btn-toggle-password");
  function setPasswordVisible(visible) {
    inputPass.type = visible ? "text" : "password";
    passwordButton.querySelector(".eye-open").toggleAttribute("hidden", visible);
    passwordButton.querySelector(".eye-closed").toggleAttribute("hidden", !visible);
    passwordButton.setAttribute("aria-pressed", String(visible));
  }
  passwordButton.addEventListener("click", () => setPasswordVisible(inputPass.type === "password"));
  function findProfileButton(id, action = "edit") {
    return typeof id === "string" ? proxyList.querySelector('[data-profile-id="' + CSS.escape(id) + '"][data-proxy-action="' + action + '"]') : null;
  }
  function focusProxyList(id, action) {
    if (activeSection === "proxy") (findProfileButton(id, action) || (proxyEditor.hidden ? btnNewProxy : btnCloseProxy)).focus();
  }
  function getProxyProfile(id) {
    return proxySettings.proxyProfiles?.find(profile => profile.id === id);
  }
  function renderDeleteConfirmation() {
    const profile = getProxyProfile(pendingDeleteId);
    const t = TRANSLATIONS[currentLanguage];
    const active = profile?.id === proxySettings.activeProxyId;
    const note = document.getElementById("proxy-delete-note");
    note.hidden = !profile || !active;
    note.textContent = t["proxy-delete-active-note"];
    document.getElementById("proxy-delete-target").textContent = profile ? proxyLabel(profile) : "";
    confirmDeleteButton.textContent = t[active ? "btn-clear-active-confirm" : "btn-clear"];
    confirmDeleteButton.disabled = !profile;
  }
  let openHint = null;
  function closeHint() {
    if (!openHint) return;
    openHint.querySelector('[role="tooltip"]').hidden = true;
    openHint.querySelector("button").setAttribute("aria-expanded", "false");
    openHint = null;
  }
  document.addEventListener("pointerdown", event => {
    if (openHint && !openHint.contains(event.target)) closeHint();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && openHint) closeHint();
  });
  function addCredentialHint(badge, profile, message) {
    const button = document.getElementById("credential-hint-button-template").content.firstElementChild.cloneNode(true);
    button.dataset.profileId = profile.id;
    button.querySelector("span").textContent = badge.textContent;
    const tip = document.createElement("span");
    tip.className = "result-hint";
    tip.id = "credential-hint-" + profile.id;
    tip.setAttribute("role", "tooltip");
    tip.textContent = message;
    tip.hidden = true;
    button.setAttribute("aria-describedby", tip.id);
    badge.removeAttribute("aria-hidden");
    badge.title = "";
    badge.replaceChildren(button, tip);
    function show() {
      if (openHint !== badge) closeHint();
      openHint = badge;
      tip.hidden = false;
      button.setAttribute("aria-expanded", "true");
    }
    badge.addEventListener("pointerenter", event => { if (event.pointerType === "mouse") show(); });
    badge.addEventListener("pointerleave", () => { if (openHint === badge && document.activeElement !== button) closeHint(); });
    button.addEventListener("focus", show);
    button.addEventListener("blur", () => { if (openHint === badge) closeHint(); });
    button.addEventListener("click", show);
  }
  function renderProfileTest(entry, testButton, profile) {
    const testingProfile = activeTest?.profileId === profile.id;
    const previous = profileTests.get(profile.id);
    if (!testingProfile && previous?.configKey !== JSON.stringify(profile.config)) return;
    const t = TRANSLATIONS[currentLanguage];
    const badge = entry.querySelector(".proxy-profile-result");
    const detail = entry.querySelector(".proxy-profile-result-detail");
    badge.hidden = false;
    if (testingProfile) {
      badge.classList.add("is-pending");
      badge.textContent = t["btn-testing"];
      detail.textContent = badge.textContent;
    } else if (previous.error) {
      badge.classList.add("is-error");
      badge.textContent = t["row-test-error"];
      detail.textContent = previous.error.uiMessage?.() || localizedCoreError(previous.error);
    } else {
      badge.textContent = countryName(previous.result.country);
      detail.textContent = t["row-test-success"] + " · " + t["test-country"] + ": " + badge.textContent;
    }
    badge.title = detail.textContent;
    if (!testingProfile && previous?.result?.authUnverified) {
      detail.textContent += ". " + t["auth-unverified"];
      addCredentialHint(badge, profile, t["row-auth-hint"]);
    }
    detail.id = "proxy-test-result-" + profile.id;
    testButton.setAttribute("aria-describedby", detail.id);
  }
  function renderProxyWorkspace() {
    closeHint();
    const { proxyProfiles = [], activeProxyId } = proxySettings;
    const t = TRANSLATIONS[currentLanguage];
    const focused = proxyList.contains(document.activeElement) ? document.activeElement.dataset : {};
    const entries = document.createDocumentFragment();
    for (const profile of proxyProfiles) {
      const entry = proxyProfileTemplate.content.cloneNode(true);
      const activate = entry.querySelector('[data-proxy-action="activate"]');
      const edit = entry.querySelector('[data-proxy-action="edit"]');
      const test = entry.querySelector('[data-proxy-action="test"]');
      const remove = entry.querySelector('[data-proxy-action="delete"]');
      const name = entry.querySelector(".proxy-profile-name");
      const active = entry.querySelector(".proxy-profile-active");
      const label = proxyLabel(profile);
      entry.querySelector(".proxy-profile-summary").title = label;
      activate.hidden = profile.id === activeProxyId;
      for (const [control, action] of [
        [activate, t["btn-activate-proxy"]], [edit, t["profile-edit"]], [test, t["btn-row-test"]], [remove, t["btn-clear"]]
      ]) {
        control.dataset.profileId = profile.id;
        control.disabled = proxyBusy;
        control.querySelector("span").textContent = action;
        control.setAttribute("aria-label", action + " · " + label);
      }
      if (profile.id === proxySelection) edit.setAttribute("aria-current", "true");
      name.hidden = !profile.name;
      name.textContent = profile.name;
      entry.querySelector(".proxy-profile-endpoint").textContent = proxyEndpoint(profile.config);
      active.hidden = profile.id !== activeProxyId;
      active.textContent = t["profile-active"];
      renderProfileTest(entry, test, profile);
      entries.append(entry);
    }
    proxyList.replaceChildren(entries);
    findProfileButton(focused.profileId, focused.proxyAction)?.focus({ preventScroll: true });
    const editorOpen = proxySelection !== undefined;
    const creating = proxySelection === null;
    const selected = proxyProfiles.some(profile => profile.id === proxySelection);
    proxyWorkspace.classList.toggle("has-editor", editorOpen);
    proxyListEmpty.hidden = proxyBusy || proxyProfiles.length > 0 || editorOpen;
    proxyEditor.hidden = !editorOpen;
    proxyEditorTitle.textContent = t[creating ? "profile-new" : "profile-edit-title"];
    btnNewProxy.hidden = editorOpen;
    btnNewProxy.disabled = proxyBusy;
    btnCloseProxy.disabled = proxyBusy;
    btnSaveProxy.textContent = t[creating ? "btn-new-proxy" : "btn-save"];
    btnActivateProxy.hidden = !selected || proxySelection === activeProxyId;
    syncProxyActivation();
    if (deleteDialog.open) renderDeleteConfirmation();
  }
  function selectProxy(id) {
    if (id !== proxySelection) {
      editorTest = undefined;
      if (id !== undefined) profileTests.clear();
    }
    proxySelection = id;
    const profile = proxySettings.proxyProfiles.find(item => item.id === id);
    baseProxyProfile = profile;
    proxyDirty = false;
    fillProxy(profile?.config, profile?.name ?? "");
    savedProxyDraft = proxyDraftKey();
    renderProxyWorkspace();
  }
  function updateProxySettings(data) {
    storedProxySettings = data;
    proxySettings = Core.proxyProfileState(data);
    if (proxySelection && !proxyDirty && !proxyBusy) {
      const exists = proxySettings.proxyProfiles.some(profile => profile.id === proxySelection);
      selectProxy(exists ? proxySelection : undefined);
    } else renderProxyWorkspace();
  }
  async function reloadProxyEditor(id) {
    updateProxySettings(await chrome.storage.local.get(Core.PROXY_PROFILE_KEYS));
    selectProxy(id);
  }
  function changeProxyEditor(id) {
    if (proxyBusy || id === proxySelection) return false;
    if (proxyDirty && !window.confirm(TRANSLATIONS[currentLanguage]["profile-discard"])) return false;
    hideAlert("proxy");
    selectProxy(id);
    return true;
  }
  proxyList.addEventListener("click", event => {
    const button = event.target.closest("[data-profile-id]");
    if (!button || proxyBusy) return;
    const { proxyAction, profileId } = button.dataset;
    if (proxyAction === "info") return;
    if (proxyAction === "activate") activateSavedProxy(profileId);
    else if (proxyAction === "test") startProxyTest(profileId);
    else if (proxyAction === "delete") {
      pendingDeleteId = profileId;
      deleteDialog.returnValue = "";
      renderDeleteConfirmation();
      deleteDialog.showModal();
    } else if (changeProxyEditor(profileId)) proxyEditorTitle.focus();
  });
  btnNewProxy.addEventListener("click", () => {
    if (changeProxyEditor(null)) inputHost.focus();
  });
  btnCloseProxy.addEventListener("click", () => {
    const id = proxySelection;
    if (changeProxyEditor(undefined)) focusProxyList(id);
  });
  function fillProxy(config, name = inputName.value) {
    for (const field of [inputName, inputType, inputHost, inputPort, inputUser, inputPass]) clearFieldError(field);
    inputName.value = name;
    inputType.value = config?.type || "socks5";
    inputHost.value = config?.host || "";
    inputPort.value = config?.port || "";
    inputUser.value = config?.username || "";
    inputPass.value = config?.password || "";
    setAuthOpen(!!(inputUser.value || inputPass.value));
    setPasswordVisible(false);
    syncAuth();
    renderLastTest();
  }
  function showProxyPasteError(key) {
    showError(fieldError(inputHost, () => TRANSLATIONS[currentLanguage][key], false), "proxy");
  }
  function importProxy(value) {
    let parsed;
    try { parsed = Core.parseProxyString(value); }
    catch (error) {
      showError(fieldError(inputHost, () => localizedCoreError(error), false), "proxy");
      return true;
    }
    if (!parsed) return false;
    const hasCredentials = !!(parsed.username || parsed.password);
    const type = parsed.type || (hasCredentials && !supportsAuth() ? "http" : inputType.value);
    if (type.startsWith("socks") && hasCredentials) {
      showProxyPasteError("auth-unavailable");
      return true;
    }
    let config;
    try { config = Core.validateProxyConfig({ ...parsed, type }); }
    catch (error) {
      showError(fieldError(inputHost, () => localizedCoreError(error), false), "proxy");
      return true;
    }
    fillProxy(config);
    markProxyDirty();
    showStatusAlert(() => TRANSLATIONS[currentLanguage]["alert-auto-parsed"], "success", "proxy", inputHost);
    return true;
  }
  inputHost.addEventListener("paste", event => {
    if (proxyBusy || !event.clipboardData) return;
    const value = event.clipboardData.getData("text/plain").trim();
    if (importProxy(value)) event.preventDefault();
    else if (/[:@\r\n]/.test(value)) {
      try { Core.normalizeProxyHost(value); }
      catch {
        // Keep malformed proxy strings, which may contain credentials, out of the address field.
        event.preventDefault();
        showProxyPasteError("proxy-paste-invalid");
      }
    }
  });
  // Also recognize a complete proxy string entered directly in the address field.
  inputHost.addEventListener("blur", () => importProxy(inputHost.value));
  btnPasteProxy.addEventListener("click", async () => {
    if (proxyBusy) return;
    setProxyBusy(true);
    let value;
    try {
      if (await chrome.permissions.request({ permissions: ["clipboardRead"] })) value = await navigator.clipboard.readText();
    } catch {}
    finally { setProxyBusy(false); }
    if (activeSection !== "proxy") return;
    inputHost.focus();
    if (value === undefined) {
      inputHost.select();
      showProxyPasteError("proxy-paste-unavailable");
    } else if (!value.trim()) showProxyPasteError("proxy-paste-empty");
    else if (!importProxy(value)) {
      try {
        const host = Core.normalizeProxyHost(value);
        if (!host.startsWith("[")) return showProxyPasteError("proxy-paste-invalid");
        inputHost.value = host;
        markProxyDirty(); clearFieldError(inputHost);
      } catch { showProxyPasteError("proxy-paste-invalid"); }
    }
  });
  function syncProxyActivation() {
    btnActivateProxy.disabled = proxyBusy || proxyDirty;
    const needsSave = !btnActivateProxy.hidden && proxyDirty;
    activateNote.hidden = !needsSave;
    if (needsSave) btnActivateProxy.setAttribute("aria-describedby", activateNote.id);
    else btnActivateProxy.removeAttribute("aria-describedby");
  }
  function proxyDraftConfig() {
    return {
      type: inputType.value,
      host: inputHost.value.trim(),
      port: inputPort.value,
      username: supportsAuth() ? inputUser.value : "",
      password: supportsAuth() ? inputPass.value : ""
    };
  }
  function proxyDraftKey() { return JSON.stringify([inputName.value.trim(), proxyDraftConfig()]); }
  function markProxyDirty() {
    proxyDirty = proxyDraftKey() !== savedProxyDraft;
    syncProxyActivation();
    renderLastTest();
  }
  for (const field of [inputName, inputType, inputHost, inputPort, inputUser, inputPass]) {
    field.addEventListener("input", () => { markProxyDirty(); clearFieldError(field); });
    field.addEventListener("change", markProxyDirty);
  }
  inputType.addEventListener("change", () => { syncAuth(); if (supportsAuth() && (inputUser.value || inputPass.value)) setAuthOpen(true); });
  sitesTextarea.addEventListener("input", () => { sitesDirty = true; clearFieldError(sitesTextarea); });
  function setProxyBusy(busy) {
    proxyBusy = busy;
    proxyForm.setAttribute("aria-busy", String(busy));
    for (const element of proxyForm.elements) element.disabled = busy;
    renderProxyWorkspace();
    syncAuth();
    updateBackupButtons();
  }
  function readProxy() {
    const config = proxyDraftConfig();
    for (const field of [inputHost, inputPort, inputUser]) clearFieldError(field);
    try { Core.normalizeProxyHost(config.host); }
    catch (error) { throw fieldError(inputHost, () => localizedCoreError(error)); }
    const port = Number(config.port);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw fieldError(inputPort, () => currentLanguage === "uk" ? "Вкажіть порт від 1 до 65535." : "Enter a port from 1 to 65535.");
    if (config.password && !config.username) {
      setAuthOpen(true);
      throw fieldError(inputUser, () => currentLanguage === "uk" ? "Вкажіть користувача для цього пароля." : "Enter a username for this password.");
    }
    return Core.validateProxyConfig(config);
  }
  proxyForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (proxyBusy || proxySelection === undefined) return;
    let savedId, creating;
    try {
      const config = readProxy();
      const name = Core.normalizeProxyName(inputName.value);
      creating = proxySelection === null;
      setProxyBusy(true);
      const saved = await sendRuntimeMessage({ action: "SAVE_PROXY_CONFIG", profileId: proxySelection, name, config, baseProfile: baseProxyProfile });
      await reloadProxyEditor(creating ? undefined : saved.profileId);
      savedId = saved.profileId;
      showStatusAlert(() => TRANSLATIONS[currentLanguage][creating ? "alert-add-success" : "alert-save-success"], "success", "proxy");
    } catch (error) { showError(error, "proxy"); }
    finally {
      setProxyBusy(false);
      if (savedId && creating) focusProxyList(savedId);
      else if (savedId && activeSection === "proxy") (btnActivateProxy.hidden ? btnSaveProxy : btnActivateProxy).focus();
    }
  });
  async function activateSavedProxy(id, fromEditor = false) {
    if (proxyBusy || !getProxyProfile(id) || id === proxySettings.activeProxyId || (fromEditor && proxyDirty)) return;
    let activated = false;
    try {
      setProxyBusy(true);
      await sendRuntimeMessage({ action: "ACTIVATE_PROXY_PROFILE", profileId: id });
      updateProxySettings(await chrome.storage.local.get(Core.PROXY_PROFILE_KEYS));
      activated = true;
      showStatusAlert(() => TRANSLATIONS[currentLanguage]["profile-activated"], "success", "proxy");
    } catch (error) { showError(error, "proxy"); }
    finally {
      setProxyBusy(false);
      if (activeSection === "proxy" && document.activeElement === document.body) {
        if (fromEditor) (activated ? proxyEditorTitle : btnActivateProxy).focus();
        else focusProxyList(id, activated ? "edit" : "activate");
      }
    }
  }
  btnActivateProxy.addEventListener("click", () => activateSavedProxy(proxySelection, true));
  deleteDialog.addEventListener("close", async () => {
    const id = pendingDeleteId;
    pendingDeleteId = undefined;
    if (deleteDialog.returnValue !== "delete" || proxyBusy || !getProxyProfile(id)) {
      focusProxyList(id, "delete");
      return;
    }
    const index = proxySettings.proxyProfiles.findIndex(profile => profile.id === id);
    let removed = false;
    try {
      setProxyBusy(true);
      await sendRuntimeMessage({ action: "CLEAR_PROXY_CONFIG", profileId: id });
      updateProxySettings(await chrome.storage.local.get(Core.PROXY_PROFILE_KEYS));
      if (proxySelection === id) selectProxy(undefined);
      profileTests.delete(id);
      removed = true;
      showStatusAlert(() => TRANSLATIONS[currentLanguage]["alert-clear-success"], "success", "proxy");
    } catch (error) { showError(error, "proxy"); }
    finally {
      setProxyBusy(false);
      if (removed) {
        const profiles = proxySettings.proxyProfiles;
        focusProxyList((profiles[index] || profiles[index - 1])?.id);
      } else focusProxyList(id, "delete");
    }
  });
  async function startProxyTest(profileId) {
    if (proxyBusy) return;
    const profile = getProxyProfile(profileId);
    if (profileId !== undefined && !profile) return;
    const configKey = profile && JSON.stringify(profile.config);
    try {
      const config = profile ? Core.validateProxyConfig(profile.config) : readProxy();
      hideAlert("proxy");
      activeTest = { profileId, config, startedAt: Date.now() };
      if (!profile) editorTest = { config, draftKey: JSON.stringify(proxyDraftConfig()) };
      setProxyBusy(true); applyLanguage(currentLanguage);
      const result = await sendRuntimeMessage({ action: "TEST_PROXY", profileId: profileId ?? proxySelection, config });
      if (profile) profileTests.set(profileId, { configKey, result });
      else Object.assign(editorTest, { result, checkedAt: Date.now() });
    } catch (error) {
      if (profile) profileTests.set(profileId, { configKey, error });
      else if (activeTest) editorTest.error = error;
      else showError(error, "proxy");
    }
    finally {
      const restoreFocus = activeTest && activeSection === "proxy" && document.activeElement === document.body;
      activeTest = undefined;
      setProxyBusy(false); applyLanguage(currentLanguage);
      if (restoreFocus) {
        if (profile) focusProxyList(profileId, "test");
        else btnTestConn.focus();
      }
    }
  }
  btnTestConn.addEventListener("click", () => startProxyTest());
  btnSaveSites.addEventListener("click", async () => {
    if (sitesBusy || baseSites === null) return;
    try {
      const sites = readSites();
      sitesBusy = true; btnSaveSites.disabled = true; sitesTextarea.readOnly = true;
      updateBackupButtons();
      const result = await sendRuntimeMessage({ action: "REPLACE_SITES", sites, baseSites });
      fillSites(result.sites);
      showStatusAlert(() => TRANSLATIONS[currentLanguage]["alert-sites-saved"].replace("{count}", result.sites.length), "success", "sites");
    } catch (error) { showError(error, "sites"); }
    finally { sitesBusy = false; btnSaveSites.disabled = false; sitesTextarea.readOnly = false; updateBackupButtons(); }
  });
  btnExportSites.addEventListener("click", () => {
    try {
      const sites = readSites();
      if (!sites.length) return showStatusAlert(() => TRANSLATIONS[currentLanguage]["alert-export-empty"], "error", "sites");
      const url = URL.createObjectURL(new Blob([sites.join("\n") + "\n"], { type: "text/plain;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url; link.download = "surfflow-sites.txt"; document.body.append(link); link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) { showError(error, "sites"); }
  });
  function readSites() {
    clearFieldError(sitesTextarea);
    try { return Core.parseSiteList(sitesTextarea.value); }
    catch (error) { throw fieldError(sitesTextarea, () => localizedCoreError(error)); }
  }
  function fillSites(sites) {
    baseSites = sites;
    sitesTextarea.value = sites.join("\n");
    sitesDirty = false;
  }
  function updateBackupButtons() { for (const button of backupButtons) button.disabled = backupBusy || proxyBusy || sitesBusy; }
  function renderBackupPreview() {
    document.getElementById("backup-preview").hidden = !pendingBackup;
    if (!pendingBackup) return;
    const { proxySites, proxyProfiles, activeProxyId } = pendingBackup.settings;
    const profile = proxyProfiles.find(item => item.id === activeProxyId), t = TRANSLATIONS[currentLanguage];
    document.getElementById("backup-summary").textContent = t["backup-summary"]
      .replace("{count}", proxySites.length).replace("{proxies}", proxyProfiles.length)
      .replace("{server}", () => profile ? proxyLabel(profile) : t["backup-none"]);
  }
  function downloadText(text, filename, type) {
    const url = URL.createObjectURL(new Blob([text], { type })), link = document.createElement("a");
    link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  document.getElementById("btn-export-backup").addEventListener("click", async () => {
    if (backupBusy || proxyBusy || sitesBusy) return;
    backupBusy = true; updateBackupButtons();
    try {
      const settings = await chrome.storage.local.get([...Core.PROXY_PROFILE_KEYS, "proxySites"]);
      const text = JSON.stringify(Core.createBackup(settings)) + "\n";
      if (new Blob([text]).size > backupLimitBytes) throw backupError("backup-large");
      downloadText(text, "surfflow-backup.json", "application/json;charset=utf-8");
    } catch (error) { showError(error, "sites"); }
    finally { backupBusy = false; updateBackupButtons(); }
  });
  document.getElementById("btn-import-backup").addEventListener("click", () => { backupFile.value = ""; backupFile.click(); });
  backupFile.addEventListener("change", async () => {
    const file = backupFile.files[0];
    if (!file) return;
    const generation = ++backupGeneration;
    pendingBackup = null; renderBackupPreview(); backupBusy = true; updateBackupButtons();
    try {
      if (file.size > backupLimitBytes) throw backupError("backup-large");
      let value;
      try { value = JSON.parse(await file.text()); }
      catch { throw backupError("backup-invalid-json"); }
      if (generation !== backupGeneration) return;
      let backup;
      try { backup = Core.createBackup(Core.parseBackup(value)); }
      catch (error) { error.uiMessage = () => localizedCoreError(error); throw error; }
      await sendRuntimeMessage({ action: "CHECK_BACKUP_SPACE", backup });
      if (generation !== backupGeneration) return;
      pendingBackup = backup;
      hideAlert("sites"); renderBackupPreview(); document.getElementById("backup-preview").scrollIntoView({ block: "nearest" });
    } catch (error) { if (generation === backupGeneration) showError(error, "sites"); }
    finally { if (generation === backupGeneration) { backupBusy = false; updateBackupButtons(); } }
  });
  function backupError(key) {
    const message = () => TRANSLATIONS[currentLanguage][key].replace("{limit}", backupLimitMiB);
    const error = new Error(message());
    error.uiMessage = message;
    return error;
  }
  document.getElementById("btn-cancel-backup").addEventListener("click", () => { pendingBackup = null; renderBackupPreview(); document.getElementById("btn-import-backup").focus(); });
  document.getElementById("btn-apply-backup").addEventListener("click", async () => {
    if (!pendingBackup || backupBusy || proxyBusy || sitesBusy) return;
    const backup = pendingBackup;
    let applied = false;
    backupBusy = true; sitesBusy = true; btnSaveSites.disabled = true; sitesTextarea.readOnly = true; setProxyBusy(true);
    try {
      await sendRuntimeMessage({ action: "RESTORE_BACKUP", backup });
      await reloadProxyEditor(undefined);
      fillSites(backup.settings.proxySites); clearFieldError(sitesTextarea);
      pendingBackup = null; renderBackupPreview();
      applied = true;
      showStatusAlert(() => TRANSLATIONS[currentLanguage]["backup-restored"], "success", "sites");
    } catch (error) { showError(error, "sites"); }
    finally { backupBusy = sitesBusy = false; sitesTextarea.readOnly = false; btnSaveSites.disabled = false; setProxyBusy(false); updateBackupButtons(); if (activeSection === "sites") document.getElementById(applied ? "btn-import-backup" : "btn-apply-backup").focus(); }
  });
  document.getElementById("lang-toggle-options").addEventListener("click", async () => {
    try {
      const language = currentLanguage === "uk" ? "en" : "uk";
      await chrome.storage.local.set({ language }); applyLanguage(language);
    } catch (error) { showError(error); }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.language) applyLanguage(changes.language.newValue);
    if (changes.badgeDisplay) fillBadgeDisplay(changes.badgeDisplay.newValue);
    if (changes.proxySites) renderBadgeCount(changes.proxySites.newValue);
    if (changes.proxySites && baseSites !== null && !sitesDirty && !sitesBusy) fillSites(changes.proxySites.newValue || []);
    const profileChanges = Core.PROXY_PROFILE_KEYS.filter(key => Object.hasOwn(changes, key));
    if (profileChanges.length) {
      const next = { ...storedProxySettings };
      for (const key of profileChanges) next[key] = changes[key].newValue;
      updateProxySettings(next);
    }
  });
  async function loadSettings() {
    setProxyBusy(true);
    sitesTextarea.readOnly = btnExportSites.disabled = btnSaveSites.disabled = retrySettings.disabled = true;
    for (const radio of badgeChoices) radio.disabled = true;
    try {
      const data = await chrome.storage.local.get([...Core.PROXY_PROFILE_KEYS, "proxySites", "language", "badgeDisplay"]);
      fillBadgeDisplay(data.badgeDisplay); renderBadgeCount(data.proxySites);
      updateProxySettings(data);
      selectProxy(undefined);
      fillSites(data.proxySites || []);
      applyLanguage(data.language);
      if (!retrySettings.hidden) {
        for (const section of Object.keys(sections)) hideAlert(section);
        retrySettings.hidden = true;
        tabLinks[activeSection].focus();
      }
      setProxyBusy(false);
      sitesTextarea.readOnly = btnExportSites.disabled = btnSaveSites.disabled = false;
      for (const radio of badgeChoices) radio.disabled = false;
    } catch (error) {
      baseSites = null;
      retrySettings.hidden = false;
      retrySettings.disabled = false;
      showError(error);
    }
  }
  retrySettings.addEventListener("click", loadSettings);
  await loadSettings();
})();
