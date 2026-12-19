"use strict";

const backup = (() => {
  const sections = new Map();
  const sync = globalThis.chrome?.storage?.sync;
  const settingsKey = "start.settings.v1";
  const syncKey = "start.privacy.sync";
  const syncEnabled = () => sync && localStorage.getItem(syncKey) === "true";
  const maxBytes = 10 * 1024 * 1024;
  const pendingKey = key => "start.sync.pending." + key;
  const queued = new Set();
  const removed = new Set();
  let running = false;

  function fields(value, names) {
    return value !== null && typeof value === "object" && !Array.isArray(value) &&
      Object.keys(value).length === names.length && names.every(name => Object.hasOwn(value, name));
  }

  function webUrl(value) {
    if (typeof value !== "string" || value.length > 4096 || !/^https?:\/\//i.test(value) || /[\s\\]/.test(value)) return false;
    try {
      const url = new URL(value);
      return !!url.hostname && !url.username && !url.password;
    } catch { return false; }
  }

  function uniqueList(value, accepts) {
    return Array.isArray(value) && new Set(value).size === value.length && value.every(accepts);
  }

  function register(key, name, read, valid, initial) {
    sections.set(key, { name, read, valid, initial });
  }

  function cloudValue(key, value) {
    if (key !== settingsKey) return value;
    const { avatar, ...preferences } = value;
    return preferences;
  }

  // Restore earlier writes if localStorage runs out of space partway through an import.
  function writeBatch(entries) {
    const changes = entries.map(([key, next]) => ({ key, next, old: localStorage.getItem(key) }))
      .filter(change => change.next !== change.old);
    const delta = ({ next, old }) => next.length - (old?.length ?? 0);
    changes.sort((a, b) => delta(a) - delta(b));
    const written = [];
    try {
      for (const change of changes) {
        localStorage.setItem(change.key, change.next);
        written.push(change);
      }
    } catch (error) {
      for (const { key, old } of written.reverse()) {
        if (old === null) localStorage.removeItem(key);
        else localStorage.setItem(key, old);
      }
      throw error;
    }
  }

  function saveAll(entries, importing = false) {
    const writes = entries.map(([key, value]) => [key, JSON.stringify(value)]);
    if (syncEnabled()) {
      for (const [key, value] of entries) {
        const previous = sections.get(key).read();
        if (importing || JSON.stringify(cloudValue(key, previous)) !== JSON.stringify(cloudValue(key, value)) ||
            localStorage.getItem(key) === null) {
          writes.push([pendingKey(key), crypto.randomUUID()]);
        }
      }
    }
    writeBatch(writes);
    if (syncEnabled()) schedule(entries.map(([key]) => key));
  }

  function refresh(key) {
    window.dispatchEvent(new StorageEvent("storage", { key, storageArea: localStorage }));
  }

  function syncError(error) {
    const message = byId("settings-message");
    message.textContent = /quota|max_write|limit/i.test(String(error))
      ? "Достигнут лимит синхронизации Chrome. Данные сохранены на этом устройстве."
      : "Не удалось синхронизировать данные. Локальная копия доступна.";
    message.hidden = false;
  }

  async function reconcile(keys) {
    if (!syncEnabled()) return;
    const remote = await sync.get(keys);
    for (const key of keys) {
      if (!syncEnabled()) break;
      try {
        const section = sections.get(key);
        const token = localStorage.getItem(pendingKey(key));
        const local = section.read();
        const deleted = removed.delete(key) && !Object.hasOwn(remote, key);
        if (deleted && !token) {
          if (key === settingsKey && local.avatar) {
            writeBatch([[key, JSON.stringify({ ...section.initial, avatar: local.avatar })]]);
          } else localStorage.removeItem(key);
          refresh(key);
        } else if (token || (!Object.hasOwn(remote, key) && localStorage.getItem(key) !== null)) {
          const value = cloudValue(key, local);
          if (!section.valid(local)) throw new Error("Invalid local data");
          if (JSON.stringify(remote[key]) !== JSON.stringify(value)) await sync.set({ [key]: value });
          if (token && localStorage.getItem(pendingKey(key)) === token) localStorage.removeItem(pendingKey(key));
        } else if (Object.hasOwn(remote, key)) {
          if (key === settingsKey && (remote[key] === null || typeof remote[key] !== "object" ||
              Array.isArray(remote[key]))) throw new Error("Invalid settings");
          const value = key === settingsKey ? { ...remote[key], avatar: local.avatar } : remote[key];
          if (!section.valid(value)) throw new Error("Invalid remote data");
          if (JSON.stringify(value) !== JSON.stringify(local)) {
            writeBatch([[key, JSON.stringify(value)]]);
            refresh(key);
          }
        }
      } catch (error) { syncError(error); }
    }
  }

  async function schedule(keys) {
    if (!syncEnabled()) return;
    for (const key of keys) queued.add(key);
    if (running) return;
    running = true;
    try {
      while (queued.size && syncEnabled()) {
        const batch = [...queued];
        queued.clear();
        const run = () => reconcile(batch);
        if (navigator.locks) await navigator.locks.request("start.sync", run);
        else await run();
      }
    } catch (error) { syncError(error); }
    finally { running = false; if (!syncEnabled()) queued.clear(); }
  }

  function snapshot() {
    const data = { version: 1, exportedAt: new Date().toISOString() };
    for (const section of sections.values()) data[section.name] = section.read();
    return data;
  }

  function exportFile() {
    const data = snapshot();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = "start-backup-" + data.exportedAt.slice(0, 10) + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  async function importFile(file) {
    if (file.size > maxBytes) throw new Error("Выбери JSON-файл размером до 10 МБ.");
    let data;
    try { data = JSON.parse(await file.text()); }
    catch { throw new Error("Не удалось прочитать файл JSON."); }
    // Earlier backups predate the optional weather section.
    if (data && typeof data === "object" && !Object.hasOwn(data, "weather") && sections.has("start.weather.v1"))
      data.weather = sections.get("start.weather.v1").read();
    if (data && typeof data === "object" && !Object.hasOwn(data, "currency"))
      data.currency = sections.get("start.currency.v1").read();
    const names = [...sections.values()].map(section => section.name);
    if (!fields(data, ["version", "exportedAt", ...names]) || data.version !== 1 ||
        typeof data.exportedAt !== "string" || !Number.isFinite(Date.parse(data.exportedAt)) ||
        new Date(data.exportedAt).toISOString() !== data.exportedAt) {
      throw new Error("Неверный формат или версия резервной копии.");
    }
    const entries = [];
    const errors = { currency: "курсов валют", weather: "погоды", shortcuts: "ярлыков", settings: "настроек", googleAppFavorites: "избранных сервисов" };
    for (const [key, section] of sections) {
      const value = data[section.name];
      if (!section.valid(value)) throw new Error("Проверь данные " + errors[section.name] + " в файле.");
      entries.push([key, value]);
    }
    if (data.settings.avatar) {
      const image = new Image();
      image.src = data.settings.avatar;
      try { await image.decode(); }
      catch { throw new Error("Не удалось прочитать изображение аватара."); }
    }
    try { saveAll(entries, true); }
    catch { throw new Error("Не удалось сохранить копию. Проверь свободное место в браузере."); }
    for (const [key] of entries) refresh(key);
  }

  document.addEventListener("DOMContentLoaded", () => {
    const status = byId("backup-status");
    const picker = byId("backup-file");
    byId("backup-export").addEventListener("click", () => {
      try { exportFile(); status.textContent = "Файл резервной копии подготовлен."; }
      catch { status.textContent = "Не удалось создать резервную копию."; }
    });
    byId("backup-import").addEventListener("click", () => picker.click());
    picker.addEventListener("change", async () => {
      const file = picker.files[0];
      if (!file) return;
      picker.value = "";
      try { await importFile(file); status.textContent = "Резервная копия восстановлена."; }
      catch (error) { status.textContent = error.message; }
    });
    if (!sync) return;
    const syncToggle = byId("privacy-sync");
    syncToggle.checked = !!syncEnabled();
    syncToggle.addEventListener("change", () => {
      if (syncToggle.checked && !window.confirm("Настройки и адреса ярлыков будут передаваться облачному сервису синхронизации. Продолжить?")) {
        syncToggle.checked = false;
        return;
      }
      localStorage.setItem(syncKey, String(syncToggle.checked));
      if (syncToggle.checked) void schedule(sections.keys());
      else { queued.clear(); removed.clear(); }
    });
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "sync" || !syncEnabled()) return;
      const keys = Object.keys(changes).filter(key => sections.has(key));
      for (const key of keys) {
        if (!Object.hasOwn(changes[key], "newValue")) removed.add(key);
      }
      void schedule(keys);
    });
    void schedule(sections.keys());
  });

  return { register, fields, webUrl, uniqueList, save: (key, value) => saveAll([[key, value]]) };
})();
