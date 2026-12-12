// Options Page JavaScript for SurfFlow

(async () => {

  document.getElementById("extension-version").textContent = "SurfFlow " + chrome.runtime.getManifest().version;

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

  const retrySettings = document.getElementById("retry-settings");
  let pendingRefresh = null;

  // Elements - Global Alert Banner
  const globalAlert = document.getElementById("global-status-alert");
  const alerts = new Map(), fieldErrors = new Map();
  let activeSection = "proxy";

  let currentLanguage = "uk"; // Default language

  const Core = SurfFlowCore;
  const renderTheme = setupThemeButton(showError);
  let proxyDirty = false, proxyBusy = false;
  let storedProxySettings = {}, proxySettings = {}, proxySelection;
  let pendingDeleteId, savedProxyDraft, baseProxyProfile, activeTest, editorTest;
  const profileTests = new Map();
  const badgeChoices = [...document.querySelectorAll('input[name="badge-display"]')];
  let badgeDisplay = "count", badgeBusy = false, badgeFeedback = null;


  function applyLanguage(lang) {
    currentLanguage = Object.hasOwn(TRANSLATIONS, lang) ? lang : "uk";
    document.documentElement.lang = currentLanguage;
    renderTheme(document.documentElement.dataset.theme);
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
    renderProxyWorkspace(); renderLastTest(); sitesPanel.renderBackupPreview(); renderBadgeFeedback();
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
  // The write is already committed. A failed read must never replay it.
  async function refreshAfterCommit(id, section) {
    if (id === undefined) selectProxy(undefined);
    try {
      updateProxySettings(await chrome.storage.local.get(Core.PROXY_PROFILE_KEYS));
      if (id !== undefined) selectProxy(getProxyProfile(id) ? id : undefined);
      pendingRefresh = null;
      retrySettings.hidden = true;
      return true;
    } catch {
      pendingRefresh = { id, section };
      retrySettings.hidden = false;
      retrySettings.disabled = false;
      showStatusAlert(() => TRANSLATIONS[currentLanguage]["refresh-saved-" + section], "error", section);
      retrySettings.focus();
      return false;
    }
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
    } else if (profileId === proxySelection || changeProxyEditor(profileId)) {
      // The selected row can be many screens below the editor.
      proxyEditor.scrollIntoView({ block: "nearest" });
      proxyEditorTitle.focus();
    }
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
  function setProxyBusy(busy) {
    // Keep stale profile controls locked until a read-only retry succeeds.
    busy = busy || !!pendingRefresh;
    proxyBusy = busy;
    proxyForm.setAttribute("aria-busy", String(busy));
    for (const element of proxyForm.elements) element.disabled = busy;
    renderProxyWorkspace();
    syncAuth();
    sitesPanel.updateBackupButtons();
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
      if (!await refreshAfterCommit(creating ? undefined : saved.profileId, "proxy")) return;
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
  const sitesPanel = createSitesPanel({
    strings: () => TRANSLATIONS[currentLanguage],
    proxyIsBusy: () => proxyBusy,
    sitesVisible: () => activeSection === "sites",
    setProxyBusy, refreshAfterCommit, sendRuntimeMessage, proxyLabel,
    showStatusAlert, showError, hideAlert, clearFieldError, fieldError, localizedCoreError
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
    if (changes.proxySites) sitesPanel.sync(changes.proxySites.newValue || []);
    const profileChanges = Core.PROXY_PROFILE_KEYS.filter(key => Object.hasOwn(changes, key));
    if (profileChanges.length) {
      const next = { ...storedProxySettings };
      for (const key of profileChanges) next[key] = changes[key].newValue;
      updateProxySettings(next);
    }
  });
  async function loadSettings() {
    setProxyBusy(true);
    sitesPanel.setLoading(true);
    retrySettings.disabled = true;
    for (const radio of badgeChoices) radio.disabled = true;
    try {
      const data = await chrome.storage.local.get([...Core.PROXY_PROFILE_KEYS, "proxySites", "language", "badgeDisplay", "theme"]);
      renderTheme(data.theme);
      fillBadgeDisplay(data.badgeDisplay); renderBadgeCount(data.proxySites);
      updateProxySettings(data);
      selectProxy(undefined);
      sitesPanel.fillSites(data.proxySites || []);
      applyLanguage(data.language);
      if (!retrySettings.hidden) {
        for (const section of Object.keys(sections)) hideAlert(section);
        retrySettings.hidden = true;
        tabLinks[activeSection].focus();
      }
      setProxyBusy(false);
      sitesPanel.setLoading(false);
      for (const radio of badgeChoices) radio.disabled = false;
    } catch (error) {
      retrySettings.hidden = false;
      retrySettings.disabled = false;
      showError(error);
    }
  }
  retrySettings.addEventListener("click", async () => {
    if (!pendingRefresh) return loadSettings();
    const { id, section } = pendingRefresh;
    retrySettings.disabled = true;
    if (await refreshAfterCommit(id, section)) {
      hideAlert(section);
      setProxyBusy(false);
      tabLinks[activeSection].focus();
    }
  });
  await loadSettings();
})();
