import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast, confirmAction } from './modal.js';
import {
  UNIT_LABELS,
  escapeHtml,
  isValidGasUrl,
  todayDateMoscow
} from './utils.js';

async function copyText(text, okMessage) {
  try {
    await navigator.clipboard.writeText(text);
    telegram.haptic('success');
    showToast(okMessage, 'success');
  } catch (e) {
    showToast('Не удалось скопировать в буфер', 'error');
  }
}

export function renderSettingsView(container) {
  if (!container) return;

  const isTma = telegram.isActive();
  const hasTgAuth = telegram.hasAuth();
  const tgUser = telegram.getUser();
  const inviteLink = !hasTgAuth ? store.buildInviteLink() : '';
  const botFatherUrl = store.buildBotFatherUrl();

  container.innerHTML = `
    <div class="card">
      <h3>Подключение Google Apps Script</h3>
      <div class="status-kv">
        <span>Режим запуска</span>
        <strong>${isTma ? 'Telegram Mini App' : 'Автономное PWA'}</strong>
      </div>
      ${tgUser ? `
        <div class="status-kv">
          <span>Telegram</span>
          <strong>${escapeHtml(tgUser.first_name || '')} (ID: ${escapeHtml(tgUser.id)})</strong>
        </div>
      ` : ''}
      <div class="status-kv">
        <span>Ревизия данных (DATA_REV)</span>
        <strong>#${store.rev} · Записей: ${store.items.length}</strong>
      </div>
      <div class="status-kv">
        <span>Очередь офлайн-операций</span>
        <strong>${store.queue.length}</strong>
      </div>

      <form class="form-stack" style="margin-top:12px;" data-role="config-form">
        <div class="field">
          <label>URL веб-приложения GAS (…/exec)</label>
          <input class="input" type="url" name="url" value="${escapeHtml(store.config.url)}" placeholder="https://script.google.com/macros/s/.../exec" required />
        </div>
        ${hasTgAuth ? `
          <div style="font-size:12.5px;color:var(--green);">
            ✓ Внутри Telegram авторизация идёт автоматически по криптографической подписи <code>initData</code> — вводить <code>API_TOKEN</code> не нужно.
          </div>
        ` : `
          <div class="field">
            <label>API_TOKEN (из Script Properties -> initApiToken)</label>
            <input class="input" type="password" name="token" value="${escapeHtml(store.config.token)}" placeholder="Секретный токен доступа" autocomplete="off" />
          </div>
        `}
        <div class="grid-2">
          <button type="submit" class="btn btn-primary">Сохранить и синк</button>
          <button type="button" class="btn btn-secondary" data-role="btn-ping">Проверить связь</button>
        </div>
      </form>
    </div>

    ${(botFatherUrl || inviteLink) ? `
      <div class="card">
        <h3>Быстрое подключение устройств</h3>
        <div class="form-stack">
          ${botFatherUrl ? `
            <button type="button" class="btn btn-secondary btn-block" data-role="copy-botfather">
              🤖 Скопировать URL для @BotFather (без токена)
            </button>
          ` : ''}
          ${inviteLink ? `
            <button type="button" class="btn btn-secondary btn-block" data-role="copy-invite">
              🔗 Скопировать инвайт-ссылку для 2-го устройства (#setup)
            </button>
            <div style="font-size:11.5px;color:var(--text-muted);">
              Токен передаётся строго в URL Hash (#), не попадая в HTTP-логи сервера.
            </div>
          ` : ''}
        </div>
      </div>
    ` : ''}

    <div class="card">
      <h3>Категории контента</h3>
      <div style="font-size:12px;color:var(--text-muted);margin-bottom:10px;">
        Можно переименовывать базовые категории и добавлять свои (например: Подкасты, Манга, Курсы).
      </div>
      <div data-role="cat-list">
        ${store.categories.map((c, idx) => `
          <div class="cat-manage-row" data-cat-idx="${idx}">
            <input class="input" style="width:48px;text-align:center;padding:7px 4px;" data-field="icon" value="${escapeHtml(c.icon)}" maxlength="4" />
            <input class="input" style="flex:1;padding:7px 9px;" data-field="label" value="${escapeHtml(c.label)}" maxlength="40" />
            <input type="color" style="width:34px;height:34px;border:none;background:none;cursor:pointer;" data-field="color" value="${escapeHtml(c.color || '#7c6eff')}" />
            <select class="select" style="width:76px;padding:7px 6px;" data-field="unit">
              ${Object.entries(UNIT_LABELS).map(([k, v]) => `
                <option value="${k}" ${c.unit === k ? 'selected' : ''}>${escapeHtml(v)}</option>
              `).join('')}
            </select>
            ${!c.builtin ? `<button type="button" class="btn btn-danger btn-sm" data-del-cat="${escapeHtml(c.id)}" title="Удалить">✕</button>` : ''}
          </div>
        `).join('')}
      </div>

      <div class="grid-2" style="margin-top:12px;">
        <button type="button" class="btn btn-secondary btn-sm" data-role="btn-add-cat">+ Новая категория</button>
        <button type="button" class="btn btn-primary btn-sm" data-role="btn-save-cats">Сохранить категории</button>
      </div>
    </div>

    ${store.failedOps.length > 0 ? `
      <div class="card" style="border-color:rgba(240,82,82,0.45);">
        <h3>Отклонённые операции (${store.failedOps.length})</h3>
        <div style="font-size:12.5px;color:var(--text-secondary);margin-bottom:10px;">
          Эти операции были изолированы, чтобы не блокировать синхронизацию остальных записей:
        </div>
        <div class="form-stack" style="gap:6px;margin-bottom:10px;">
          ${store.failedOps.map((op) => `
            <div style="font-size:12px;padding:7px 9px;border-radius:8px;background:var(--bg-input);">
              <strong>${escapeHtml(op.action)}</strong> — ${escapeHtml(op.failedReason || 'Ошибка')}
            </div>
          `).join('')}
        </div>
        <div class="grid-2">
          <button type="button" class="btn btn-secondary btn-sm" data-role="btn-retry-failed">Повторить все</button>
          <button type="button" class="btn btn-danger btn-sm" data-role="btn-clear-failed">Очистить</button>
        </div>
      </div>
    ` : ''}

    <div class="card">
      <h3>Резервная копия и экспорт</h3>
      <div class="grid-2">
        <button type="button" class="btn btn-secondary" data-role="btn-export">⬇ Экспорт JSON</button>
        <label class="btn btn-secondary" style="cursor:pointer;">
          ⬆ Импорт JSON
          <input type="file" accept="application/json,.json" class="hidden" data-role="file-import" />
        </label>
      </div>
      <div style="margin-top:10px;font-size:12px;color:var(--text-muted);">
        Обложки хранятся в твоей папке Google Drive <code>MediaList_Covers</code>.
      </div>
    </div>
  `;

  // Bind config form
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
    showToast('Настройки сохранены, синхронизирую...', 'info');
    await store.flushQueue();
    await store.refresh({ force: true });
  });

  container.querySelector('[data-role="btn-ping"]').addEventListener('click', async () => {
    if (!store.isConfigured()) {
      showToast('Сначала сохрани URL и токен (или открой в Telegram)', 'error');
      return;
    }
    try {
      const res = await store.ping();
      telegram.haptic('success');
      showToast(`✓ Связь ОК (${res.authMode}, rev #${res.rev})`, 'success');
    } catch (err) {
      telegram.haptic('error');
      showToast(err.message || 'Ошибка соединения', 'error');
    }
  });

  const copyBfBtn = container.querySelector('[data-role="copy-botfather"]');
  if (copyBfBtn) {
    copyBfBtn.addEventListener('click', () => copyText(botFatherUrl, 'URL для @BotFather скопирован'));
  }
  const copyInvBtn = container.querySelector('[data-role="copy-invite"]');
  if (copyInvBtn) {
    copyInvBtn.addEventListener('click', () => copyText(inviteLink, 'Инвайт-ссылка (#setup) скопирована'));
  }

  // Categories management
  function collectCategoriesFromDom() {
    const rows = container.querySelectorAll('[data-cat-idx]');
    const next = [];
    rows.forEach((row) => {
      const idx = Number(row.dataset.catIdx);
      const base = store.categories[idx];
      if (!base) return;
      const label = row.querySelector('[data-field="label"]').value.trim() || base.label;
      const icon = row.querySelector('[data-field="icon"]').value.trim() || '✨';
      const color = row.querySelector('[data-field="color"]').value || '#7c6eff';
      const unit = row.querySelector('[data-field="unit"]').value || 'percent';
      next.push({ ...base, label, icon, color, unit });
    });
    return next;
  }

  container.querySelector('[data-role="btn-add-cat"]').addEventListener('click', () => {
    const current = collectCategoriesFromDom();
    const nextId = 'custom_' + Math.random().toString(36).slice(2, 8);
    current.push({
      id: nextId,
      label: 'Новая категория',
      icon: '🔖',
      color: '#14b8a6',
      unit: 'percent',
      aspect: '2:3',
      builtin: false,
      sort_order: current.length + 1
    });
    store.saveCategories(current);
    telegram.haptic('light');
    showToast('Категория добавлена — отредактируй название и сохрани', 'info');
  });

  container.querySelector('[data-role="btn-save-cats"]').addEventListener('click', () => {
    const updated = collectCategoriesFromDom();
    store.saveCategories(updated);
    telegram.haptic('success');
    showToast('Категории сохранены', 'success');
  });

  container.querySelector('[data-role="cat-list"]').addEventListener('click', async (e) => {
    const delBtn = e.target.closest('[data-del-cat]');
    if (!delBtn) return;
    const catId = delBtn.dataset.delCat;
    const ok = await confirmAction('Удалить эту пользовательскую категорию? Записи сохранятся.');
    if (!ok) return;
    const next = collectCategoriesFromDom().filter((c) => c.id !== catId);
    store.saveCategories(next);
    telegram.haptic('warning');
    showToast('Категория удалена', 'info');
  });

  const retryFailedBtn = container.querySelector('[data-role="btn-retry-failed"]');
  if (retryFailedBtn) retryFailedBtn.addEventListener('click', () => store.retryFailedOps());

  const clearFailedBtn = container.querySelector('[data-role="btn-clear-failed"]');
  if (clearFailedBtn) clearFailedBtn.addEventListener('click', () => store.clearFailedOps());

  // Export JSON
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

  // Import JSON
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
      const ok = await confirmAction(`Импортировать ${list.length} записей? Существующие ID будут обновлены.`);
      if (!ok) return;

      if (store.isConfigured() && navigator.onLine) {
        await store.importItems(list);
      } else {
        for (const it of list) store.upsertItem(it);
      }
      telegram.haptic('success');
      showToast(`Импортировано записей: ${list.length}`, 'success');
    } catch (err) {
      showToast('Ошибка импорта: ' + ((err && err.message) || 'неверный JSON'), 'error');
    }
  });
}
