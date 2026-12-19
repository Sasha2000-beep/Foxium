"use strict";

{
  const key = "start.settings.v1";
  const root = document.documentElement;
  const dialog = byId("settings");
  const palette = byId("theme-palette");
  const library = document.querySelector(".library");
  const showShortcuts = byId("show-shortcuts");
  const showAddSite = byId("show-add-site");
  const showGoogleLinks = byId("show-google-links");
  const showConnection = byId("show-connection");
  const googleLinks = byId("google-links");
  const googleLinkSettings = byId("google-link-settings");
  const googleControls = [...googleLinkSettings.querySelectorAll("input")].map(input => ({
    input, control: byId(input.getAttribute("aria-controls"))
  }));
  const connectionIndicator = byId("connection-indicator");
  const shortcutModes = byId("shortcut-modes");
  const message = byId("settings-message");
  const avatar = byId("account-avatar");
  const accountIcon = avatar.previousElementSibling;
  const avatarFile = byId("avatar-file");
  const chooseAvatar = byId("choose-avatar");
  const removeAvatar = byId("remove-avatar");
  const avatarStatus = byId("avatar-status");
  const aiDestination = byId("ai-destination");
  const aiStatus = byId("ai-settings-status");
  const searchEngine = byId("search-engine");
  const tabIcon = byId("tab-icon");
  const defaultTabIcon = tabIcon.href;
  const searchForm = document.querySelector(".search");
  const searchInput = searchForm.querySelector('input[type="search"]');
  const googleBrand = document.getElementById("google-search-brand");
  const searchBrand = document.getElementById("search-brand");
  const brandIcon = searchBrand.querySelector("img");
  const brandName = searchBrand.querySelector("span");
  const systemTheme = matchMedia("(prefers-color-scheme: dark)");
  const access = { permissions: ["topSites"] };
  const tools = {
    attachments: document.querySelector(".attachments"),
    voice: byId("voice-search"),
    image: byId("image-search"),
    ai: byId("ai-mode")
  };
  const themes = {
    graphite: ["Графит", "#10191e", "#ecf1f3"],
    turquoise: ["Бирюзовый", "#103b46", "#cef2ef"],
    blue: ["Синий", "#152b4e", "#dce9fb"],
    violet: ["Фиолетовый", "#2b213d", "#ece3fa"],
    forest: ["Зелёный", "#1e3427", "#dfefdf"],
    olive: ["Оливковый", "#373524", "#efedcf"],
    bronze: ["Бронзовый", "#382922", "#f5e4d7"],
    berry: ["Ягодный", "#402533", "#f7e3ec"]
  };
  const visibilityDefaults = {
    showAddSite: true, showGoogleLinks: true, showConnection: true,
    ...Object.fromEntries(googleControls.map(({ input }) => [input.value, true]))
  };
  const initial = {
    mode: "dark", theme: "graphite", show: true, source: "mine", hiddenTools: [],
    avatar: "", aiUrl: "", searchEngine: "google", ...visibilityDefaults
  };
  let settings = read();
  let request = 0;
  backup.register(key, "settings", read, (value) => {
    const config = { ...visibilityDefaults, ...value };
    return backup.fields(config, Object.keys(initial)) &&
      Object.keys(visibilityDefaults).every(field => typeof config[field] === "boolean") &&
      ["light", "dark", "system"].includes(config.mode) &&
      typeof config.theme === "string" && Object.hasOwn(themes, config.theme) && typeof config.show === "boolean" &&
      ["mine", "frequent"].includes(config.source) && searchEngines.has(config.searchEngine) &&
      backup.uniqueList(config.hiddenTools, id => typeof id === "string" && Object.hasOwn(tools, id)) &&
      (config.aiUrl === "" || backup.webUrl(config.aiUrl)) && typeof config.avatar === "string" &&
      (config.avatar === "" || /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/.test(config.avatar));
  }, initial);

  function read() {
    try {
      return { ...initial, ...JSON.parse(localStorage.getItem(key) || "{}") };
    } catch {
      return { ...initial };
    }
  }

  function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function change(values) {
    const next = { ...read(), ...values };
    try {
      backup.save(key, next);
      settings = next;
      return true;
    } catch {
      showMessage("Не удалось сохранить настройки.");
      return false;
    }
  }

  function applyTheme() {
    const [, dark, light] = themes[settings.theme] ?? themes.graphite;
    const isDark = settings.mode === "system" ? systemTheme.matches : settings.mode === "dark";
    root.dataset.scheme = isDark ? "dark" : "light";
    root.style.setProperty("--page", isDark ? dark : light);
    if (settings.theme === "graphite" && isDark) root.style.removeProperty("--shortcut-color");
    else root.style.setProperty("--shortcut-color", `color-mix(in srgb, ${dark} 82%, #60858d)`);
  }

  function applyControls() {
    for (const input of dialog.querySelectorAll('input[name="theme-mode"]')) input.checked = input.value === settings.mode;
    for (const input of palette.querySelectorAll("input")) input.checked = input.value === settings.theme;
    for (const input of shortcutModes.querySelectorAll("input")) input.checked = input.value === settings.source;
    for (const input of dialog.querySelectorAll('input[name="search-tool"]')) {
      const tool = tools[input.value];
      const checked = !settings.hiddenTools.includes(input.value);
      if (!checked && !tool.hidden && input.value === "voice" && tool.getAttribute("aria-pressed") === "true") tool.click();
      if (!checked && !tool.hidden && input.value === "attachments" &&
          byId("attachments-toggle").getAttribute("aria-expanded") === "true") byId("attachments-toggle").click();
      tool.hidden = !checked;
      input.checked = checked;
    }
    showShortcuts.checked = settings.show;
    showAddSite.checked = settings.showAddSite;
    shortcutModes.disabled = !settings.show;
    library.hidden = !settings.show;
    add.hidden = !settings.show || !settings.showAddSite || settings.source === "frequent";
    applyGoogleControls();
    showConnection.checked = settings.showConnection;
    const hideConnection = !settings.showConnection;
    if (connectionIndicator.hidden !== hideConnection) {
      connectionIndicator.hidden = hideConnection;
      connectionIndicator.dispatchEvent(new Event("connection-visibility-change"));
    }
  }

  function applyGoogleControls() {
    showGoogleLinks.checked = settings.showGoogleLinks;
    googleLinkSettings.disabled = !settings.showGoogleLinks;
    for (const { input, control } of googleControls) {
      input.checked = settings[input.value];
      control.hidden = !input.checked;
      const panel = control.popoverTargetElement;
      if ((!settings.showGoogleLinks || control.hidden) && panel?.matches(":popover-open")) panel.hidePopover();
    }
    googleLinks.hidden = !settings.showGoogleLinks || googleControls.every(({ control }) => control.hidden);
  }

  function applyAvatar() {
    const photo = settings.avatar;
    if (photo) {
      if (avatar.getAttribute("src") !== photo) avatar.src = photo;
    } else {
      avatar.removeAttribute("src");
    }
    avatar.hidden = !photo;
    accountIcon.toggleAttribute("hidden", Boolean(photo));
    chooseAvatar.textContent = photo ? "Сменить фото" : "Выбрать фото";
    removeAvatar.hidden = !photo;
  }

  function showAvatarStatus(text) {
    avatarStatus.textContent = text;
    avatarStatus.hidden = !text;
  }

  async function saveAvatar(file) {
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      showAvatarStatus("Выбери фото размером до 16 МБ.");
      return;
    }
    chooseAvatar.disabled = true;
    removeAvatar.disabled = true;
    try {
      const bitmap = await createImageBitmap(file);
      try {
        const size = Math.min(bitmap.width, bitmap.height);
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 128;
        canvas.getContext("2d").drawImage(bitmap, (bitmap.width - size) / 2, (bitmap.height - size) / 2,
          size, size, 0, 0, canvas.width, canvas.height);
        if (change({ avatar: canvas.toDataURL("image/png") })) applyAvatar();
        else showAvatarStatus("Не удалось сохранить фото.");
      } finally {
        bitmap.close();
      }
    } catch {
      showAvatarStatus("Не удалось открыть фото. Попробуй PNG, JPG или WebP.");
    } finally {
      chooseAvatar.disabled = false;
      removeAvatar.disabled = false;
    }
  }

  async function updateShortcutView() {
    const current = ++request;
    let sites = null;
    if (settings.show && settings.source === "frequent") {
      sites = [];
      try {
        const visited = await chrome.topSites?.get() ?? [];
        const unique = new Set();
        for (const { url: address, title } of visited) {
          const url = new URL(address);
          if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || unique.has(url.href)) continue;
          unique.add(url.href);
          sites.push({ id: url.href, name: title || url.hostname, url: url.href });
        }
      } catch {
        if (current === request) showMessage("Не удалось загрузить часто посещаемые сайты.");
      }
    }
    if (current !== request) return;
    if (frequentSites !== null || sites !== null) {
      frequentSites = sites;
      render();
    }
  }

  function apply() {
    applyTheme();
    applyAvatar();
    applyControls();
    applyAiDestination();
    applySearchEngine();
    void updateShortcutView();
  }

  function applySearchEngine() {
    const id = searchEngines.has(settings.searchEngine) ? settings.searchEngine : initial.searchEngine;
    const { action, param, label, name, icon } = searchEngines.get(id);
    document.title = name;
    const iconUrl = id === "google" ? defaultTabIcon : new URL(`icons/tab-${id}.png`, location.href).href;
    if (tabIcon.href !== iconUrl) tabIcon.href = iconUrl;
    searchEngine.value = id;
    if (searchForm.dataset.engine !== id) {
      searchForm.dataset.engine = id;
      searchForm.dispatchEvent(new Event("search-engine-change"));
    }
    searchForm.action = action;
    searchInput.name = param;
    searchInput.placeholder = name;
    searchInput.setAttribute("aria-label", label);
    if (icon) {
      brandIcon.src = `icons/${icon}`;
      brandName.textContent = name;
    }
    googleBrand.hidden = Boolean(icon);
    searchBrand.hidden = !icon;
  }

  function applyAiDestination() {
    tools.ai.dataset.customUrl = settings.aiUrl;
    tools.ai.dispatchEvent(new Event("ai-destination-change"));
  }

  function showAiStatus(text, error = false) {
    aiStatus.textContent = text;
    aiStatus.hidden = !text;
    aiStatus.toggleAttribute("data-error", error);
    aiDestination.setAttribute("aria-invalid", String(error));
  }

  for (const [value, [name, dark, light]] of Object.entries(themes)) {
    const label = document.createElement("label");
    label.className = "theme-swatch";
    label.title = name;
    label.style.setProperty("--swatch-dark", dark);
    label.style.setProperty("--swatch-light", light);
    const input = document.createElement("input");
    input.type = "radio";
    input.name = "theme-color";
    input.value = value;
    input.setAttribute("aria-label", name);
    label.append(input, document.createElement("span"));
    palette.append(label);
  }

  byId("open-settings").addEventListener("click", () => {
    aiDestination.value = settings.aiUrl;
    showAiStatus("");
    dialog.showModal();
  });
  for (const [id, engine] of searchEngines) {
    searchEngine.add(new Option(engine.name, id));
  }
  byId("ai-settings-form").addEventListener("submit", (event) => {
    event.preventDefault();
    let url = "";
    try {
      if (aiDestination.value.trim()) url = parseAddress(aiDestination.value).href;
    } catch (problem) {
      showAiStatus(problem.message, true);
      aiDestination.focus();
      return;
    }
    if (!change({ aiUrl: url })) {
      showAiStatus("Не удалось сохранить ссылку.", true);
      return;
    }
    aiDestination.value = url;
    applyAiDestination();
    showAiStatus(url ? "Ссылка сохранена." : "Режим ИИ Google восстановлен.");
  });
  aiDestination.addEventListener("input", () => showAiStatus(""));
  byId("close-settings").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close();
  });
  byId("reset-theme").addEventListener("click", () => {
    change({ mode: initial.mode, theme: initial.theme });
    apply();
  });
  chooseAvatar.addEventListener("click", () => {
    showAvatarStatus("");
    avatarFile.value = "";
    avatarFile.click();
  });
  byId("avatar-dialog").addEventListener("close", () => showAvatarStatus(""));
  avatarFile.addEventListener("change", () => void saveAvatar(avatarFile.files[0]));
  removeAvatar.addEventListener("click", () => {
    if (change({ avatar: "" })) {
      showAvatarStatus("");
      chooseAvatar.focus();
      applyAvatar();
    } else showAvatarStatus("Не удалось убрать фото.");
  });
  dialog.addEventListener("change", async ({ target }) => {
    if (target === aiDestination) return;
    showMessage("");
    if (target === searchEngine) {
      change({ searchEngine: target.value });
      applySearchEngine();
      return;
    }
    if (target === showShortcuts) change({ show: target.checked });
    if (target === showAddSite) change({ showAddSite: target.checked });
    if (target === showGoogleLinks) change({ showGoogleLinks: target.checked });
    if (target.name === "google-control") change({ [target.value]: target.checked });
    if (target === showConnection) change({ showConnection: target.checked });
    if (target.name === "theme-mode") change({ mode: target.value });
    if (target.name === "theme-color") change({ theme: target.value });
    if (target.name === "search-tool") {
      const hiddenTools = new Set(read().hiddenTools);
      if (target.checked) hiddenTools.delete(target.value);
      else hiddenTools.add(target.value);
      change({ hiddenTools: [...hiddenTools] });
    }
    if (target.name === "shortcut-mode") {
      if (target.value === "mine") change({ source: "mine" });
      else {
        shortcutModes.disabled = true;
        try {
          if (await chrome.permissions.request(access)) change({ source: "frequent" });
          else showMessage("Чтобы показать часто посещаемые сайты, нужен доступ Chrome.");
        } catch {
          showMessage("Не удалось получить доступ к часто посещаемым сайтам.");
        }
      }
    }
    apply();
  });
  globalThis.chrome?.permissions?.onRemoved.addListener((removed) => {
    if (removed.permissions?.includes("topSites") && settings.source === "frequent") {
      change({ source: "mine" });
      apply();
    }
  });
  systemTheme.addEventListener("change", applyTheme);
  window.addEventListener("storage", (event) => {
    if (event.key === key) {
      const previousUrl = settings.aiUrl;
      settings = read();
      if (previousUrl !== settings.aiUrl) aiDestination.value = settings.aiUrl;
      apply();
    }
  });
  apply();
}
