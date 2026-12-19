"use strict";

const searchEngines = new Map([
  ["google", { name: "Google", action: "https://www.google.com/search", param: "q", label: "Поиск в Google" }],
  ["yandex", { name: "Яндекс", action: "https://yandex.ru/search/", param: "text", label: "Поиск в Яндексе", icon: "search-yandex.png" }],
  ["duckduckgo", { name: "DuckDuckGo", action: "https://duckduckgo.com/", param: "q", label: "Поиск в DuckDuckGo", icon: "search-duckduckgo.png" }],
  ["bing", { name: "Bing", action: "https://www.bing.com/search", param: "q", label: "Поиск в Bing", icon: "search-bing.svg" }],
  ["yahoo", { name: "Yahoo", action: "https://search.yahoo.com/search", param: "p", label: "Поиск в Yahoo", icon: "search-yahoo.png" }],
  ["brave", { name: "Brave Search", action: "https://search.brave.com/search", param: "q", label: "Поиск в Brave Search", icon: "search-brave.png" }],
  ["ecosia", { name: "Ecosia", action: "https://www.ecosia.org/search", param: "q", label: "Поиск в Ecosia", icon: "search-ecosia.png" }]
]);

{
  const search = document.querySelector(".search");
  const query = search.elements.q;
  const aiMode = document.getElementById("ai-mode");
  const googleAI = aiMode.href;
  const attachments = document.getElementById("attachments-toggle");
  const panel = document.getElementById("attachments-panel");
  const documentFile = document.getElementById("document-file");
  const documents = document.getElementById("documents-dialog");
  const selectedFiles = document.getElementById("selected-files");
  const imageSearch = document.getElementById("image-search");
  const lens = document.getElementById("lens-dialog");
  const fileForm = document.getElementById("lens-upload");
  const photo = document.getElementById("lens-file");
  const urlForm = document.getElementById("lens-url-form");
  const imageUrl = document.getElementById("lens-url");
  const lensError = document.getElementById("lens-error");
  const voice = document.getElementById("voice-search");
  const status = document.getElementById("search-status");
  const supportedPhotos = new Set(photo.accept.split(","));
  const maxPhotoBytes = 20 * 1024 * 1024;
  let recognition = null;

  function updateAiLink() {
    if (aiMode.dataset.customUrl) {
      aiMode.href = aiMode.dataset.customUrl;
      aiMode.title = "Открыть выбранный ИИ‑сервис";
      return;
    }
    aiMode.title = "Режим ИИ в Поиске Google";
    const text = query.value.trim();
    const target = new URL(searchEngines.get("google").action);
    target.search = new URLSearchParams({ q: text, udm: "50" });
    aiMode.href = text ? target.href : googleAI;
  }

  function showSearchStatus(message, offerGoogle = false) {
    status.hidden = !message;
    status.textContent = message;
    if (offerGoogle) {
      const link = document.createElement("a");
      link.href = "https://www.google.com/";
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "Открыть поиск Google";
      status.append(" ", link);
    }
  }

  function setMenu(open) {
    panel.hidden = !open;
    attachments.setAttribute("aria-expanded", String(open));
  }

  function showLens() {
    setMenu(false);
    fileForm.reset();
    urlForm.reset();
    lensError.hidden = true;
    lens.showModal();
  }

  function showLensError(message) {
    if (!lens.open) {
      showSearchStatus(message);
      return;
    }
    lensError.textContent = message;
    lensError.hidden = false;
  }

  function chooseFile(input) {
    input.value = "";
    input.click();
  }

  function chooseFromMenu(input) {
    attachments.focus();
    setMenu(false);
    showSearchStatus("");
    chooseFile(input);
  }

  function uploadPhoto(files) {
    lensError.hidden = true;
    if (files.length !== 1) {
      showLensError("Выбери одно изображение.");
      return;
    }
    const file = files[0];
    if (!supportedPhotos.has(file.type) || !file.size) {
      showLensError("Выбери изображение, например JPG, PNG или WebP.");
      return;
    }
    if (file.size > maxPhotoBytes) {
      showLensError("Выбери изображение размером до 20 МБ.");
      return;
    }
    const transfer = new DataTransfer();
    transfer.items.add(file);
    photo.files = transfer.files;
    const target = new URL(fileForm.action);
    target.search = new URLSearchParams({
      ep: "cntpubb",
      hl: document.documentElement.lang,
      st: String(Date.now())
    });
    fileForm.action = target.href;
    fileForm.submit();
  }

  function stopVoice() {
    const active = recognition;
    recognition = null;
    if (active) active.abort();
    voice.setAttribute("aria-pressed", "false");
    showSearchStatus("");
  }

  function startVoice() {
    if (recognition) {
      stopVoice();
      return;
    }
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      showSearchStatus("Голосовой ввод недоступен в этом браузере.", true);
      return;
    }
    const session = new Recognition();
    recognition = session;
    session.lang = "ru-RU";
    voice.setAttribute("aria-pressed", "true");
    showSearchStatus("Включаем микрофон…");
    session.onstart = () => {
      if (recognition === session) showSearchStatus("Говори. Нажми на микрофон ещё раз, чтобы отменить.");
    };
    session.onresult = (event) => {
      if (recognition !== session) return;
      query.value = event.results[event.resultIndex][0].transcript.trim();
      updateAiLink();
      showSearchStatus("");
      query.focus();
    };
    session.onerror = (event) => {
      if (recognition !== session) return;
      const errors = {
        "audio-capture": "Микрофон недоступен. Проверь, что он подключён.",
        "not-allowed": "Разреши доступ к микрофону в Chrome.",
        "no-speech": "Речь не распознана. Попробуй ещё раз.",
        "network": "Сервис распознавания речи недоступен."
      };
      showSearchStatus(errors[event.error] || "Голосовой ввод недоступен.", event.error !== "no-speech");
    };
    session.onend = () => {
      if (recognition !== session) return;
      recognition = null;
      voice.setAttribute("aria-pressed", "false");
    };
    try {
      session.start();
    } catch {
      recognition = null;
      voice.setAttribute("aria-pressed", "false");
      showSearchStatus("Не удалось запустить голосовой ввод.", true);
    }
  }

  search.addEventListener("submit", (event) => {
    if (!query.value.trim()) event.preventDefault();
  });
  query.addEventListener("input", updateAiLink);
  aiMode.addEventListener("click", updateAiLink);
  aiMode.addEventListener("ai-destination-change", updateAiLink);
  attachments.addEventListener("click", () => {
    const open = panel.hidden;
    setMenu(open);
    if (open) document.getElementById("add-image").focus();
  });
  document.addEventListener("click", (event) => {
    if (!event.target.closest(".attachments")) setMenu(false);
  });
  search.addEventListener("focusout", (event) => {
    if (!panel.hidden && !attachments.parentElement.contains(event.relatedTarget)) setMenu(false);
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !panel.hidden) {
      setMenu(false);
      attachments.focus();
    }
  });
  document.getElementById("add-file").addEventListener("click", () => chooseFromMenu(documentFile));
  document.getElementById("add-image").addEventListener("click", () => chooseFromMenu(photo));
  documentFile.addEventListener("change", () => {
    if (!documentFile.files.length) return;
    const items = Array.from(documentFile.files, (file) => {
      const item = document.createElement("li");
      item.textContent = file.name;
      return item;
    });
    selectedFiles.replaceChildren(...items);
    documentFile.value = "";
    documents.showModal();
  });
  document.getElementById("close-documents").addEventListener("click", () => documents.close());
  documents.addEventListener("close", () => selectedFiles.replaceChildren());
  imageSearch.addEventListener("click", showLens);
  document.getElementById("close-lens").addEventListener("click", () => lens.close());
  document.getElementById("choose-photo").addEventListener("click", () => chooseFile(photo));
  photo.addEventListener("change", () => uploadPhoto(photo.files));
  fileForm.addEventListener("dragover", (event) => {
    event.preventDefault();
    fileForm.classList.add("drop-ready");
  });
  fileForm.addEventListener("dragleave", (event) => {
    if (!fileForm.contains(event.relatedTarget)) fileForm.classList.remove("drop-ready");
  });
  fileForm.addEventListener("drop", (event) => {
    event.preventDefault();
    fileForm.classList.remove("drop-ready");
    uploadPhoto(event.dataTransfer.files);
  });
  urlForm.addEventListener("invalid", (event) => {
    if (event.target === imageUrl) showLensError("Вставь ссылку на изображение.");
  }, true);
  urlForm.addEventListener("submit", (event) => {
    const url = new URL(imageUrl.value);
    if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
      event.preventDefault();
      showLensError("Вставь ссылку на изображение с http:// или https://.");
      imageUrl.focus();
    }
  });
  voice.addEventListener("click", startVoice);
  updateAiLink();
}
