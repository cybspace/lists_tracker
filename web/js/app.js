import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast } from './modal.js';
import { renderListView } from './ui-list.js';
import { openItemEditor } from './ui-editor.js';
import { renderStatsView } from './ui-stats.js';
import { renderSettingsView } from './ui-settings.js';

const VIEWS = {
  planned: () => document.getElementById('view-planned'),
  consumed: () => document.getElementById('view-consumed'),
  stats: () => document.getElementById('view-stats'),
  settings: () => document.getElementById('view-settings')
};

const NAV_BTNS = {
  planned: () => document.getElementById('nav-planned'),
  consumed: () => document.getElementById('nav-consumed'),
  stats: () => document.getElementById('nav-stats'),
  settings: () => document.getElementById('nav-settings')
};

function switchTab(tab) {
  if (!VIEWS[tab]) return;
  if (store.prefs.activeTab !== tab) {
    telegram.haptic('selection');
    store.setPref({ activeTab: tab });
  } else {
    renderAll();
  }
}

function updateSyncIndicator() {
  const pill = document.getElementById('sync-pill');
  const label = document.getElementById('sync-label');
  if (!pill || !label) return;

  const st = store.syncStatus;
  pill.className = `sync-pill ${st}`;

  if (!store.isConfigured()) {
    label.textContent = 'Локально';
    return;
  }
  if (st === 'syncing') {
    label.textContent = 'Синк…';
  } else if (st === 'synced') {
    label.textContent = 'Синхр.';
  } else if (st === 'pending') {
    label.textContent = `Очередь (${store.queue.length})`;
  } else if (st === 'offline') {
    label.textContent = 'Офлайн';
  } else if (st === 'auth_error') {
    label.textContent = 'Нет доступа';
  } else if (st === 'error') {
    label.textContent = 'Ошибка';
  } else {
    label.textContent = 'Кэш';
  }
}

function renderAll() {
  const activeTab = store.prefs.activeTab || 'planned';
  const fab = document.getElementById('fab-add');

  for (const key of Object.keys(VIEWS)) {
    const viewEl = VIEWS[key]();
    const navEl = NAV_BTNS[key]();
    const isActive = key === activeTab;
    if (viewEl) viewEl.classList.toggle('active', isActive);
    if (navEl) navEl.classList.toggle('active', isActive);
  }

  if (fab) {
    fab.classList.toggle('hidden', activeTab === 'settings');
  }

  updateSyncIndicator();

  if (activeTab === 'planned') {
    renderListView(VIEWS.planned(), 'planned', () => switchTab('settings'));
  } else if (activeTab === 'consumed') {
    renderListView(VIEWS.consumed(), 'consumed', () => switchTab('settings'));
  } else if (activeTab === 'stats') {
    renderStatsView(VIEWS.stats());
  } else if (activeTab === 'settings') {
    renderSettingsView(VIEWS.settings());
  }
}

function handleOpenAdd() {
  telegram.haptic('light');
  const tab = store.prefs.activeTab;
  const defaultStatus = tab === 'consumed' ? 'completed' : 'planned';
  const defaultCat = tab === 'consumed' ? store.prefs.consumedCategory : store.prefs.plannedCategory;
  openItemEditor(null, defaultStatus, defaultCat);
}

function bindShellEvents() {
  const bottomNav = document.getElementById('bottom-nav');
  if (bottomNav) {
    bottomNav.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-tab]');
      if (!btn) return;
      switchTab(btn.dataset.tab);
    });
  }

  const btnAddTop = document.getElementById('btn-add-top');
  if (btnAddTop) btnAddTop.addEventListener('click', handleOpenAdd);

  const fabAdd = document.getElementById('fab-add');
  if (fabAdd) fabAdd.addEventListener('click', handleOpenAdd);

  const syncPill = document.getElementById('sync-pill');
  if (syncPill) {
    syncPill.addEventListener('click', async () => {
      if (!store.isConfigured() || store.syncStatus === 'auth_error') {
        switchTab('settings');
        return;
      }
      telegram.haptic('light');
      await store.flushQueue();
      await store.refresh({ force: true });
      if (store.syncStatus === 'synced') {
        showToast('Данные обновлены', 'success');
      }
    });
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker
        .register('./sw.js', { updateViaCache: 'none' })
        .then((reg) => reg.update().catch(() => {}))
        .catch(() => {});
    });
  }
}

async function main() {
  bindShellEvents();
  store.subscribe(() => renderAll());
  registerServiceWorker();
  await store.bootstrap();
  renderAll();
}

main();
