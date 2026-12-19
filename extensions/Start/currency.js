"use strict";

{
  const key = "start.currency.v1";
  const cacheKey = "start.currency.cache";
  const symbols = {
    RUB: "₽", USD: "$", EUR: "€", BYN: "Br", CNY: "CN¥",
    GBP: "£", CHF: "Fr", JPY: "¥", KZT: "₸", AMD: "֏",
    AZN: "₼", KGS: "сом", UZS: "сум", TRY: "₺", INR: "₹",
    AED: "د.إ", CAD: "CA$", AUD: "A$", SEK: "SEK kr", NOK: "NOK kr"
  };
  const codes = Object.keys(symbols);
  const names = new Intl.DisplayNames("ru", { type: "currency" });
  const number = new Intl.NumberFormat("ru", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const initial = { visible: true, pairs: [["USD", "RUB"], ["EUR", "RUB"]] };
  const widget = byId("currency-widget");
  const toggle = byId("currency-visible");
  const controls = [];
  let loading = false;
  let cache;
  try { cache = JSON.parse(localStorage.getItem(cacheKey)); } catch {}

  function valid(value) {
    return backup.fields(value, ["visible", "pairs"]) && typeof value.visible === "boolean" &&
      Array.isArray(value.pairs) && value.pairs.length === 2 && value.pairs.every(pair =>
        Array.isArray(pair) && pair.length === 2 && pair.every(code => codes.includes(code)));
  }
  function read() {
    try {
      const state = JSON.parse(localStorage.getItem(key));
      if (valid(state)) return state;
    } catch {}
    return initial;
  }
  backup.register(key, "currency", read, valid, initial);

  function render() {
    const state = read();
    toggle.checked = state.visible;
    widget.hidden = !state.visible;
    controls.forEach(([from, to], i) => { [from.value, to.value] = state.pairs[i]; });
    const lines = state.pairs.map(([from, to]) => {
      const rate = cache?.rates?.[from] / cache?.rates?.[to];
      return "1 " + symbols[from] + " = " + (Number.isFinite(rate) && rate > 0 ? number.format(rate) : "—") + " " + symbols[to];
    });
    widget.textContent = lines.join("\n");
    const date = cache?.date ? "Курс ЦБ РФ на " + cache.date : loading ? "Загрузка курсов" : "Курсы пока недоступны";
    widget.title = date;
  }

  async function refresh() {
    render();
    if (!read().visible || loading || Date.now() - cache?.updated < 3600000) return;
    loading = true;
    try {
      const response = await fetch("https://www.cbr-xml-daily.ru/daily_json.js", {
        signal: AbortSignal.timeout(10000), credentials: "omit"
      });
      if (!response.ok) return;
      const data = await response.json();
      const rates = { RUB: 1 };
      for (const code of codes) {
        const quote = data.Valute?.[code];
        const rate = quote?.Value / quote?.Nominal;
        if (Number.isFinite(rate) && rate > 0) rates[code] = rate;
      }
      if (!rates.USD || !rates.EUR) return;
      const date = new Intl.DateTimeFormat("ru", {timeZone:"Europe/Moscow"}).format(new Date(data.Date));
      cache = { rates, date, updated: Date.now() };
      try { localStorage.setItem(cacheKey, JSON.stringify(cache)); } catch {}
    } catch {
      // Keep the last published rates when offline.
    } finally { loading = false; render(); }
  }

  function save() {
    try { backup.save(key, { visible: toggle.checked, pairs: controls.map(row => row.map(select => select.value)) }); }
    catch {
      byId("settings-message").hidden = false;
      byId("settings-message").textContent = "Не удалось сохранить настройки валют.";
    }
    void refresh();
  }
  initial.pairs.forEach((_, i) => {
    const row = document.createElement("div");
    const selects = ["Исходная валюта", "Валюта курса"].map(label => {
      const select = document.createElement("select");
      select.setAttribute("aria-label", label + ", строка " + (i + 1));
      for (const code of codes) select.add(new Option(symbols[code] + " · " + names.of(code) + " (" + code + ")", code));
      select.addEventListener("change", save);
      return select;
    });
    row.append(selects[0], " → ", selects[1]);
    controls.push(selects);
    byId("currency-pairs").append(row);
  });
  toggle.addEventListener("change", save);
  window.addEventListener("storage", event => { if (!event.key || event.key === key) void refresh(); });
  setInterval(() => { if (!document.hidden) void refresh(); }, 3600000);
  void refresh();
}
