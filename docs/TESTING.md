# Як перевіряти SurfFlow

[← Розробка](DEVELOPMENT.md) · [Підготовка релізу](../release/RELEASE_CHECKLIST.md)

## Базові перевірки

З кореня проєкту виконайте `node scripts/check.cjs` або `npm run check`. Достатньо Node.js 22 або 24. Скрипт перевірить синтаксис, запустить файли `tests/*.test.cjs` і завершиться з помилкою, якщо хоча б один тест не пройшов.

## Браузерні перевірки

Потрібні Playwright і тестовий браузер. Якщо Playwright ще не встановлено, для локального запуску можна виконати `npm install --no-save --package-lock=false playwright` та `npx playwright install chromium`. Для перевірки всіх протоколів потрібен також OpenSSL.

| Команда | Що перевіряє |
| --- | --- |
| `npm run test:ui` | Сторінки інтерфейсу в браузері з імітацією Chrome API, зокрема помилки читання після збереження |
| `npm run test:extension` | Реальне розширення, проксі на локальній машині, збереження даних і ліміт сховища |
| `npm run test:toolbar` | Кількість сайтів, значок стану й поведінку при зміні керування проксі |
| `npm run test:matrix` | HTTP, HTTPS, SOCKS4, SOCKS5, перезапуск фонового процесу та відновлення правил |

Щоб перевірити встановлений Chrome у Windows, задайте шляхи в PowerShell. Для Edge замініть шлях до Chrome на шлях до `msedge.exe`.

```powershell
$env:UI_BROWSER = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
$env:EXTENSION_BROWSER = $env:UI_BROWSER
$env:OPENSSL_PATH = 'C:\Program Files\Git\usr\bin\openssl.exe'

node tests/browser-smoke.cjs
node tests/extension-smoke.cjs
node tests/toolbar-smoke.cjs
node tests/proxy-matrix.cjs
```

`EXTENSION_ROOT` задає папку розпакованого ZIP для трьох тестів реального розширення. Без цієї змінної завантажується корінь проєкту. Тест інтерфейсу завжди читає робочі файли. Для додаткових знімків інтерфейсу створіть папку й задайте її шлях у `SCREENSHOT_DIR`.

Браузерні тести використовують окремі тимчасові профілі. Тест ліміту заповнює сховище лише в такому профілі. Локальні сервери перевіряють роботу протоколів. Для перевірки конкретного зовнішнього сервера скористайтеся кнопкою **Тестувати** в налаштуваннях SurfFlow.
