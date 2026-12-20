import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast, confirmAction } from './modal.js';
import {
  TYPE_ICONS_SVG,
  getContentType,
  escapeHtml,
  isValidGasUrl,
  todayDateMoscow,
  clearCoverCache
} from './utils.js';

async function copyText(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    telegram.haptic('success');
    showToast(okMessage, 'success');
  } catch (e) {
    showToast('Не удалось скопировать', 'error');
  }
}

export function renderSettingsView(container) {
  if (!container) return;

  const isTma = telegram.isActive();
  const hasTgAuth = telegram.hasAuth();
  const tgUser = telegram.getUser();
  const inviteLink = !hasTgAuth ? store.buildInviteLink() : '';
  const botFatherUrl = store.buildBotFatherUrl();
  const tabOrder = Array.isArray(store.prefs.tabOrder) ? store.prefs.tabOrder : ['books', 'games', 'videos'];

  container.innerHTML = `
    <div class="card">
      <h3>Порядок вкладок</h3>
      <div class="tab-order-list" data-role="tab-order-list">
        ${tabOrder.map((id, idx) => {
          const meta = getContentType(id);
          return `
            <div class="tab-order-row">
              <span class="tab-order-icon">${TYPE_ICONS_SVG[id] || ''}</span>
              <span class="tab-order-label">${escapeHtml(meta.label)}</span>
              <div class="tab-order-actions">
                <button type="button" class="order-btn" data-move-tab="${escapeHtml(id)}" data-dir="-1" ${idx === 0 ? 'disabled' : ''} aria-label="Выше">↑</button>
                <button type="button" class="order-btn" data-move-tab="${escapeHtml(id)}" data-dir="1" ${idx === tabOrder.length - 1 ? 'disabled' : ''} aria-label="Ниже">↓</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    </div>

    <div class="card">
      <h3>Google Apps Script</h3>
      <div class="status-kv">
        <span>Режим</span>
        <strong>${isTma ? 'Telegram Mini App' : 'PWA'}</strong>
      </div>
      ${tgUser ? `
        <div class="status-kv">
          <span>Telegram</span>
          <strong>${escapeHtml(tgUser.first_name || '')} (${escapeHtml(tgUser.id)})</strong>
        </div>
      ` : ''}
      <div class="status-kv">
        <span>Ревизия / записей</span>
        <strong>#${store.rev} · ${store.items.length}</strong>
      </div>
      <div class="status-kv">
        <span>Очередь синка</span>
        <strong>${store.queue.length}</strong>
      </div>

      <form class="form-stack" style="margin-top:12px;" data-role="config-form">
        <div class="field">
          <label>URL веб-приложения GAS (…/exec)</label>
          <input class="input" type="url" name="url" value="${escapeHtml(store.config.url)}" placeholder="https://script.google.com/macros/s/.../exec" required />
        </div>
        ${hasTgAuth ? `
          <div style="font-size:12.5px;color:var(--green);">
            Авторизация через Telegram <code>initData</code> активна — токен вводить не нужно.
          </div>
        ` : `
          <div class="field">
            <label>API_TOKEN</label>
            <input class="input" type="password" name="token" value="${escapeHtml(store.config.token)}" placeholder="Секретный токен доступа" autocomplete="off" />
          </div>
        `}
        <div class="grid-2">
          <button type="submit" class="btn btn-primary">Сохранить</button>
          <button type="button" class="btn btn-secondary" data-role="btn-ping">Проверить</button>
        </div>
      </form>
    </div>

    ${(botFatherUrl || inviteLink) ? `
      <div class="card">
        <h3>Подключение устройств</h3>
        <div class="form-stack">
          ${botFatherUrl ? `
            <button type="button" class="btn btn-secondary btn-block" data-role="copy-botfather">
              URL для @BotFather
            </button>
          ` : ''}
          ${inviteLink ? `
            <button type="button" class="btn btn-secondary btn-block" data-role="copy-invite">
              Инвайт-ссылка (#setup)
            </button>
          ` : ''}
        </div>
      </div>
    ` : ''}

    ${store.failedOps.length > 0 ? `
      <div class="card" style="border-color:rgba(240,82,82,0.45);">
        <h3>Отклонённые операции (${store.failedOps.length})</h3>
        <div class="form-stack" style="gap:6px;margin-bottom:10px;">
          ${store.failedOps.map((op) => `
            <div style="font-size:12px;padding:7px 9px;border-radius:8px;background:var(--bg-input);">
              <strong>${escapeHtml(op.action)}</strong> — ${escapeHtml(op.failedReason || 'Ошибка')}
            </div>
          `).join('')}
        </div>
        <div class="grid-2">
          <button type="button" class="btn btn-secondary btn-sm" data-role="btn-retry-failed">Повторить</button>
          <button type="button" class="btn btn-danger btn-sm" data-role="btn-clear-failed">Очистить</button>
        </div>
      </div>
    ` : ''}

    <div class="card">
      <h3>Данные и кэш</h3>
      <div class="form-stack">
        <div class="grid-2">
          <button type="button" class="btn btn-secondary" data-role="btn-export">Экспорт JSON</button>
          <label class="btn btn-secondary" style="cursor:pointer;">
            Импорт JSON
            <input type="file" accept="application/json,.json" class="hidden" data-role="file-import" />
          </label>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-role="btn-clear-cover-cache">
          Очистить локальный кэш обложек
        </button>
      </div>
    </div>
  `;

  container.querySelector('[data-role="tab-order-list"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-move-tab]');
    if (!btn || btn.disabled) return;
    const id = btn.dataset.moveTab;
    const dir = Number(btn.dataset.dir);
    const cur = (store.prefs.tabOrder || ['books', 'games', 'videos']).slice();
    const idx = cur.indexOf(id);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= cur.length) return;
    [cur[idx], cur[nextIdx]] = [cur[nextIdx], cur[idx]];
    telegram.haptic('selection');
    store.setPref({ tabOrder: cur });
  });

  container.querySelector('[data-role="config-form"]').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const url = String(fd.get('url') || '').trim();
    const token = String(fd.get('token') || '').trim();

    if (!isValidGasUrl(url)) {
      showToast('URL должен иметь вид https://script.google.com/macros/s/.../exec', 'error');
      return;
    }

    store.saveConfig({ url, token });
    telegram.haptic('light');
    showToast('Сохранено, синхронизирую…', 'info');
    await store.flushQueue();
    await store.refresh({ force: true });
  });

  container.querySelector('[data-role="btn-ping"]').addEventListener('click', async () => {
    if (!store.isConfigured()) {
      showToast('Сначала сохрани URL и токен', 'error');
      return;
    }
    try {
      const res = await store.ping();
      telegram.haptic('success');
      showToast(`Связь ОК (${res.authMode}, rev #${res.rev})`, 'success');
    } catch (err) {
      telegram.haptic('error');
      showToast((err && err.message) || 'Ошибка соединения', 'error');
    }
  });

  const copyBfBtn = container.querySelector('[data-role="copy-botfather"]');
  if (copyBfBtn) {
    copyBfBtn.addEventListener('click', () => copyText(botFatherUrl, 'URL для @BotFather скопирован'));
  }
  const copyInvBtn = container.querySelector('[data-role="copy-invite"]');
  if (copyInvBtn) {
    copyInvBtn.addEventListener('click', () => copyText(inviteLink, 'Инвайт-ссылка скопирована'));
  }

  const retryFailedBtn = container.querySelector('[data-role="btn-retry-failed"]');
  if (retryFailedBtn) retryFailedBtn.addEventListener('click', () => store.retryFailedOps());

  const clearFailedBtn = container.querySelector('[data-role="btn-clear-failed"]');
  if (clearFailedBtn) clearFailedBtn.addEventListener('click', () => store.clearFailedOps());

  container.querySelector('[data-role="btn-export"]').addEventListener('click', () => {
    const payload = {
      app: 'lists_tracker',
      exportedAt: new Date().toISOString(),
      categories: store.categories,
      items: store.items
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `medialist-backup-${todayDateMoscow()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Бэкап экспортирован', 'success');
  });

  container.querySelector('[data-role="file-import"]').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed) ? parsed : (Array.isArray(parsed.items) ? parsed.items : null);
      if (!list || list.length === 0) {
        showToast('В файле не найдено записей', 'error');
        return;
      }
      const ok = await confirmAction(`Импортировать ${list.length} записей?`);
      if (!ok) return;

      if (store.isConfigured() && navigator.onLine) {
        await store.importItems(list);
      } else {
        for (const it of list) store.upsertItem(it);
      }
      telegram.haptic('success');
      showToast(`Импортировано: ${list.length}`, 'success');
    } catch (err) {
      showToast('Ошибка импорта: ' + ((err && err.message) || 'неверный JSON'), 'error');
    }
  });

  container.querySelector('[data-role="btn-clear-cover-cache"]').addEventListener('click', async () => {
    await clearCoverCache();
    telegram.haptic('success');
    showToast('Кэш обложек очищен', 'info');
  });
}
