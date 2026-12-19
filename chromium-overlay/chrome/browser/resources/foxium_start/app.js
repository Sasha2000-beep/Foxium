"use strict";

const storageKey = "start.shortcuts.v1";
const defaults = [
  ["YouTube", "https://www.youtube.com/"],
  ["Gemini", "https://gemini.google.com/"],
  ["ChatGPT", "https://chatgpt.com/"],
  ["WhatsApp", "https://web.whatsapp.com/"],
  ["VirusTotal", "https://www.virustotal.com/"],
  ["Мой IP", "https://2ip.ru/"],
  ["Twitch", "https://www.twitch.tv/"],
  ["Gmail", "https://mail.google.com/"],
  ["Steam", "https://store.steampowered.com/"],
  ["Spotify", "https://open.spotify.com/"]
].map(([name, url], index) => ({ id: "default-" + index, name, url }));

const bundledIcons = new Map([
  ["youtube.com", "youtube.png"],
  ["gemini.google.com", "gemini.png"],
  ["chatgpt.com", "chatgpt.png"],
  ["web.whatsapp.com", "whatsapp.png"],
  ["whatsapp.com", "whatsapp.png"],
  ["virustotal.com", "virustotal.png"],
  ["2ip.ru", "2ip.png"],
  ["twitch.tv", "twitch.png"],
  ["mail.google.com", "gmail.ico"],
  ["gmail.com", "gmail.ico"],
  ["store.steampowered.com", "steam.png"],
  ["open.spotify.com", "spotify.png"],
  ["spotify.com", "spotify.png"]
]);

const byId = (id) => document.getElementById(id);
const grid = byId("grid");
const add = byId("add");
const editor = byId("editor");
const form = byId("site-form");
const address = byId("address");
const nameField = byId("name");
const error = byId("editor-error");
const deleteButton = byId("delete");
const save = form.querySelector('button[type="submit"]');
const status = byId("status");
let editingId = null;
let shortcuts = defaults;
let frequentSites = null;
let drag = null;
let settling = false;
let suppressLinkClick = false;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const slide = { duration: 165, easing: "cubic-bezier(.2,.75,.3,1)" };

function parseAddress(value) {
  const input = value.trim();
  if (!input || /\s/.test(input)) throw new Error("Проверь адрес сайта, например example.com.");
  const hasScheme = /^[a-z][a-z\d+.-]*:/i.test(input);
  const hasPort = /^(?:localhost|[\w.-]+):\d+(?:[/?#]|$)/i.test(input);
  let url;
  try {
    url = new URL(!hasScheme || hasPort ? "https://" + input : input);
  } catch {
    throw new Error("Проверь адрес сайта, например example.com.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Введи адрес сайта с http:// или https://.");
  }
  return url;
}

function readShortcuts() {
  const saved = localStorage.getItem(storageKey);
  return saved === null ? defaults : JSON.parse(saved);
}

backup.register(storageKey, "shortcuts", readShortcuts, (sites) => {
  const ids = new Set();
  return Array.isArray(sites) && sites.length <= 500 && sites.every(site => {
    if (!backup.fields(site, ["id", "name", "url"]) || typeof site.id !== "string" ||
        !site.id.trim() || site.id.length > 128 || ids.has(site.id) || typeof site.name !== "string" ||
        !site.name.trim() || site.name.length > 256 || !backup.webUrl(site.url)) return false;
    ids.add(site.id);
    return true;
  });
});

function render() {
  discardDrag();
  const sites = frequentSites ?? shortcuts;
  const fragment = document.createDocumentFragment();
  for (const site of sites) {
    const tile = byId("tile").content.cloneNode(true);
    tile.firstElementChild.dataset.id = site.id;
    const link = tile.querySelector(".site");
    const icon = tile.querySelector(".site-icon");
    const edit = tile.querySelector(".edit");
    const remove = tile.querySelector(".shortcut-remove");
    const url = new URL(site.url);
    const domain = url.hostname.replace(/^www\./, "");
    link.href = site.url;
    link.draggable = false;
    link.title = site.name + " · " + domain;
    tile.querySelector(".site-name").textContent = site.name;
    icon.textContent = Array.from(site.name)[0].toLocaleUpperCase();
    const bundledIcon = bundledIcons.get(domain);
    const image = new Image();
    image.alt = "";
    image.draggable = false;
    image.loading = bundledIcon ? "eager" : "lazy";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => {
      icon.replaceChildren(image);
      image.classList.add("ready");
    }, { once: true });
    if (bundledIcon || (localStorage.getItem("start.privacy.icons") === "true" && url.protocol === "https:" && !url.port && url.hostname.includes(".") && !/^[\d.]+$/.test(url.hostname))) {
      if (!bundledIcon) image.crossOrigin = "anonymous";
      image.src = bundledIcon ? `icons/${bundledIcon}` : new URL("/favicon.ico", url.origin).href;
      icon.append(image);
    }
    if (frequentSites) {
      edit.remove();
      remove.remove();
    } else {
      edit.setAttribute("aria-label", "Редактировать " + site.name);
      edit.dataset.id = site.id;
      edit.addEventListener("click", () => openEditor(site));
      remove.setAttribute("aria-label", "Убрать " + site.name);
      remove.addEventListener("click", () => removeShortcut(site.id));
    }
    fragment.append(tile);
  }
  grid.replaceChildren(fragment);
  const empty = byId("empty");
  empty.hidden = sites.length > 0;
  empty.textContent = frequentSites ? "Здесь появятся часто посещаемые сайты." : "Здесь появятся твои ярлыки.";
}

function discardDrag() {
  drag?.ghost?.remove();
  drag?.tile.classList.remove("is-placeholder");
  drag = null;
}

function slotAt(x, y) {
  const bounds = grid.getBoundingClientRect();
  if (x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom) return -1;
  let closest = -1;
  let nearest = Infinity;
  Array.from(grid.children).forEach((tile, index) => {
    const dx = x - bounds.left - tile.offsetLeft - tile.offsetWidth / 2;
    const dy = y - bounds.top - tile.offsetTop - tile.offsetHeight / 2;
    const distance = dx * dx + dy * dy;
    if (distance < nearest) {
      nearest = distance;
      closest = index;
    }
  });
  return closest;
}

function placeTile(state, slot) {
  if (slot === state.slot) return;
  const neighbors = Array.from(grid.children).filter((tile) => tile !== state.tile);
  const before = reducedMotion.matches ? [] : neighbors.map((tile) => tile.getBoundingClientRect());
  grid.insertBefore(state.tile, neighbors[slot] ?? null);
  state.slot = slot;
  if (!before.length) return;

  neighbors.forEach((tile) => tile.getAnimations().forEach((animation) => animation.cancel()));
  const after = neighbors.map((tile) => tile.getBoundingClientRect());
  for (const [index, tile] of neighbors.entries()) {
    const x = before[index].left - after[index].left;
    const y = before[index].top - after[index].top;
    if (x || y) tile.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], slide);
  }
}

function liftTile(state) {
  const rect = state.tile.getBoundingClientRect();
  const ghost = state.tile.cloneNode(true);
  ghost.className = "tile drag-preview";
  ghost.inert = true;
  ghost.removeAttribute("data-id");
  ghost.querySelectorAll("button").forEach((button) => button.remove());
  ghost.style.width = `${rect.width}px`;
  state.ghost = ghost;
  state.offsetX = state.x - rect.left;
  state.offsetY = state.y - rect.top;
  state.tile.classList.add("is-placeholder");
  document.body.append(ghost);
  grid.setPointerCapture(state.pointerId);
  suppressLinkClick = true;
}

async function finishDrag(commitMove) {
  const state = drag;
  drag = null;
  if (!state?.ghost) return;
  settling = true;
  const targetId = commitMove && state.slot !== state.origin ? shortcuts[state.slot]?.id : null;
  if (!targetId) placeTile(state, state.origin);
  const landing = state.tile.getBoundingClientRect();
  const animation = reducedMotion.matches || document.hidden ? null : state.ghost.animate([
    { transform: state.ghost.style.transform },
    { transform: `translate(${landing.left}px, ${landing.top}px)` }
  ], { ...slide, fill: "forwards" });
  const finishWhenHidden = () => { if (document.hidden) animation?.finish(); };
  if (animation) document.addEventListener("visibilitychange", finishWhenHidden);
  const landed = animation?.finished.catch(() => {}) ?? Promise.resolve();
  const saveOrder = targetId ? moveShortcut(state.tile.dataset.id, targetId, landed) : landed;
  await landed;
  document.removeEventListener("visibilitychange", finishWhenHidden);
  state.ghost.remove();
  state.tile.classList.remove("is-placeholder");
  await saveOrder;
  settling = false;
}

async function moveShortcut(sourceId, targetId, landed) {
  try {
    await update((items) => {
      const source = items.findIndex((item) => item.id === sourceId);
      const target = items.findIndex((item) => item.id === targetId);
      if (source < 0 || target < 0 || source === target) return items;
      const ordered = items.slice();
      const [moved] = ordered.splice(source, 1);
      ordered.splice(target, 0, moved);
      return ordered;
    });
    await landed;
    render();
    status.textContent = "";
  } catch {
    await landed;
    render();
    status.textContent = "Не удалось сохранить порядок ярлыков.";
  }
}

function openEditor(site) {
  editingId = site?.id ?? null;
  form.reset();
  error.hidden = true;
  deleteButton.hidden = !site;
  byId("editor-title").textContent = site ? "Редактировать ярлык" : "Добавить сайт";
  address.value = site?.url ?? "";
  nameField.value = site?.name ?? "";
  editor.showModal();
}

function showError(message) {
  error.textContent = message;
  error.hidden = false;
}

async function update(transform) {
  const write = () => {
    const updated = transform(readShortcuts());
    backup.save(storageKey, updated);
    shortcuts = updated;
  };
  if (navigator.locks) await navigator.locks.request(storageKey, write);
  else write();
}

async function commit(transform, focusId) {
  save.disabled = true;
  deleteButton.disabled = true;
  try {
    await update(transform);
    if (editor.open) editor.close();
    render();
    const focusTarget = [...grid.querySelectorAll(".edit")].find((button) => button.dataset.id === focusId);
    (focusTarget ?? (add.hidden ? document.querySelector(".search input") : add)).focus();
    status.textContent = "";
  } catch (problem) {
    const text = problem instanceof DOMException ? "Сохранить изменения не удалось. Попробуй ещё раз." : problem.message;
    if (editor.open) showError(text);
    else status.textContent = text;
  } finally {
    save.disabled = false;
    deleteButton.disabled = false;
  }
}

function removeShortcut(id) {
  if (!id || save.disabled) return;
  void commit((items) => items.filter((site) => site.id !== id));
}

grid.addEventListener("pointerdown", (event) => {
  suppressLinkClick = false;
  const link = event.target.closest(".site");
  if (frequentSites || !link || !event.isPrimary || event.button !== 0 || event.pointerType === "touch" ||
      event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || settling) return;
  const tile = link.closest(".tile");
  const origin = Array.from(grid.children).indexOf(tile);
  drag = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, tile, origin, slot: origin };
});
window.addEventListener("pointermove", (event) => {
  if (drag?.pointerId !== event.pointerId) return;
  if (!drag.ghost) {
    if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6) return;
    liftTile(drag);
  }
  drag.ghost.style.transform = `translate(${event.clientX - drag.offsetX}px, ${event.clientY - drag.offsetY}px) scale(1.08)`;
  const slot = slotAt(event.clientX, event.clientY);
  if (slot !== -1) placeTile(drag, slot);
});
window.addEventListener("pointerup", (event) => {
  if (drag?.pointerId !== event.pointerId) return;
  const slot = slotAt(event.clientX, event.clientY);
  if (drag.ghost && slot !== -1) placeTile(drag, slot);
  void finishDrag(slot !== -1);
});
window.addEventListener("pointercancel", (event) => {
  if (drag?.pointerId === event.pointerId) void finishDrag(false);
});
window.addEventListener("blur", () => void finishDrag(false));
window.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && drag?.ghost) {
    event.preventDefault();
    void finishDrag(false);
  }
});
grid.addEventListener("click", (event) => {
  if (suppressLinkClick && event.detail && event.target.closest(".site")) event.preventDefault();
});

add.addEventListener("click", () => openEditor());
byId("close").addEventListener("click", () => editor.close());
deleteButton.addEventListener("click", () => removeShortcut(editingId));
form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (save.disabled) return;
  error.hidden = true;
  let url;
  try {
    url = parseAddress(address.value);
  } catch (problem) {
    address.focus();
    showError(problem.message);
    return;
  }
  const previousId = editingId;
  const id = previousId ?? crypto.randomUUID();
  const site = { id, url: url.href, name: nameField.value.trim() || url.hostname.replace(/^www\./, "") };
  void commit((items) => {
    if (!previousId) return [...items, site];
    if (!items.some((item) => item.id === previousId)) {
      throw new Error("Этот ярлык уже удалён в другой вкладке.");
    }
    return items.map((item) => item.id === previousId ? site : item);
  }, previousId);
});

window.addEventListener("storage", (event) => {
  if (event.key === storageKey || event.key === null) {
    shortcuts = readShortcuts();
    render();
  }
  if (event.key === "start.privacy.icons") {
    byId("privacy-icons").checked = event.newValue === "true";
    render();
  }
});

const privacyIcons = byId("privacy-icons");
privacyIcons.checked = localStorage.getItem("start.privacy.icons") === "true";
privacyIcons.addEventListener("change", () => {
  localStorage.setItem("start.privacy.icons", String(privacyIcons.checked));
  render();
});

shortcuts = readShortcuts();
render();
