"use strict";

{
  const indicator = document.getElementById("connection-indicator");
  const label = indicator.querySelector(".connection-label");
  const summary = document.getElementById("connection-summary");
  const metrics = indicator.querySelector(".connection-metrics");
  const speed = document.getElementById("connection-speed");
  const ping = document.getElementById("connection-ping");
  const network = navigator.connection;
  const numberFormat = new Intl.NumberFormat("ru", { maximumFractionDigits: 2 });
  const labels = {
    checking: "Проверяем доступ в интернет…",
    offline: "Нет доступа в интернет"
  };
  const levels = { "slow-2g": 1, "2g": 2, "3g": 3, "4g": 4 };
  const qualityLabels = [
    "", "Очень слабое соединение", "Слабое соединение", "Среднее соединение", "Хорошее соединение"
  ];
  const primary = "https://suggestqueries.google.com/generate_204";
  const backup = "https://suggest.yandex.ru/robots.txt";
  const checkInterval = 900;
  const probeTimeout = 1400;
  const slowProbeTimeouts = { "slow-2g": 4500, "2g": 2400 };
  let activeCheck;
  let timer;

  function updateMetrics(online) {
    metrics.hidden = !online;
    if (!online) return;
    const downlink = network?.downlink;
    const rtt = network?.rtt;
    let download = "Нет оценки";
    if (Number.isFinite(downlink)) {
      if (downlink === 0) download = "< 0,05 Мбит/с";
      else if (downlink === 10) download = "10 Мбит/с (лимит оценки)";
      else download = "≈ " + numberFormat.format(downlink) + " Мбит/с";
    }
    const latency = rtt > 0 ? "≈ " + numberFormat.format(rtt) + " мс" : "Нет оценки";
    if (speed.textContent !== download) speed.textContent = download;
    if (ping.textContent !== latency) ping.textContent = latency;
  }

  function showState(state) {
    const level = state === "online" ? (levels[network?.effectiveType] ?? 4) : 0;
    updateMetrics(state === "online");
    if (indicator.dataset.state === state && Number(indicator.dataset.level) === level) return;
    indicator.dataset.state = state;
    indicator.dataset.level = level;
    const message = level ? qualityLabels[level] + " (" + level + " из 4)" : labels[state];
    summary.textContent = message;
    label.textContent = message;
  }

  async function probe(url, method, signal) {
    const response = await fetch(url, {
      method,
      mode: "no-cors",
      credentials: "omit",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      redirect: "error",
      signal
    });
    // A CORS-opaque HTTPS response also confirms that the server was reached.
    const reached = response.type === "opaque" || (url === primary ? response.status === 204 : response.status > 0);
    if (!reached) throw new Error("Connectivity check failed");
  }

  async function checkConnection() {
    if (document.hidden || indicator.hidden || activeCheck) return;
    clearTimeout(timer);
    if (!navigator.onLine) {
      showState("offline");
      timer = setTimeout(checkConnection, checkInterval);
      return;
    }

    const request = new AbortController();
    activeCheck = request;
    const timeout = slowProbeTimeouts[network?.effectiveType] ?? probeTimeout;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(timeout)]);
    const online = await Promise.any([
      probe(primary, "GET", signal),
      probe(backup, "HEAD", signal)
    ]).then(() => true, () => false);
    if (activeCheck !== request) return;
    activeCheck = null;
    request.abort();
    showState(online && navigator.onLine ? "online" : "offline");
    timer = setTimeout(checkConnection, checkInterval);
  }

  function refreshConnection() {
    if (!navigator.onLine) showState("offline");
    if (document.hidden || indicator.hidden || !navigator.onLine) {
      clearTimeout(timer);
      activeCheck?.abort();
      activeCheck = null;
    }
    void checkConnection();
  }

  window.addEventListener("online", () => {
    if (navigator.onLine) showState("online");
    refreshConnection();
  });
  window.addEventListener("offline", refreshConnection);
  window.addEventListener("focus", refreshConnection);
  window.addEventListener("pageshow", refreshConnection);
  document.addEventListener("visibilitychange", refreshConnection);
  indicator.addEventListener("connection-visibility-change", () => {
    if (!indicator.hidden) showState("checking");
    refreshConnection();
  });
  network?.addEventListener("change", () => {
    if (indicator.dataset.state === "online" && navigator.onLine) showState("online");
    refreshConnection();
  });
  function allowTooltip() {
    delete indicator.dataset.tooltipDismissed;
  }
  indicator.addEventListener("pointerenter", allowTooltip);
  indicator.addEventListener("focus", allowTooltip);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && indicator.matches(":hover, :focus-visible")) {
      indicator.dataset.tooltipDismissed = "";
    }
  });
  showState("checking");
}
