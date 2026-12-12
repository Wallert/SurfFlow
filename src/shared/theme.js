"use strict";

// One preference for the popup and every open settings page.
function setupThemeButton(onError) {
  const button = document.getElementById("theme-toggle");
  const root = document.documentElement;

  function render(theme) {
    root.dataset.theme = theme === "dark" ? "dark" : "light";
    const label = TRANSLATIONS[root.lang][root.dataset.theme === "dark" ? "switch-light" : "switch-dark"];
    button.title = label;
    button.setAttribute("aria-label", label);
  }

  button.addEventListener("click", async () => {
    const theme = root.dataset.theme === "dark" ? "light" : "dark";
    button.disabled = true;
    try {
      await chrome.storage.local.set({ theme });
      render(theme);
    } catch (error) {
      onError(error);
    } finally {
      button.disabled = false;
    }
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.theme) render(changes.theme.newValue);
  });
  return render;
}
