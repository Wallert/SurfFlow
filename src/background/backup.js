"use strict";

function backupQuotaError() {
  return Object.assign(new Error("Резервна копія не поміститься у сховище браузера / Backup exceeds browser storage capacity"), { code: "BACKUP_QUOTA" });
}
async function checkBackupSpace(changes) {
  const projected = { ...await chrome.storage.local.get(null), ...changes };
  const encoder = new TextEncoder();
  const bytesFor = value => encoder.encode(JSON.stringify(value)).length;
  let bytes = encoder.encode("proxyStatus").length + Math.max(
    Object.hasOwn(projected, "proxyStatus") ? bytesFor(projected.proxyStatus) : 0,
    bytesFor({ state: "disabled", error: "" })
  );
  for (const [key, value] of Object.entries(projected)) {
    if (key !== "proxyStatus") bytes += encoder.encode(key).length + bytesFor(value);
  }
  if (bytes > chrome.storage.local.QUOTA_BYTES) throw backupQuotaError();
}
async function prepareBackupRestore(backup) {
  const changes = { ...Core.parseBackup(backup), proxyEnabled: false };
  await checkBackupSpace(changes);
  return changes;
}
