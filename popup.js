// Popup Logic for SurfFlow

document.addEventListener("DOMContentLoaded", async () => {
  // UI Elements
  const globalToggle = document.getElementById("global-toggle");
  const autoDetectToggle = document.getElementById("auto-detect-toggle");
  const statusBar = document.getElementById("status-bar");
  const statusText = document.getElementById("status-text");
  
  const currentDomainText = document.getElementById("current-domain");
  const btnUnlockCurrent = document.getElementById("btn-unlock-current");
  
  const sitesList = document.getElementById("sites-list");
  const sitesScroller = sitesList.parentElement;
  const rowsPerPage = 40;
  let matches = [], renderedSites, renderedQuery, renderedLanguage, renderedBusy;
  const emptyState = document.getElementById("empty-state");
  const sitesCount = document.getElementById("sites-count");
  const searchInput = document.getElementById("search-input");
  
  const manualInput = document.getElementById("manual-domain-input");
  const btnManualAdd = document.getElementById("btn-manual-add");
  const btnClearAll = document.getElementById("btn-clear-all");
  
  const btnOpenOptions = document.getElementById("btn-open-options");
  const proxyPicker = document.getElementById("proxy-picker");
  const proxyTrigger = document.getElementById("proxy-picker-trigger");
  const proxyName = document.getElementById("proxy-picker-name");
  const proxyChevron = document.getElementById("proxy-picker-chevron");
  const proxyPanel = document.getElementById("proxy-picker-panel");
  const proxyList = document.getElementById("proxy-picker-list");
  const proxyOptionTemplate = document.getElementById("proxy-option-template");

  let activeTabDomain = "", activeTabId = null, activeTabURL = "", tabCheck = 0;
  let allSites = [];
  let currentLanguage = "uk"; // Default

  // Popup Alert Toast System
  const popupAlert = document.getElementById("popup-alert");
  let activeAlertTimeout = null, activeAlert = null, alertFocus = null;

  // i18n Translations Dictionary
  const TRANSLATIONS = {
    "uk": {
      "status-loading": "Завантаження системи...",
      "status-active": "Маршрути через проксі активні",
      "status-inactive": "Вимкнено: системні налаштування",
      "current-node": "Поточний сайт:",
      "setup-proxy": "Налаштувати проксі",
      "empty-unconfigured": "Спершу налаштуйте проксі, потім додайте потрібні сайти.",
      "dismiss-message": "Закрити повідомлення",
      "retrieving": "отримання...",
      "unlock-site": "Додати сайт до списку",
      "already-unlocked": "Сайт уже є у правилах",
      "invalid-url": "Недійсний URL вкладки",
      "chrome-internal": "Службова сторінка браузера",
      "retrieval-error": "Помилка отримання домену",
      "auto-detect-title": "Авто-визначення",
      "auto-detect-desc": "Маршрутизувати при збої завантаження",
      "unlocked-sites-title": "Сайти через проксі",
      "clear-all": "Очистити все",
      "clear-all-confirm": "Дійсно видалити?",
      "search-placeholder": "Швидкий пошук сайту...",
      "loading": "Завантаження...",
      "empty-state-text": "Список порожній. Додайте домен або ввімкніть авто-визначення помилок.",
      "manual-placeholder": "Домен, напр. site.com",
      "add": "Додати",
      "settings": "Налаштування",
      "alert-removed": "Домен \"{domain}\" видалено",
      "alert-added": "Домен \"{domain}\" додано!",
      "alert-invalid-domain": "Введіть коректний домен (наприклад: site.com)",
      "direct-only": "Браузер відкриває цю адресу напряму",
      "alert-all-cleared": "Всі сайти видалено зі списку",
      "status-empty": "Увімкнено: додайте домени",
      "status-error": "Помилка застосування проксі",
      "status-pending": "Застосування налаштувань...",
      "no-results": "За цим запитом сайтів немає.",
      "saved-proxies": "Збережені проксі",
      "choose-proxy": "Вибрати проксі",
      "add-proxy": "Додати проксі",
      "proxies-unavailable": "Проксі недоступні",
      "remove-site": "Видалити {domain}"
    },
    "en": {
      "status-loading": "System loading...",
      "status-active": "Proxy routes are active",
      "status-inactive": "Disabled: system settings",
      "current-node": "Current site:",
      "setup-proxy": "Configure proxy",
      "empty-unconfigured": "First configure a proxy, then add the websites you need.",
      "dismiss-message": "Dismiss message",
      "retrieving": "retrieving...",
      "unlock-site": "Add site to the list",
      "already-unlocked": "Site already covered",
      "invalid-url": "Invalid tab URL",
      "chrome-internal": "Browser internal page",
      "retrieval-error": "Domain retrieval error",
      "auto-detect-title": "Auto-Detect",
      "auto-detect-desc": "Route through proxy on loading failure",
      "unlocked-sites-title": "Sites through proxy",
      "clear-all": "Clear all",
      "clear-all-confirm": "Really delete?",
      "search-placeholder": "Quick search for a site...",
      "loading": "Loading...",
      "empty-state-text": "No domains yet. Add one or enable connection error detection.",
      "manual-placeholder": "Domain, e.g. site.com",
      "add": "Add",
      "settings": "Settings",
      "alert-removed": "Domain \"{domain}\" removed",
      "alert-added": "Domain \"{domain}\" added!",
      "alert-invalid-domain": "Enter a valid domain (e.g.: site.com)",
      "direct-only": "The browser connects directly to this address",
      "alert-all-cleared": "All sites removed from the list",
      "status-empty": "Enabled: add domains",
      "status-error": "Proxy application failed",
      "status-pending": "Applying settings...",
      "no-results": "No sites match this search.",
      "saved-proxies": "Saved proxies",
      "choose-proxy": "Choose proxy",
      "add-proxy": "Add proxy",
      "proxies-unavailable": "Proxies unavailable",
      "remove-site": "Remove {domain}"
    }
  };

  const Core = SurfFlowCore;
  let data = {}, mutationBusy = false, autoDetectBusy = false, clearTimer, dataLoaded = false, loadFailed = false;
  let listFocus = null;


  function applyLanguage(lang) {
    currentLanguage = Object.hasOwn(TRANSLATIONS, lang) ? lang : "uk";
    document.documentElement.lang = currentLanguage;
    const t = TRANSLATIONS[currentLanguage];
    document.querySelectorAll("[data-i18n]").forEach(element => {
      const key = element.dataset.i18n;
      if (["status-loading", "retrieving", "unlock-site", "empty-state-text", "clear-all"].includes(key)) return;
      if (t[key]) element.textContent = t[key];
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
      if (t[element.dataset.i18nPlaceholder]) element.placeholder = t[element.dataset.i18nPlaceholder];
    });
    document.getElementById("lang-toggle").textContent = currentLanguage === "uk" ? "UA" : "EN";
    document.getElementById("lang-toggle").setAttribute("aria-label", currentLanguage === "uk" ? "Змінити мову" : "Change language");
    searchInput.setAttribute("aria-label", currentLanguage === "uk" ? "Пошук у списку сайтів" : "Search sites");
    manualInput.setAttribute("aria-label", currentLanguage === "uk" ? "Домен для додавання" : "Domain to add");
    globalToggle.setAttribute("aria-label", currentLanguage === "uk" ? "Увімкнути або вимкнути SurfFlow" : "Enable or disable SurfFlow");
    renderAlert();
    render();
    checkCurrentTab();
  }
  function renderAlert() {
    popupAlert.hidden = !activeAlert;
    if (!activeAlert) return;
    popupAlert.className = "popup-alert-box " + activeAlert.type + " show";
    popupAlert.setAttribute("role", activeAlert.type === "error" ? "alert" : "status");
    popupAlert.setAttribute("aria-live", activeAlert.type === "error" ? "assertive" : "polite");
    popupAlert.querySelector(".alert-error").toggleAttribute("hidden", activeAlert.type !== "error");
    popupAlert.querySelector(".alert-success").toggleAttribute("hidden", activeAlert.type === "error");
    popupAlert.querySelector(".alert-msg").textContent = typeof activeAlert.message === "function" ? activeAlert.message() : activeAlert.message;
    document.getElementById("dismiss-popup-alert").setAttribute("aria-label", TRANSLATIONS[currentLanguage]["dismiss-message"]);
  }
  function hideAlert() {
    clearTimeout(activeAlertTimeout);
    const restoreFocus = popupAlert.contains(document.activeElement);
    activeAlert = null;
    popupAlert.classList.remove("show");
    renderAlert();
    if (restoreFocus) (alertFocus?.isConnected && !alertFocus.disabled ? alertFocus : manualInput).focus();
  }
  function showPopupAlert(message, type = "success", fieldError = false) {
    clearTimeout(activeAlertTimeout);
    if (!popupAlert.contains(document.activeElement)) alertFocus = document.activeElement;
    activeAlert = { message, type, fieldError };
    renderAlert();
    if (type !== "error") activeAlertTimeout = setTimeout(hideAlert, 3000);
  }
  function showError(error) { showPopupAlert(error.message || String(error), "error"); }
  document.getElementById("dismiss-popup-alert").addEventListener("click", hideAlert);
  function sendRuntimeMessage(message) {
    return new Promise((resolve, reject) => chrome.runtime.sendMessage(message, response => {
      const error = chrome.runtime.lastError;
      if (error) reject(new Error(error.message));
      else if (!response?.success) reject(new Error(response?.error || "Немає відповіді / No response"));
      else resolve(response);
    }));
  }
  function proxyEndpoint({ type, host, port }) { return type + "://" + host + ":" + port; }
  function closeProxyPicker(restoreFocus = false) {
    if (proxyPanel.hidden) return;
    proxyPanel.hidden = true;
    proxyTrigger.setAttribute("aria-expanded", "false");
    if (restoreFocus) proxyTrigger.focus();
  }
  function renderProxyPicker(t) {
    const { proxyProfiles, activeProxyId } = Core.proxyProfileState(data);
    const active = proxyProfiles.find(profile => profile.id === activeProxyId);
    const endpoint = active ? proxyEndpoint(active.config) : "";
    const canChoose = proxyProfiles.length > 0;
    const label = active?.name || endpoint || t[!dataLoaded ? (loadFailed ? "proxies-unavailable" : "loading") : canChoose ? "choose-proxy" : "add-proxy"];
    if (proxyName.textContent !== label) proxyName.textContent = label;
    proxyTrigger.title = active?.name ? label + " · " + endpoint : label;
    proxyTrigger.setAttribute("aria-label", active ? t["choose-proxy"] + " · " + label : label);
    proxyTrigger.disabled = !dataLoaded;
    proxyTrigger.setAttribute("aria-disabled", String(mutationBusy));
    proxyChevron.toggleAttribute("hidden", !canChoose);
    if (!canChoose || mutationBusy) closeProxyPicker(proxyPanel.contains(document.activeElement));
    if (canChoose) proxyTrigger.setAttribute("aria-expanded", String(!proxyPanel.hidden));
    else proxyTrigger.removeAttribute("aria-expanded");
    if (proxyPanel.hidden) return;

    const focusedId = proxyList.contains(document.activeElement) ? document.activeElement.dataset.proxyId : undefined;
    const entries = document.createDocumentFragment();
    let focusTarget;
    for (const profile of proxyProfiles) {
      const entry = proxyOptionTemplate.content.cloneNode(true);
      const button = entry.querySelector("button");
      const name = entry.querySelector(".proxy-option-name");
      const selected = profile.id === activeProxyId;
      button.dataset.proxyId = profile.id;
      if (selected) button.setAttribute("aria-current", "true");
      if (profile.id === focusedId) focusTarget = button;
      name.textContent = profile.name;
      name.hidden = !profile.name;
      entry.querySelector(".proxy-option-endpoint").textContent = proxyEndpoint(profile.config);
      entry.querySelector(".proxy-option-check").toggleAttribute("hidden", !selected);
      entries.append(entry);
    }
    proxyList.replaceChildren(entries);
    if (focusedId) (focusTarget || proxyList.querySelector("button")).focus({ preventScroll: true });
  }
  function render() {
    const t = TRANSLATIONS[currentLanguage];
    globalToggle.checked = !!data.proxyEnabled;
    autoDetectToggle.checked = !!data.autoDetect;
    const state = dataLoaded ? Core.routingState(data.proxyEnabled, data.proxyStatus) : (loadFailed ? "error" : "pending");
    statusBar.className = "status-bar " + (state === "active" ? "active" : state === "error" ? "error" : "inactive");
    statusText.textContent = !dataLoaded && !loadFailed ? t["status-loading"] : t["status-" + (state === "disabled" ? "inactive" : state)] || t["status-pending"];
    statusBar.title = data.proxyStatus?.error || "";
    renderProxyPicker(t);
    sitesCount.textContent = allSites.length;
    const query = searchInput.value.trim().toLowerCase();
    if (renderedSites !== allSites || renderedQuery !== query || renderedLanguage !== currentLanguage || renderedBusy !== mutationBusy) {
      const focusedRow = document.activeElement?.closest(".site-item");
      if (focusedRow) listFocus = { domain: focusedRow.dataset.domain, index: [...sitesList.children].indexOf(focusedRow) };
      const changedQuery = query !== renderedQuery;
      const limit = changedQuery ? rowsPerPage : Math.max(rowsPerPage, sitesList.childElementCount);
      matches = query ? allSites.filter(domain => domain.includes(query)) : allSites;
      renderedSites = allSites; renderedQuery = query; renderedLanguage = currentLanguage; renderedBusy = mutationBusy;
      sitesList.replaceChildren();
      appendSiteRows(limit);
      if (changedQuery) sitesScroller.scrollTop = 0;
    }
    emptyState.hidden = matches.length > 0;
    emptyState.querySelector("p").textContent = t[allSites.length ? "no-results" : !data.proxyConfig && dataLoaded ? "empty-unconfigured" : "empty-state-text"];
    btnClearAll.textContent = t[btnClearAll.classList.contains("confirm-state") ? "clear-all-confirm" : "clear-all"];
    btnClearAll.disabled = mutationBusy || !allSites.length;
    btnManualAdd.disabled = mutationBusy || !dataLoaded;
    globalToggle.disabled = mutationBusy || !dataLoaded;
    autoDetectToggle.disabled = autoDetectBusy || !dataLoaded;
    if (!mutationBusy && listFocus) {
      if (document.activeElement === document.body) {
        const rows = [...sitesList.children];
        (rows.find(row => row.dataset.domain === listFocus.domain) || rows[Math.min(listFocus.index, rows.length - 1)])?.querySelector(".btn-remove").focus();
        if (!rows.length) manualInput.focus();
      }
      listFocus = null;
    }
    updateCurrentButton();
  }
  function appendSiteRows(count) {
    const start = sitesList.childElementCount;
    const fragment = document.createDocumentFragment();
    for (const domain of matches.slice(start, start + count)) {
      const item = document.createElement("li"); item.className = "site-item"; item.dataset.domain = domain;
      const left = document.createElement("div"); left.className = "site-left";
      const dot = document.createElement("span"); dot.className = "soft-dot"; dot.setAttribute("aria-hidden", "true");
      const label = document.createElement("span"); label.className = "site-name"; label.textContent = domain; label.title = domain;
      left.append(dot, label);
      const button = document.createElement("button"); button.className = "btn-remove"; button.type = "button"; button.textContent = "×";
      button.title = TRANSLATIONS[currentLanguage]["remove-site"].replace("{domain}", domain);
      button.setAttribute("aria-label", button.title); button.disabled = mutationBusy;
      item.append(left, button); fragment.append(item);
    }
    sitesList.append(fragment);
  }
  sitesScroller.addEventListener("scroll", () => {
    if (sitesList.childElementCount < matches.length && sitesScroller.scrollTop + sitesScroller.clientHeight >= sitesScroller.scrollHeight - 32) appendSiteRows(rowsPerPage);
  });
  sitesList.addEventListener("focusin", event => {
    if (sitesList.lastElementChild?.contains(event.target)) appendSiteRows(rowsPerPage);
  });
  sitesList.addEventListener("click", event => {
    const row = event.target.closest(".btn-remove")?.closest(".site-item");
    if (!row) return;
    const domain = row.dataset.domain;
    mutate({ action: "REMOVE_SITE", domain }, () => TRANSLATIONS[currentLanguage]["alert-removed"].replace("{domain}", domain));
  });
  function updateCurrentButton() {
    const covered = Core.matchesSite(activeTabDomain, allSites);
    const configured = !!data.proxyConfig;
    const directOnly = Core.isDirectOnlyHost(activeTabDomain);
    document.getElementById("btn-unlock-current-text").textContent = TRANSLATIONS[currentLanguage][!configured ? "setup-proxy" : directOnly ? "direct-only" : covered ? "already-unlocked" : "unlock-site"];
    btnUnlockCurrent.disabled = mutationBusy || !dataLoaded || (configured && (!activeTabDomain || covered || directOnly));
  }
  async function checkCurrentTab() {
    const generation = ++tabCheck;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (generation !== tabCheck) return;
      const url = new URL(tab?.url || "");
      activeTabId = tab.id; activeTabURL = tab.url;
      activeTabDomain = /^https?:$/.test(url.protocol) ? Core.normalizeDomain(url.hostname) : "";
      if (!Core.isValidDomain(activeTabDomain) && !Core.isDirectOnlyHost(activeTabDomain)) activeTabDomain = "";
      currentDomainText.textContent = activeTabDomain || TRANSLATIONS[currentLanguage]["chrome-internal"];
    } catch {
      if (generation !== tabCheck) return;
      activeTabDomain = ""; activeTabId = null;
      currentDomainText.textContent = TRANSLATIONS[currentLanguage]["retrieval-error"];
    }
    updateCurrentButton();
  }
  async function refreshData() {
    data = await chrome.storage.local.get(["proxyEnabled", "autoDetect", "proxySites", ...Core.PROXY_PROFILE_KEYS, "proxyStatus", "language"]);
    dataLoaded = true; loadFailed = false;
    allSites = Array.isArray(data.proxySites) ? data.proxySites : [];
    render();
  }
  async function mutate(message, success, reloadTab) {
    if (mutationBusy) return false;
    mutationBusy = true; render();
    try {
      await sendRuntimeMessage(message);
      await refreshData();
      if (success) showPopupAlert(success);
      else if (activeAlert && !activeAlert.fieldError) hideAlert();
      if (reloadTab && Core.routingState(data.proxyEnabled, data.proxyStatus) === "active") {
        const tab = await chrome.tabs.get(reloadTab.id);
        if (tab.url === reloadTab.url) await chrome.tabs.reload(reloadTab.id);
      }
      return true;
    } catch (error) { showError(error); await refreshData().catch(() => {}); return false; }
    finally { mutationBusy = false; render(); }
  }
  async function addDomain(value, reloadTab) {
    const domain = Core.normalizeDomain(value);
    const directOnly = Core.isDirectOnlyHost(domain);
    if (!Core.isValidDomain(domain) || directOnly) {
      manualInput.setAttribute("aria-invalid", "true");
      manualInput.setAttribute("aria-describedby", "popup-alert-message");
      showPopupAlert(() => TRANSLATIONS[currentLanguage][directOnly ? "direct-only" : "alert-invalid-domain"], "error", true);
      manualInput.focus();
      return false;
    }
    return mutate({ action: "ADD_SITE", domain }, () => TRANSLATIONS[currentLanguage]["alert-added"].replace("{domain}", domain), reloadTab);
  }
  globalToggle.addEventListener("change", () => mutate({ action: "SET_PROXY_ENABLED", enabled: globalToggle.checked }));
  autoDetectToggle.addEventListener("change", async () => {
    const previous = !!data.autoDetect;
    const next = autoDetectToggle.checked;
    autoDetectBusy = true;
    autoDetectToggle.disabled = true;
    try { await chrome.storage.local.set({ autoDetect: next }); data.autoDetect = next; }
    catch (error) { data.autoDetect = previous; showError(error); }
    finally { autoDetectBusy = false; render(); }
  });
  function openOptions() { return Promise.resolve().then(() => chrome.runtime.openOptionsPage()).catch(showError); }
  proxyTrigger.addEventListener("click", () => {
    if (!dataLoaded || mutationBusy) return;
    if (!Core.proxyProfileState(data).proxyProfiles.length) { openOptions(); return; }
    if (!proxyPanel.hidden) { closeProxyPicker(true); return; }
    proxyPanel.hidden = false;
    renderProxyPicker(TRANSLATIONS[currentLanguage]);
    (proxyList.querySelector('[aria-current="true"]') || proxyList.querySelector("button"))?.focus();
  });
  proxyList.addEventListener("click", event => {
    const button = event.target.closest("[data-proxy-id]");
    if (!button || mutationBusy) return;
    closeProxyPicker(true);
    const profileId = button.dataset.proxyId;
    if (profileId !== Core.proxyProfileState(data).activeProxyId) {
      mutate({ action: "ACTIVATE_PROXY_PROFILE", profileId });
    }
  });
  proxyPicker.addEventListener("keydown", event => {
    if (event.key !== "Escape" || proxyPanel.hidden) return;
    event.preventDefault();
    event.stopPropagation();
    closeProxyPicker(true);
  });
  proxyPicker.addEventListener("focusout", event => {
    if (event.relatedTarget && !proxyPicker.contains(event.relatedTarget)) closeProxyPicker();
  });
  document.addEventListener("pointerdown", event => {
    if (!proxyPicker.contains(event.target)) closeProxyPicker();
  });
  btnUnlockCurrent.addEventListener("click", () => !data.proxyConfig ? openOptions() : addDomain(activeTabDomain, { id: activeTabId, url: activeTabURL }));
  btnManualAdd.addEventListener("click", async () => {
    const submittedValue = manualInput.value;
    if (await addDomain(submittedValue) && manualInput.value === submittedValue) manualInput.value = "";
  });
  manualInput.addEventListener("input", () => {
    manualInput.removeAttribute("aria-invalid"); manualInput.removeAttribute("aria-describedby");
    if (activeAlert?.fieldError) hideAlert();
  });
  manualInput.addEventListener("keydown", event => { if (event.key === "Enter") { event.preventDefault(); btnManualAdd.click(); } });
  searchInput.addEventListener("input", render);
  btnClearAll.addEventListener("click", async () => {
    if (mutationBusy) return;
    if (!btnClearAll.classList.contains("confirm-state")) {
      btnClearAll.classList.add("confirm-state"); render();
      clearTimer = setTimeout(() => { btnClearAll.classList.remove("confirm-state"); render(); }, 4000);
      return;
    }
    clearTimeout(clearTimer); btnClearAll.classList.remove("confirm-state");
    await mutate({ action: "REPLACE_SITES", sites: [] }, () => TRANSLATIONS[currentLanguage]["alert-all-cleared"]);
  });
  btnOpenOptions.addEventListener("click", openOptions);
  document.getElementById("lang-toggle").addEventListener("click", async () => {
    try {
      const language = currentLanguage === "uk" ? "en" : "uk";
      await chrome.storage.local.set({ language }); applyLanguage(language);
    } catch (error) { showError(error); }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    for (const [key, change] of Object.entries(changes)) data[key] = change.newValue;
    if (changes.proxySites) allSites = Array.isArray(data.proxySites) ? data.proxySites : [];
    if (changes.language) applyLanguage(data.language); else render();
  });
  try {
    mutationBusy = true;
    await refreshData();
    applyLanguage(data.language);
  } catch (error) { loadFailed = true; showError(error); }
  finally { mutationBusy = false; render(); }
});
