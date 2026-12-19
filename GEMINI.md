# MediaList (`lists_tracker`) — Инженерные инварианты

Проект реализован строго по эталонной архитектуре `C:\Tools\ARCHITECTURE_BLUEPRINT.md`:
- **Zero-Build Static PWA + Telegram Mini App** (`web/`): чистые HTML5/CSS3/ES Modules, только относительные пути `./...`, тёмная тема (`#0b0d12`).
- **Backend (`gas/Code.gs`)**: один Google Apps Script Web App (`Execute as: Me`, `Who has access: Anyone`) + Google Sheets (`Items`, `Categories`) + Google Drive (`MediaList_Covers`).
- **Безопасность**: никаких секретов, токенов и личных GAS URL в коде. Внутри Telegram используется криптографическая проверка `initData` (HMAC-SHA256 + `auth_date <= 24h` + `TG_ALLOWED_USER_IDS`). В автономном PWA — `API_TOKEN` в теле `POST` и инвайт строго через `#setup=...` (никогда в query string).
- **Обложки**: автопоиск через read-only экшен `searchMedia` (`CacheService` 6 ч, бесплатные API без ключей + опциональные `TMDB_API_KEY` / `KP_API_KEY` / `RAWG_API_KEY` в `Script Properties`) и постоянное хранение в папке Google Drive `MediaList_Covers` (`uploadCover` в WebP `400×600` и автоархивация внешних URL до захвата `LockService`).
- **Синк и офлайн**: `api.js` (без `localStorage`) → `store.js` (Instant Boot, Optimistic UI, `syncBatch` до 15 опс, изоляция poison pill в `failedOps`, `DATA_REV`/`knownRev`).
- **Telegram SDK**: ленивая динамическая подгрузка в `web/js/telegram.js` (без `<script>` в `index.html`), `disableVerticalSwipes()`, `safeAreaInset` + `contentSafeAreaInset`, `BackButton` в `modal.js`, `confirm()` через `telegram.confirm`, `CloudStorage` только для несекретных UI-настроек.
- **Проверка перед деплоем**: всегда запускать `python tests/verify_project.py`.
