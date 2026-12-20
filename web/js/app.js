import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast } from './modal.js';
import { renderTypeListView } from './ui-list.js';
import { openTypePickerModal } from './ui-editor.js';
import { renderSettingsView } from './ui-settings.js';

const VIEWS = {
  books: () => document.getElementById('view-books'),
  games: () => document.getElementById('view-games'),
  videos: () => document.getElementById('view-videos'),
  settings: () => document.getElementById('view-settings')
};

const NAV_BTNS = {
  books: () => document.getElementById('nav-books'),
  games: () => document.getElementById('nav-games'),
  videos: () => document.getElementById('nav-videos')
};

const TAB_TITLES = {
  books: 'Книги',
  games: 'Игры',
  videos: 'Видео',
  settings: 'Настройки'
};

function switchTab(tab) {
  if (!VIEWS[tab]) return;
  if (store.prefs.activeTab !== tab) {
    telegram.haptic('selection');
    if (tab === 'settings' && store.searchOpen) {
      store.searchOpen = false;
      store.searchQuery = '';
    }
    store.setPref({ activeTab: tab });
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
  } else if (st === 'pending') {
    label.textContent = `${store.queue.length}`;
  } else if (st === 'offline') {
    label.textContent = 'Офлайн';
  } else if (st === 'auth_error') {
    label.textContent = 'Доступ';
  } else if (st === 'error') {
    label.textContent = 'Ошибка';
  } else {
    label.textContent = '';
  }
}

let lastRenderedTab = '';
let lastAppliedTabOrder = '';

function applyTabOrder() {
  const bottomNav = document.getElementById('bottom-nav');
  if (!bottomNav) return;
  const order = Array.isArray(store.prefs.tabOrder) ? store.prefs.tabOrder : ['books', 'games', 'videos'];
  const sig = order.join(',');
  if (sig === lastAppliedTabOrder) return;
  lastAppliedTabOrder = sig;
  for (const key of order) {
    const btn = NAV_BTNS[key]?.();
    if (btn) bottomNav.appendChild(btn);
  }
}

function renderActiveView(scope = 'all') {
  updateSyncIndicator();
  applyTabOrder();

  // Sync-only updates NEVER touch list DOM or reload images
  if (scope === 'sync') {
    if (store.prefs.activeTab === 'settings') {
      renderSettingsView(VIEWS.settings());
    }
    return;
  }

  const activeTab = store.prefs.activeTab || 'books';
  const tabChanged = activeTab !== lastRenderedTab;
  lastRenderedTab = activeTab;
  const titleEl = document.getElementById('app-title');
  const fab = document.getElementById('fab-add');
  const searchBtn = document.getElementById('btn-search-toggle');
  const settingsBtn = document.getElementById('btn-settings');

  if (titleEl) {
    titleEl.textContent = TAB_TITLES[activeTab] || 'MediaList';
  }

  for (const key of Object.keys(VIEWS)) {
    const viewEl = VIEWS[key]();
    if (viewEl) viewEl.classList.toggle('active', key === activeTab);
  }

  for (const key of Object.keys(NAV_BTNS)) {
    const navEl = NAV_BTNS[key]();
    if (navEl) navEl.classList.toggle('active', key === activeTab);
  }

  const isSettings = activeTab === 'settings';
  const viewToggle = document.getElementById('view-toggle');
  const btnViewList = document.getElementById('btn-view-list');
  const btnViewGrid = document.getElementById('btn-view-grid');

  if (fab) fab.classList.toggle('hidden', isSettings);
  if (viewToggle) viewToggle.classList.toggle('hidden', isSettings);
  if (btnViewList) btnViewList.classList.toggle('active', store.prefs.viewMode !== 'grid');
  if (btnViewGrid) btnViewGrid.classList.toggle('active', store.prefs.viewMode === 'grid');
  if (searchBtn) {
    searchBtn.classList.toggle('hidden', isSettings);
    searchBtn.classList.toggle('active', !isSettings && store.searchOpen);
  }
  if (settingsBtn) {
    settingsBtn.classList.toggle('active', isSettings);
  }

  if (tabChanged) {
    if (isSettings) {
      telegram.setBackButton(() => switchTab(store.prefs.lastContentTab || 'books'));
    } else {
      telegram.setBackButton(null);
    }
  }

  if (isSettings) {
    renderSettingsView(VIEWS.settings());
  } else {
    renderTypeListView(VIEWS[activeTab](), activeTab, () => switchTab('settings'));
  }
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

  const btnSettings = document.getElementById('btn-settings');
  if (btnSettings) {
    btnSettings.addEventListener('click', () => {
      if (store.prefs.activeTab === 'settings') {
        switchTab(store.prefs.lastContentTab || 'books');
      } else {
        switchTab('settings');
      }
    });
  }

  const viewToggle = document.getElementById('view-toggle');
  if (viewToggle) {
    viewToggle.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-mode]');
      if (!btn) return;
      const nextMode = btn.dataset.viewMode;
      if (nextMode && nextMode !== store.prefs.viewMode) {
        telegram.haptic('selection');
        store.setPref({ viewMode: nextMode });
      }
    });
  }

  const btnSearch = document.getElementById('btn-search-toggle');
  if (btnSearch) {
    btnSearch.addEventListener('click', () => {
      telegram.haptic('selection');
      const next = !store.searchOpen;
      store.setSearchOpen(next);
      if (next) {
        const activeView = VIEWS[store.prefs.activeTab]?.();
        const input = activeView && activeView.querySelector('[data-role="search-input"]');
        if (input) setTimeout(() => input.focus(), 20);
      }
    });
  }

  const fabAdd = document.getElementById('fab-add');
  if (fabAdd) {
    fabAdd.addEventListener('click', () => {
      telegram.haptic('light');
      openTypePickerModal();
    });
  }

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
        showToast('Синхронизировано', 'success');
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
  store.subscribe((scope) => renderActiveView(scope));
  registerServiceWorker();
  await store.bootstrap();
}

main();
