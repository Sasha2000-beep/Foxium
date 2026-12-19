"use strict";

{
  const panel = document.getElementById("google-apps");
  const favoritesList = document.getElementById("favorite-google-apps");
  const catalog = document.getElementById("other-google-apps");
  const edit = document.getElementById("edit-google-favorites");
  const hint = document.getElementById("google-apps-hint");
  const avatar = document.getElementById("account-avatar");
  const key = "start.google-app-favorites.v1";
  const products = [
    ["account", "Аккаунт", "https://myaccount.google.com/", 4],
    ["gemini", "Gemini", "https://gemini.google.com/", 40],
    ["drive", "Диск", "https://drive.google.com/", 6],
    ["mail", "Почта", "https://mail.google.com/", 28],
    ["youtube", "YouTube", "https://www.youtube.com/", 41],
    ["maps", "Карты", "https://www.google.com/maps/", 31],
    ["search", "Поиск", "https://www.google.com/", 23],
    ["calendar", "Календарь", "https://calendar.google.com/", 27],
    ["news", "Новости", "https://news.google.com/", 11],
    ["photos", "Фото", "https://photos.google.com/", 10],
    ["meet", "Meet", "https://meet.google.com/", 44],
    ["translate", "Переводчик", "https://translate.google.com/", 9],
    ["vids", "Vids", "https://docs.google.com/videos/", 2],
    ["sheets", "Таблицы", "https://docs.google.com/spreadsheets/", 13],
    ["docs", "Документы", "https://docs.google.com/document/", 15],
    ["slides", "Презентации", "https://docs.google.com/presentation/", 14],
    ["one", "Google One", "https://one.google.com/", 34],
    ["shopping", "Покупки", "https://shopping.google.com/", 18],
    ["store", "Google Store", "https://store.google.com/", 5],
    ["play", "Play", "https://play.google.com/store", 43],
    ["finance", "Финансы", "https://www.google.com/finance/", 19],
    ["keep", "Keep", "https://keep.google.com/", 46],
    ["ad-center", "Центр управления рекламой", "https://myadcenter.google.com/", 45],
    ["classroom", "Класс", "https://classroom.google.com/", 48],
    ["chat", "Chat", "https://chat.google.com/", 49],
    ["earth", "Планета Земля", "https://earth.google.com/web/", 32],
    ["saved", "Сохранённое", "https://www.google.com/interests/saved", 35],
    ["arts", "Google Искусство и культура", "https://artsandculture.google.com/", 26],
    ["ads", "Google Реклама", "https://ads.google.com/", 36],
    ["merchant", "Merchant Center", "https://merchants.google.com/", 21],
    ["contacts", "Контакты", "https://contacts.google.com/", 1],
    ["travel", "Путешествия", "https://www.google.com/travel/", 20],
    ["forms", "Формы", "https://docs.google.com/forms/", 38],
    ["books", "Книги", "https://books.google.com/", 3],
    ["voice", "Voice", "https://voice.google.com/", 7],
    ["webstore", "Интернет-магазин Chrome", "https://chromewebstore.google.com/", 0],
    ["fi", "Fi Wireless", "https://fi.google.com/", 8],
    ["passwords", "Менеджер паролей", "https://passwords.google.com/", 51],
    ["analytics", "Google Аналитика", "https://analytics.google.com/", 16],
    ["blogger", "Blogger", "https://www.blogger.com/", 12],
    ["music", "YouTube Music", "https://music.youtube.com/", 52],
    ["wallet", "Wallet", "https://wallet.google.com/", 33],
    ["notebook", "NotebookLM", "https://notebooklm.google.com/", 37],
    ["tasks", "Задачи", "https://tasks.google.com/", 17]
  ];
  const byId = new Map(products.map((product) => [product[0], product]));
  const initial = products.slice(0, 9).map(([id]) => id);
  let favorites = read();
  let editing = false;
  backup.register(key, "googleAppFavorites", read, value => backup.uniqueList(value, id => byId.has(id)));

  function read() {
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "null");
      if (Array.isArray(saved)) return [...new Set(saved.filter((id) => byId.has(id)))];
    } catch {
      // Use the initial favorites if local storage is unavailable.
    }
    return initial;
  }

  function makeTile([id, name, url, iconIndex], action = false) {
    const tile = document.createElement("li");
    const control = document.createElement(action ? "button" : "a");
    control.dataset.app = id;
    if (action) {
      control.type = "button";
      control.setAttribute("aria-pressed", String(favorites.includes(id)));
      control.addEventListener("click", () => toggleFavorite(id));
    } else {
      control.href = url;
    }
    const icon = document.createElement("span");
    icon.className = "app-brand-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.style.setProperty("--app-icon-index", iconIndex);
    if (id === "account" && !avatar.hidden) {
      const image = new Image();
      image.alt = "";
      image.className = "app-avatar";
      image.addEventListener("error", () => image.replaceWith(icon), { once: true });
      image.src = avatar.src;
      control.append(image);
    } else {
      control.append(icon);
    }
    const label = document.createElement("span");
    label.className = "app-name";
    label.textContent = name;
    control.append(label);
    tile.append(control);
    return tile;
  }

  function render() {
    favoritesList.replaceChildren(...favorites.map((id) => makeTile(byId.get(id))));
    favoritesList.hidden = editing || !favorites.length;
    hint.hidden = !editing && favorites.length > 0;
    hint.textContent = editing ? "Выбери сервисы для избранного." : "Избранное пусто.";
    catalog.replaceChildren(...products.filter(([id]) => editing || !favorites.includes(id))
      .map((product) => makeTile(product, editing)));
    edit.querySelector("svg").toggleAttribute("hidden", editing);
    edit.querySelector("span").hidden = !editing;
    edit.setAttribute("aria-label", editing ? "Готово" : "Изменить избранное");
  }

  function toggleFavorite(id) {
    const saved = read();
    const next = saved.includes(id) ? saved.filter((favorite) => favorite !== id) : [...saved, id];
    try {
      backup.save(key, next);
      favorites = next;
      render();
      catalog.querySelector(`[data-app="${id}"]`)?.focus({ preventScroll: true });
    } catch {
      hint.textContent = "Не удалось сохранить избранное.";
    }
  }

  edit.addEventListener("click", () => {
    editing = !editing;
    panel.scrollTop = 0;
    render();
  });
  panel.addEventListener("toggle", ({ newState }) => {
    if (newState === "open") {
      favorites = read();
      render();
    } else {
      editing = false;
    }
  });
  window.addEventListener("storage", (event) => {
    if ((event.key === key || event.key === "start.settings.v1") && panel.matches(":popover-open")) {
      favorites = read();
      render();
    }
  });
}
