"use strict";

function createSitesPanel({
  strings, proxyIsBusy, sitesVisible, setProxyBusy, refreshAfterCommit,
  sendRuntimeMessage, proxyLabel, showStatusAlert, showError, hideAlert,
  clearFieldError, fieldError, localizedCoreError
}) {
  const Core = SurfFlowCore;
  let sitesBusy = false, sitesDirty = false;
  // Elements - Sites List Control
  const sitesTextarea = document.getElementById("sites-textarea");
  const btnSaveSites = document.getElementById("btn-save-sites");
  const btnExportSites = document.getElementById("btn-export-sites");
  const backupLimitMiB = 16;
  const backupLimitBytes = backupLimitMiB * 1024 * 1024;
  let baseSites = null;
  const backupFile = document.getElementById("backup-file");
  const backupButtons = ["btn-export-backup", "btn-import-backup", "btn-apply-backup", "btn-cancel-backup"].map(id => document.getElementById(id));
  let pendingBackup = null, backupBusy = false, backupGeneration = 0;

  sitesTextarea.addEventListener("input", () => { sitesDirty = true; clearFieldError(sitesTextarea); });
  btnSaveSites.addEventListener("click", async () => {
    if (sitesBusy || baseSites === null) return;
    try {
      const sites = readSites();
      sitesBusy = true; btnSaveSites.disabled = true; sitesTextarea.readOnly = true;
      updateBackupButtons();
      const result = await sendRuntimeMessage({ action: "REPLACE_SITES", sites, baseSites });
      fillSites(result.sites);
      showStatusAlert(() => strings()["alert-sites-saved"].replace("{count}", result.sites.length), "success", "sites");
    } catch (error) { showError(error, "sites"); }
    finally { sitesBusy = false; btnSaveSites.disabled = false; sitesTextarea.readOnly = false; updateBackupButtons(); }
  });
  btnExportSites.addEventListener("click", () => {
    try {
      const sites = readSites();
      if (!sites.length) return showStatusAlert(() => strings()["alert-export-empty"], "error", "sites");
      downloadText(sites.join("\n") + "\n", "surfflow-sites.txt", "text/plain;charset=utf-8");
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
  function updateBackupButtons() { for (const button of backupButtons) button.disabled = backupBusy || proxyIsBusy() || sitesBusy; }
  function renderBackupPreview() {
    document.getElementById("backup-preview").hidden = !pendingBackup;
    if (!pendingBackup) return;
    const { proxySites, proxyProfiles, activeProxyId } = pendingBackup.settings;
    const profile = proxyProfiles.find(item => item.id === activeProxyId), t = strings();
    document.getElementById("backup-summary").textContent = t["backup-summary"]
      .replace("{count}", proxySites.length).replace("{proxies}", proxyProfiles.length)
      .replace("{server}", () => profile ? proxyLabel(profile) : t["backup-none"]);
  }
  function downloadText(text, filename, type) {
    const url = URL.createObjectURL(new Blob([text], { type })), link = document.createElement("a");
    link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  document.getElementById("btn-export-backup").addEventListener("click", async () => {
    if (backupBusy || proxyIsBusy() || sitesBusy) return;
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
    const message = () => strings()[key].replace("{limit}", backupLimitMiB);
    const error = new Error(message());
    error.uiMessage = message;
    return error;
  }
  document.getElementById("btn-cancel-backup").addEventListener("click", () => { pendingBackup = null; renderBackupPreview(); document.getElementById("btn-import-backup").focus(); });
  document.getElementById("btn-apply-backup").addEventListener("click", async () => {
    if (!pendingBackup || backupBusy || proxyIsBusy() || sitesBusy) return;
    const backup = pendingBackup;
    let applied = false;
    backupBusy = true; sitesBusy = true; btnSaveSites.disabled = true; sitesTextarea.readOnly = true; setProxyBusy(true);
    try {
      await sendRuntimeMessage({ action: "RESTORE_BACKUP", backup });
      // Consume the preview before any further reads. A retry can only refresh profiles.
      applied = true;
      pendingBackup = null;
      renderBackupPreview();
      fillSites(backup.settings.proxySites);
      clearFieldError(sitesTextarea);
      if (!await refreshAfterCommit(undefined, "sites")) return;
      showStatusAlert(() => strings()["backup-restored"], "success", "sites");
    } catch (error) { showError(error, "sites"); }
    finally {
      backupBusy = sitesBusy = false;
      sitesTextarea.readOnly = btnSaveSites.disabled = false;
      setProxyBusy(false);
      if (sitesVisible() && !proxyIsBusy()) {
        document.getElementById(applied ? "btn-import-backup" : "btn-apply-backup").focus();
      }
    }
  });

  return {
    fillSites, renderBackupPreview, updateBackupButtons,
    sync(sites) {
      if (baseSites !== null && !sitesDirty && !sitesBusy) fillSites(sites);
    },
    setLoading(loading) {
      sitesTextarea.readOnly = btnExportSites.disabled = btnSaveSites.disabled = loading;
      if (loading) baseSites = null;
    }
  };
}
