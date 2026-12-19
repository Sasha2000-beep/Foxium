"use strict";

{
  const key = "start.weather.v1";
  const cacheKey = "start.weather.cache";
  const legacyFields = ["visible", "city", "lat", "lon"];
  const initial = { visible: true, city: "Таллин", lat: 59.437, lon: 24.754, countryCode: "EE", placeId: 588409 };
  const yandexCountries = new Set("AM AZ BY KZ KG MD RU TJ TM UZ".split(" "));
  const accuWeatherCountries = new Set(
    "AF AE BD BH BN BT CN GE HK ID IL IN IO IQ IR JO JP KH KP KR KW LA LB LK MM MN MO MV MY NP OM PH PK PS QA SA SG SY TH TL TR TW VN YE".split(" ")
  );
  const valid = value => (backup.fields(value, legacyFields) || (
    backup.fields(value, Object.keys(initial)) && typeof value.countryCode === "string" &&
    /^[A-Z]{2}$/.test(value.countryCode) && Number.isSafeInteger(value.placeId) && value.placeId > 0)) &&
    typeof value.visible === "boolean" && typeof value.city === "string" && value.city.trim().length > 0 &&
    Number.isFinite(value.lat) && Math.abs(value.lat) <= 90 && Number.isFinite(value.lon) && Math.abs(value.lon) <= 180;
  function read() {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return valid(value) ? value : initial;
    } catch { return initial; }
  }
  backup.register(key, "weather", read, valid, initial);
  const el = id => document.getElementById("weather-" + id);
  const widget = el("widget"), input = el("city"), results = el("results"), status = el("status");
  let generation = 0, searchId = 0;
  let lookup;

  function forecastLink(state) {
    if (yandexCountries.has(state.countryCode)) {
      return ["Яндекс Погода", "https://yandex.ru/pogoda/?" + new URLSearchParams({ lat: state.lat, lon: state.lon })];
    }
    if (accuWeatherCountries.has(state.countryCode)) {
      const query = state.city + ", " + state.countryCode;
      return ["AccuWeather", "https://www.accuweather.com/ru/search-locations?" + new URLSearchParams({ query })];
    }
    return ["Yr.no", "https://www.yr.no/en/forecast/daily-table/" +
      (state.placeId ? "2-" + state.placeId : state.lat + "," + state.lon)];
  }

  function setLink(state) {
    const [service, href] = forecastLink(state);
    widget.href = href;
    widget.title = state.city + " · Прогноз на " + service;
  }

  function sameCity(a, b) {
    return a.city === b.city && a.lat === b.lat && a.lon === b.lon;
  }

  // Old backups contain only the name and coordinates. Match both before assigning a country.
  function resolveLegacy(state) {
    if (lookup && sameCity(lookup.state, state)) return lookup.promise;
    const promise = (async () => {
      const places = await findCities(state.city, 100);
      const place = places.find(p => Math.abs(p.latitude - state.lat) < 0.001 && Math.abs(p.longitude - state.lon) < 0.001);
      const current = read();
      if (!place || !sameCity(current, state)) return;
      const updated = { ...current, countryCode: place.country_code, placeId: place.id };
      if (!valid(updated)) return;
      setLink(updated);
      backup.save(key, updated);
    })().catch(() => {}).finally(() => { if (lookup?.promise === promise) lookup = null; });
    lookup = { state, promise };
    return promise;
  }

  widget.addEventListener("click", async event => {
    const state = read();
    if (state.countryCode || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    await resolveLegacy(state);
    if (sameCity(read(), state) && read().visible) window.location.assign(widget.href);
  });

  function symbol(code, day) {
    if (code === 0) return day ? "☀️" : "🌙";
    if (code <= 2) return day ? "🌤️" : "☁️";
    if (code === 3) return "☁️";
    if (code < 50) return "🌫️";
    if (code >= 95) return "⛈️";
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "🌨️";
    return "🌧️";
  }

  async function json(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(10000), credentials: "omit" });
    if (!response.ok) throw new Error("Weather request failed");
    return response.json();
  }

  async function findCities(name, count) {
    const params = new URLSearchParams({ name, language: "ru", count });
    const data = await json("https://geocoding-api.open-meteo.com/v1/search?" + params);
    return data.results || [];
  }

  async function refresh() {
    const state = read(), id = ++generation;
    widget.hidden = !state.visible;
    if (!state.visible) return;
    setLink(state);
    if (!state.countryCode) void resolveLegacy(state);
    const location = state.lat + "," + state.lon;
    widget.textContent = state.city + " · …";
    try {
      let cache;
      try { cache = JSON.parse(localStorage.getItem(cacheKey)); } catch {}
      if (cache?.location === location && Date.now() - cache.time < 900000 && typeof cache.report === "string") {
        widget.textContent = state.city + "  " + cache.report;
        return;
      }
      const params = new URLSearchParams({ latitude: state.lat, longitude: state.lon, current: "temperature_2m,weather_code,is_day" });
      const { current } = await json("https://api.open-meteo.com/v1/forecast?" + params);
      if (id !== generation) return;
      if (!Number.isFinite(current?.temperature_2m) || !Number.isInteger(current.weather_code)) throw new Error();
      const report = symbol(current.weather_code, current.is_day) + "  " + Math.round(current.temperature_2m) + " °C";
      widget.textContent = state.city + "  " + report;
      try { localStorage.setItem(cacheKey, JSON.stringify({ location, time: Date.now(), report })); } catch {}
    } catch {
      if (id === generation) widget.textContent = state.city + " · Погода недоступна";
    }
  }

  function apply() {
    const state = read();
    el("visible").checked = state.visible;
    input.value = state.city;
    status.textContent = "Выбранный город: " + state.city;
    results.replaceChildren();
    ++searchId;
    refresh();
  }

  function save(changes) {
    try { backup.save(key, { ...read(), ...changes }); apply(); }
    catch { apply(); status.textContent = "Не удалось сохранить настройки погоды."; }
  }
  el("visible").addEventListener("change", event => save({ visible: event.target.checked }));
  input.addEventListener("input", () => { ++searchId; results.replaceChildren(); status.textContent = ""; });
  el("search").addEventListener("submit", async event => {
    event.preventDefault();
    const id = ++searchId;
    results.replaceChildren();
    status.textContent = "Ищем город…";
    try {
      const places = await findCities(input.value.trim(), 10);
      if (id !== searchId) return;
      for (const place of places) {
        const changes = { city: place.name, lat: place.latitude, lon: place.longitude,
          countryCode: place.country_code, placeId: place.id };
        if (!valid({ ...changes, visible: true })) continue;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "secondary";
        button.textContent = [...new Set([place.name, place.admin1, place.country].filter(Boolean))].join(", ");
        button.addEventListener("click", () => save(changes));
        results.append(button);
      }
      status.textContent = results.childElementCount ? "Выберите город" : "Город не найден. Попробуйте другое написание.";
    } catch { if (id === searchId) status.textContent = "Поиск недоступен. Проверьте подключение и повторите."; }
  });
  window.addEventListener("storage", event => { if (!event.key || event.key === key) apply(); });
  setInterval(() => { if (!document.hidden && read().visible) refresh(); }, 900000);
  apply();
}
