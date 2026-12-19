# Foxium
Foxium — браузер на Chromium для Windows. Официальные релизы и обновления.

## Исходный код и сборка

Репозиторий содержит исходный код изменений Foxium, встроенного расширения «Старт», обновлятора и тестов. Исходный Chromium получается из [официального репозитория](https://chromium.googlesource.com/chromium/src.git) на ревизии `18e1ca44e38f74a1ed499754b45d24491a350db1` (161.0.8217.0).

1. Подготовьте Windows x64, Visual Studio Build Tools, Windows SDK и `depot_tools` согласно [инструкции Chromium](https://chromium.googlesource.com/chromium/src/+/main/docs/windows_build_instructions.md). Получите Chromium и его зависимости на указанной ревизии через `gclient sync`.
2. Запустите `pwsh ./build/Apply-Foxium.ps1 -ChromiumSource <путь-к-src>` на чистой копии Chromium.
3. Скопируйте `build/release.gn` в `src/out/Foxium/args.gn`, выполните `gn gen out/Foxium`, затем `autoninja -C out/Foxium chrome` из каталога Chromium. Переименуйте `chrome.exe` в `Foxium.exe` и обработайте локализацию через `node build/foxium-ui.mjs <путь-к-сборке> --apply` из репозитория Foxium.
4. Соберите обновлятор и запустите его тесты командой `pwsh ./build/Build-Updater.ps1 -OutputDirectory <папка-для-тестов>`.

## Приватность и обновления

- Встроенный «Старт» позволяет отдельно разрешать поисковые подсказки, внешние иконки и облачную синхронизацию.
- Резервный переводчик требует согласия на отправку видимого текста страницы в Google Translate; автоматический перевод через него отключён.
- Карточки аккаунтов Foxium хранятся зашифрованными с помощью Windows DPAPI. При переносе профиля на другой Windows-аккаунт может потребоваться повторное добавление карточек.
- Обновлятор проверяет RSA-подпись релиза, хеш, версию и пути пакета. Для официального подписания манифеста нужен закрытый ключ владельца, хранящийся отдельно от этого репозитория.

Инструкции по безопасности приведены в [SECURITY.md](SECURITY.md), а правила выпуска — в [updater/RELEASES.md](updater/RELEASES.md).
