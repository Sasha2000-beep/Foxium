"use strict";

{
  const key = "start.recent-searches.v1";
  const dismissedKey = "start.dismissed-searches.v1";
  const historyWindow = 90 * 86400000;
  const form = document.querySelector(".search");
  const query = form.elements.q;
  const aiMode = document.getElementById("ai-mode");
  const panel = document.getElementById("recent-searches");
  const list = document.getElementById("recent-list");
  const empty = document.getElementById("recent-empty");
  const permissions = globalThis.chrome?.permissions;
  const historyAccess = { permissions: ["history"] };
  const privateWindow = Boolean(globalThis.chrome?.extension?.inIncognitoContext);
  const searchHosts = new Set([
    "google.com", "google.ru", "google.co.uk", "google.ca", "google.de", "google.fr",
    "google.nl", "google.be", "google.com.au", "google.co.in", "google.co.jp", "google.com.br"
  ]);
  let browserEntries = [];
  let revision = 0;
  const suggestEndpoints = {
    google: "https://suggestqueries.google.com/complete/search?client=firefox&hl=ru&q=",
    yandex: "https://suggest.yandex.ru/suggest-ff.cgi?uil=ru&part=",
    duckduckgo: "https://duckduckgo.com/ac/?type=list&q=",
    bing: "https://api.bing.com/osjson.aspx?market=ru-RU&query=",
    yahoo: "https://search.yahoo.com/sugg/chrome?output=fxjson&command=",
    brave: "https://search.brave.com/api/suggest?rich=false&q=",
    ecosia: "https://ac.ecosia.org/autocomplete?type=list&q="
  };
  let pending;
  let timer;

  function readLocal() {
    if (privateWindow) return [];
    try {
      const entries = JSON.parse(localStorage.getItem(key) || "[]");
      return Array.isArray(entries) ? entries.filter((entry) => typeof entry?.text === "string" && Number.isFinite(entry.time)) : [];
    } catch {
      return [];
    }
  }

  function entryKey(entry) {
    const parts = [entry.text.toLocaleLowerCase(), Boolean(entry.ai)];
    if (entry.engine && entry.engine !== "google") parts.push(entry.engine);
    return JSON.stringify(parts);
  }

  function readDismissed() {
    try {
      return new Map(JSON.parse(localStorage.getItem(dismissedKey) || "[]"));
    } catch {
      return new Map();
    }
  }

  function remember(value, ai, engine = "google") {
    const text = value.trim();
    if (privateWindow || !text) return;
    const entry = { text, ai, engine, time: Date.now() };
    const id = entryKey(entry);
    entry.time = Math.max(entry.time, (readDismissed().get(id) ?? -1) + 1);
    const entries = readLocal().filter((other) => entryKey(other) !== id);
    try {
      localStorage.setItem(key, JSON.stringify([entry, ...entries].slice(0, 24)));
    } catch {
      // The search can continue when local storage is unavailable.
    }
  }

  function dismiss(entry) {
    const id = entryKey(entry);
    const now = Date.now();
    const dismissed = readDismissed();
    dismissed.set(id, Math.max(now, entry.time));
    const entries = readLocal().filter((entry) => entryKey(entry) !== id);
    localStorage.setItem(dismissedKey, JSON.stringify([...dismissed].filter(([, time]) => time >= now - historyWindow)));
    localStorage.setItem(key, JSON.stringify(entries));
    query.focus();
    render();
  }

  function makeLink(entry, recent, suffix) {
    const link = document.createElement("a");
    const engine = searchEngines.get(entry.ai ? "google" : entry.engine) ?? searchEngines.get("google");
    const url = new URL(engine.action);
    url.searchParams.set(engine.param, entry.text);
    if (entry.ai) url.searchParams.set("udm", "50");
    link.href = url.href;
    link.addEventListener("click", () => remember(entry.text, Boolean(entry.ai), entry.engine));
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    if (recent) icon.textContent = "↶";
    else icon.className = "suggest-icon";
    const label = document.createElement("span");
    label.textContent = entry.text;
    link.append(icon, label);
    if (suffix) {
      const mode = document.createElement("small");
      mode.textContent = suffix;
      link.append(mode);
    }
    return link;
  }

  function cancelSuggestions() {
    clearTimeout(timer);
    pending?.controller.abort();
    pending = null;
  }

  function suggestRow(text, engine, suffix) {
    const row = document.createElement("li");
    row.append(makeLink({ text, engine }, false, suffix));
    return row;
  }

  function showSuggestionStatus(message, label, action) {
    empty.textContent = message;
    empty.hidden = !message;
    if (!action) return;
    const button = document.createElement("button");
    button.id = "suggest-action";
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", action);
    empty.append(" ", button);
  }

  async function showSuggestionError(request) {
    const origin = new URL(suggestEndpoints[request.engine]).origin + "/*";
    let allowed;
    try {
      allowed = await permissions?.contains({ origins: [origin] });
    } catch {
      // The request can still be retried if the permissions API is unavailable.
    }
    if (pending !== request) return;
    if (allowed === false) {
      const loaded = chrome.runtime.getManifest().host_permissions?.includes(origin);
      const url = loaded ? "chrome://extensions/?id=" + chrome.runtime.id : "chrome://extensions/";
      const message = loaded
        ? "Разреши «Старту» доступ к сайту поисковика."
        : "Нажми ↻ на карточке «Старт», затем открой новую вкладку.";
      showSuggestionStatus(message, "Открыть расширения", () => chrome.tabs.create({ url }));
      return;
    }
    showSuggestionStatus("Не удалось загрузить подсказки.", "Повторить", () => {
      query.focus();
      cancelSuggestions();
      render();
    });
  }

  async function loadSuggestions(request) {
    const { text, engine, controller } = request;
    try {
      const url = suggestEndpoints[engine] + encodeURIComponent(text);
      const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]) });
      if (!response.ok) throw new Error("HTTP " + response.status);
      const data = await response.json();
      if (request !== pending || panel.hidden || query.value.trim() !== text) return;
      const items = Array.isArray(data[1]) ? data[1] : (data.suggestions ?? data);
      if (!Array.isArray(items)) throw new Error("Invalid suggestions");
      const seen = new Set([text.toLocaleLowerCase()]);
      for (const item of items) {
        const value = typeof item === "string" ? item : item?.phrase ?? item?.text;
        if (typeof value !== "string" || !value.trim()) continue;
        const suggestion = value.trim();
        const lower = suggestion.toLocaleLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        list.append(suggestRow(suggestion, engine));
        if (seen.size === 10) break;
      }
      showSuggestionStatus(seen.size > 1 ? "" : "У поисковика пока нет подсказок для этого запроса.");
    } catch {
      if (pending === request) await showSuggestionError(request);
    }
  }

  function render() {
    const text = query.value.trim();
    const engine = form.dataset.engine || "google";
    if (text) {
      if (localStorage.getItem("start.privacy.suggestions") !== "true" || text.length > 1024) {
        cancelSuggestions();
        panel.setAttribute("aria-label", "Поиск");
        list.replaceChildren(suggestRow(text, engine, "Поиск " + searchEngines.get(engine).name));
        showSuggestionStatus("");
        return;
      }
      if (pending?.text === text && pending.engine === engine) return;
      cancelSuggestions();
      const request = { text, engine, controller: new AbortController() };
      pending = request;
      panel.setAttribute("aria-label", "Поисковые подсказки");
      showSuggestionStatus("Загружаем подсказки…");
      list.replaceChildren(suggestRow(text, engine, "Поиск " + searchEngines.get(engine).name));
      list.parentElement.scrollTop = 0;
      timer = setTimeout(() => void loadSuggestions(request), 150);
      return;
    }
    cancelSuggestions();
    panel.setAttribute("aria-label", "Недавние запросы");
    const focused = document.activeElement.closest("#recent-list li");
    const focusedLink = focused?.querySelector("a").href;
    const focusedRemove = document.activeElement.matches(".recent-remove");
    const dismissed = readDismissed();
    const seen = new Set();
    const fragment = document.createDocumentFragment();
    let restoreFocus;
    for (const entry of [...readLocal(), ...browserEntries].sort((a, b) => b.time - a.time)) {
      const id = entryKey(entry);
      if (seen.has(id) || entry.time <= (dismissed.get(id) ?? -1)) continue;
      seen.add(id);
      const suffix = entry.ai ? "Режим ИИ" : entry.engine !== "google" && searchEngines.get(entry.engine)?.name;
      const link = makeLink(entry, true, suffix);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "recent-remove";
      remove.setAttribute("aria-label", "Убрать подсказку «" + entry.text + "»");
      remove.addEventListener("click", () => dismiss(entry));
      if (link.href === focusedLink) restoreFocus = focusedRemove ? remove : link;
      const row = document.createElement("li");
      row.append(link, remove);
      fragment.append(row);
      if (seen.size === 8) break;
    }
    list.replaceChildren(fragment);
    if (focusedLink) (restoreFocus || query).focus();
    empty.hidden = seen.size > 0;
    empty.textContent = "Здесь появятся твои запросы.";
  }

  function fromVisit(visit) {
    if (!visit.url) return null;
    const url = new URL(visit.url);
    const host = url.hostname.replace(/^www\./, "");
    if (!searchHosts.has(host) || url.protocol !== "https:" || url.pathname !== "/search") return null;
    const text = url.searchParams.get("q")?.trim();
    return text ? { text, ai: url.searchParams.get("udm") === "50", time: visit.lastVisitTime || 0 } : null;
  }

  async function refreshBrowserHistory() {
    if (!permissions || privateWindow) return;
    const request = ++revision;
    try {
      const allowed = await permissions.contains(historyAccess);
      const visits = allowed && chrome.history ? await chrome.history.search({
        text: "google", maxResults: 250, startTime: Date.now() - historyWindow
      }) : [];
      if (request !== revision) return;
      browserEntries = visits.map(fromVisit).filter(Boolean);
      if (!panel.hidden) render();
    } catch {
      if (request !== revision) return;
      browserEntries = [];
      if (!panel.hidden) render();
    }
  }

  function show() {
    if (privateWindow) return;
    if (panel.hidden) void refreshBrowserHistory();
    panel.hidden = false;
    render();
  }

  function hide() {
    panel.hidden = true;
    cancelSuggestions();
  }

  function inPanel(element) {
    return element === query || panel.contains(element);
  }

  form.addEventListener("submit", (event) => {
    if (!event.defaultPrevented) remember(query.value, false, form.dataset.engine);
  });
  aiMode.addEventListener("click", () => {
    if (!aiMode.dataset.customUrl) remember(query.value, true);
  });
  query.addEventListener("focus", show);
  query.addEventListener("click", show);
  query.addEventListener("input", show);
  form.addEventListener("search-engine-change", () => { if (!panel.hidden) render(); });
  form.addEventListener("focusout", (event) => {
    if (!inPanel(event.relatedTarget)) hide();
  });
  document.addEventListener("pointerdown", (event) => {
    if (!inPanel(event.target)) hide();
  });
  form.addEventListener("keydown", (event) => {
    if (!inPanel(event.target)) return;
    if (event.key === "Escape" && !panel.hidden) {
      event.preventDefault();
      query.focus();
      hide();
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (panel.hidden) show();
    const links = Array.from(list.querySelectorAll("a"));
    const index = links.indexOf(document.activeElement.closest("#recent-list li")?.querySelector("a"));
    const next = event.key === "ArrowDown" ? links[index + 1] : links[index - 1];
    if (next || index >= 0) {
      event.preventDefault();
      (next || query).focus();
    }
  });
  permissions?.onRemoved.addListener((removed) => {
    if (removed.permissions?.includes("history")) {
      browserEntries = [];
      void refreshBrowserHistory();
    }
  });
  const privacySuggestions = document.getElementById("privacy-suggestions");
  privacySuggestions.checked = localStorage.getItem("start.privacy.suggestions") === "true";
  privacySuggestions.addEventListener("change", () => {
    localStorage.setItem("start.privacy.suggestions", String(privacySuggestions.checked));
    if (!panel.hidden) render();
  });
  window.addEventListener("storage", (event) => {
    if ((event.key === key || event.key === dismissedKey) && !panel.hidden) render();
    if (event.key === "start.privacy.suggestions") {
      privacySuggestions.checked = event.newValue === "true";
      if (!panel.hidden) render();
    }
  });
}
