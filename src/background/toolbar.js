/* Toolbar presentation only: never changes proxy configuration. */
(function (root) {
  "use strict";
  const ICONS = { 16: "icons/icon16.png", 48: "icons/icon48.png", 128: "icons/icon128.png" };
  let activeIconsPromise;
  function normalizeDisplay(value) { return value === "status" ? "status" : "count"; }
  function model({ state, count = 0, display, language }) {
    const active = state === "active", error = state === "error", empty = state === "empty";
    const total = Number.isSafeInteger(count) && count >= 0 ? count : 0;
    const en = language === "en";
    const description = error ? (en ? "Routing error" : "Помилка маршрутизації")
      : active ? (en ? "Proxy routes active" : "Маршрути через проксі активні")
      : empty ? (en ? "No sites configured" : "Список сайтів порожній")
      : (en ? "Disabled" : "Вимкнено");
    return {
      text: error ? "!" : normalizeDisplay(display) === "count" && (active || empty) ? (total > 999 ? "999+" : String(total)) : "",
      color: error ? "#f43f5e" : active ? "#10b981" : "#718096",
      activeDot: active && normalizeDisplay(display) === "status",
      title: "SurfFlow · " + description + (active || empty ? " · " + (en ? "Sites: " : "Сайтів: ") + total : "")
    };
  }
  async function activeIcons() {
    if (!activeIconsPromise) activeIconsPromise = (async () => {
      const response = await fetch(chrome.runtime.getURL("icons/icon128.png"));
      if (!response.ok) throw new Error("Toolbar icon unavailable");
      const bitmap = await createImageBitmap(await response.blob());
      try {
        const images = {};
        for (const size of [16, 24, 32, 48]) {
          const canvas = new OffscreenCanvas(size, size), context = canvas.getContext("2d");
          context.drawImage(bitmap, 0, 0, size, size);
          const scale = size / 16;
          context.beginPath(); context.arc(12.5 * scale, 12.5 * scale, 3.25 * scale, 0, Math.PI * 2);
          context.fillStyle = "#ffffff"; context.fill();
          context.beginPath(); context.arc(12.5 * scale, 12.5 * scale, 2.5 * scale, 0, Math.PI * 2);
          context.fillStyle = "#10b981"; context.fill();
          images[size] = context.getImageData(0, 0, size, size);
        }
        return images;
      } finally { bitmap.close(); }
    })().catch(error => { activeIconsPromise = null; throw error; });
    return activeIconsPromise;
  }
  async function render(view, action, makeIcons = activeIcons) {
    let text = view.text;
    if (view.activeDot) {
      try { await action.setIcon({ imageData: await makeIcons() }); }
      catch { await action.setIcon({ path: ICONS }); text = "●"; }
    } else await action.setIcon({ path: ICONS });
    await action.setBadgeBackgroundColor({ color: view.color });
    // Older supported Chromium versions choose their own badge text color.
    if (action.setBadgeTextColor) await action.setBadgeTextColor({ color: "#ffffff" });
    await action.setBadgeText({ text });
    await action.setTitle({ title: view.title });
  }
  const api = Object.freeze({ normalizeDisplay, model, render, activeIcons });
  root.SurfFlowToolbar = api;
  if (typeof module !== "undefined") module.exports = api;
})(globalThis);
