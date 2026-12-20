import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast } from './modal.js';
import { openItemEditor, openItemDetailModal, openQuickCompleteModal } from './ui-editor.js';
import {
  STATUS_ORDER,
  STATUS_LABELS,
  getContentType,
  getSubgenreMeta,
  getSubgenreIdForCategory,
  getContentTypeForCategory,
  normalizeStatus,
  resolveCoverUrls,
  escapeHtml,
  formatProgress,
  getProgressPercent,
  renderCoverMarkup,
  bindCoverImageFallbacks
} from './utils.js';

// Per-tab persistent DOM state to guarantee cover <img> nodes are never needlessly recreated
const tabStateMap = new WeakMap();

function matchesSearch(item, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  const hay = [item.title, item.original_title, item.creator, item.year, item.notes]
    .join(' ')
    .toLowerCase();
  return hay.includes(needle);
}

function sortItemsForStatus(items, status) {
  const arr = items.slice();
  if (status === 'in_progress') {
    arr.sort((a, b) =>
      String(b.updated_at || b.started_at || b.added_at || '')
        .localeCompare(String(a.updated_at || a.started_at || a.added_at || ''))
    );
  } else if (status === 'completed') {
    arr.sort((a, b) =>
      String(b.completed_at || b.updated_at || '')
        .localeCompare(String(a.completed_at || a.updated_at || ''))
    );
  } else {
    arr.sort((a, b) =>
      String(b.added_at || b.updated_at || '')
        .localeCompare(String(a.added_at || a.updated_at || ''))
    );
  }
  return arr;
}

function renderBannerHtml() {
  if (store.syncStatus === 'auth_error') {
    const uid = store.lastErrorDetails && store.lastErrorDetails.userId;
    return `
      <div class="alert-banner danger">
        <div>
          <strong>Ошибка доступа:</strong> ${escapeHtml(store.lastError || 'Проверь настройки')}
          ${uid ? `<div style="margin-top:4px;font-size:12px;">Telegram ID: <code>${escapeHtml(uid)}</code></div>` : ''}
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-role="go-settings">Настройки</button>
      </div>
    `;
  }
  if (!store.isConfigured()) {
    return `
      <div class="alert-banner warn">
        <div><strong>Локальный режим:</strong> подключи Google Apps Script в настройках для синка и обложек.</div>
        <button type="button" class="btn btn-secondary btn-sm" data-role="go-settings">Подключить</button>
      </div>
    `;
  }
  return '';
}

function buildOverlayHtml(item, cat, showSubBadge) {
  const normStatus = normalizeStatus(item.status);
  const progText = normStatus === 'in_progress' ? formatProgress(item, cat) : '';
  const pct = getProgressPercent(item);
  return `
    <div class="poster-scrim"></div>
    ${showSubBadge ? `<span class="badge-sub">${escapeHtml(cat.label)}</span>` : ''}
    ${item.rating ? `<span class="badge-rating">★ ${item.rating}</span>` : ''}
    ${progText ? `
      <div class="poster-bottom-overlay">
        <span class="poster-progress-text">${escapeHtml(progText)}</span>
        ${item.progress_total > 0 ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>` : ''}
      </div>
    ` : ''}
  `;
}

function buildBodyHtml(item) {
  const normStatus = normalizeStatus(item.status);
  let actions = '';
  if (normStatus === 'in_progress') {
    actions = `
      <div class="poster-actions">
        <button type="button" class="mini-btn primary" data-action="plus" data-id="${escapeHtml(item.id)}">+1</button>
        <button type="button" class="mini-btn success" data-action="complete" data-id="${escapeHtml(item.id)}">✓</button>
      </div>
    `;
  } else if (normStatus === 'planned') {
    actions = `
      <div class="poster-actions">
        <button type="button" class="mini-btn" data-action="start" data-id="${escapeHtml(item.id)}">▶ Начать</button>
        <button type="button" class="mini-btn success" data-action="complete" data-id="${escapeHtml(item.id)}">✓</button>
      </div>
    `;
  }

  return `
    <h3 class="poster-title">${escapeHtml(item.title)}</h3>
    ${actions}
  `;
}

function createOrUpdateCard(cardCache, item, showSubBadge, eager) {
  const subId = getSubgenreIdForCategory(item.category);
  const cat = getSubgenreMeta(subId);
  const resolved = resolveCoverUrls(item);
  const coverKey = `${resolved.primary}|${resolved.fallback}|${!resolved.primary ? (item.title + '|' + cat.id) : ''}`;
  const overlaySig = `${showSubBadge ? cat.id : ''}|${item.rating || ''}|${item.status}|${item.progress_current || 0}|${item.progress_total || 0}|${item.progress_unit || ''}`;
  const bodySig = `${item.title}|${item.status}`;

  let card = cardCache.get(item.id);
  if (!card) {
    card = document.createElement('article');
    card.className = 'poster-card';
    card.dataset.openId = item.id;
    card.innerHTML = `
      <div class="poster-media">
        <div class="poster-img-slot" style="width:100%;height:100%;"></div>
        <div class="poster-overlay-slot"></div>
      </div>
      <div class="poster-body"></div>
    `;
    cardCache.set(item.id, card);
  }

  // Only touch <img> DOM when cover URL or drive_file_id actually changed!
  if (card.dataset.coverKey !== coverKey) {
    const imgSlot = card.querySelector('.poster-img-slot');
    imgSlot.innerHTML = renderCoverMarkup(item, cat, { eager });
    bindCoverImageFallbacks(imgSlot);
    card.dataset.coverKey = coverKey;
  }

  if (card.dataset.overlaySig !== overlaySig) {
    card.querySelector('.poster-overlay-slot').innerHTML = buildOverlayHtml(item, cat, showSubBadge);
    card.dataset.overlaySig = overlaySig;
  }

  if (card.dataset.bodySig !== bodySig) {
    card.querySelector('.poster-body').innerHTML = buildBodyHtml(item);
    card.dataset.bodySig = bodySig;
  }

  return card;
}

function ensureTabShell(container, typeId, onGoSettings) {
  let state = tabStateMap.get(container);
  if (state) return state;

  const typeMeta = getContentType(typeId);
  const hasSubgenres = typeMeta.subgenres.length > 0;

  container.innerHTML = `
    <div data-role="banner-slot"></div>
    <div class="filters-bar">
      <div class="search-box hidden" data-role="search-box">
        <input type="search" class="search-input" data-role="search-input" placeholder="Поиск..." />
        <button type="button" class="search-clear hidden" data-role="search-clear" aria-label="Очистить">✕</button>
      </div>
      <div class="status-tabs" data-role="status-tabs">
        ${STATUS_ORDER.map((st) => `
          <button type="button" class="status-tab" data-status="${st}">
            <span>${escapeHtml(STATUS_LABELS[st])}</span>
            <span class="status-count" data-status-count="${st}">0</span>
          </button>
        `).join('')}
      </div>
      ${hasSubgenres ? `<div class="chips-row" data-role="subgenre-chips"></div>` : ''}
    </div>
    <div class="poster-grid" data-role="grid"></div>
    <div class="empty-state hidden" data-role="empty"></div>
  `;

  state = {
    typeId,
    hasSubgenres,
    bannerSlot: container.querySelector('[data-role="banner-slot"]'),
    searchBox: container.querySelector('[data-role="search-box"]'),
    searchInput: container.querySelector('[data-role="search-input"]'),
    searchClear: container.querySelector('[data-role="search-clear"]'),
    statusTabs: container.querySelector('[data-role="status-tabs"]'),
    subgenreChips: container.querySelector('[data-role="subgenre-chips"]'),
    grid: container.querySelector('[data-role="grid"]'),
    empty: container.querySelector('[data-role="empty"]'),
    cardCache: new Map(),
    lastBannerKey: '',
    lastSubchipsKey: '',
    lastGridOrderKey: ''
  };

  const statusPrefKey = `${typeId}Status`;
  const subPrefKey = `${typeId}Subgenre`;

  // Bind shell events ONCE
  state.searchInput.addEventListener('input', (e) => {
    store.setSearchQuery(e.target.value);
  });

  state.searchClear.addEventListener('click', () => {
    store.setSearchQuery('');
    state.searchInput.focus();
  });

  state.statusTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-status]');
    if (!btn) return;
    telegram.haptic('selection');
    store.setPref({ [statusPrefKey]: btn.dataset.status });
  });

  if (state.subgenreChips) {
    state.subgenreChips.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-sub]');
      if (!btn) return;
      telegram.haptic('selection');
      const clicked = btn.dataset.sub;
      const current = store.prefs[subPrefKey] || 'all';
      const next = clicked === current && clicked !== 'all' ? 'all' : clicked;
      store.setPref({ [subPrefKey]: next });
    });
  }

  container.addEventListener('click', (e) => {
    const goSettings = e.target.closest('[data-role="go-settings"]');
    if (goSettings) {
      onGoSettings();
      return;
    }

    const emptyAdd = e.target.closest('[data-role="empty-add"]');
    if (emptyAdd) {
      telegram.haptic('light');
      const activeStatus = store.prefs[statusPrefKey] || 'in_progress';
      const activeSub = hasSubgenres ? (store.prefs[subPrefKey] || 'all') : 'game';
      const initCat = activeSub !== 'all' ? activeSub : typeMeta.defaultSubgenre;
      openItemEditor(null, activeStatus, initCat);
      return;
    }

    const actBtn = e.target.closest('[data-action]');
    if (actBtn) {
      e.stopPropagation();
      const item = store.items.find((x) => x.id === actBtn.dataset.id);
      if (!item) return;
      const act = actBtn.dataset.action;
      if (act === 'plus') {
        const nextCur = Number(item.progress_current || 0) + 1;
        const tot = Number(item.progress_total || 0);
        const updated = store.upsertItem({
          ...item,
          status: 'in_progress',
          progress_current: tot > 0 ? Math.min(nextCur, tot) : nextCur
        });
        telegram.haptic('selection');
        if (tot > 0 && updated.progress_current >= tot) {
          openQuickCompleteModal(updated);
        }
      } else if (act === 'start') {
        store.upsertItem({ ...item, status: 'in_progress' });
        telegram.haptic('light');
        showToast(`В процессе: ${item.title}`, 'info');
      } else if (act === 'complete') {
        openQuickCompleteModal(item);
      }
      return;
    }

    const card = e.target.closest('[data-open-id]');
    if (card) {
      const item = store.items.find((x) => x.id === card.dataset.openId);
      if (item) openItemDetailModal(item);
    }
  });

  tabStateMap.set(container, state);
  return state;
}

export function renderTypeListView(container, typeId, onGoSettings) {
  if (!container) return;
  const state = ensureTabShell(container, typeId, onGoSettings);
  const typeMeta = getContentType(typeId);

  const statusPrefKey = `${typeId}Status`;
  const subPrefKey = `${typeId}Subgenre`;
  const activeStatus = store.prefs[statusPrefKey] || 'in_progress';
  const activeSub = state.hasSubgenres ? (store.prefs[subPrefKey] || 'all') : 'all';
  const query = store.searchOpen ? (store.searchQuery || '') : '';

  // 1. Update status banner only if changed
  const bannerKey = `${store.syncStatus === 'auth_error' ? store.lastError : ''}|${store.isConfigured()}`;
  if (state.lastBannerKey !== bannerKey) {
    state.bannerSlot.innerHTML = renderBannerHtml();
    state.lastBannerKey = bannerKey;
  }

  // 2. Search box visibility & sync value without losing focus
  state.searchBox.classList.toggle('hidden', !store.searchOpen);
  if (state.searchInput.value !== store.searchQuery) {
    state.searchInput.value = store.searchQuery;
  }
  state.searchClear.classList.toggle('hidden', !store.searchQuery);

  // 3. Collect all items belonging to this content type
  const typeItems = store.items.filter((it) => getContentTypeForCategory(it.category) === typeId);

  // Status counts (respecting active subgenre filter so numbers match the tab)
  const statusCounts = { in_progress: 0, planned: 0, completed: 0 };
  for (const it of typeItems) {
    if (activeSub !== 'all' && getSubgenreIdForCategory(it.category) !== activeSub) continue;
    const st = normalizeStatus(it.status);
    statusCounts[st]++;
  }

  for (const st of STATUS_ORDER) {
    const btn = state.statusTabs.querySelector(`[data-status="${st}"]`);
    if (btn) btn.classList.toggle('active', st === activeStatus);
    const cntEl = state.statusTabs.querySelector(`[data-status-count="${st}"]`);
    if (cntEl) cntEl.textContent = statusCounts[st] > 0 ? String(statusCounts[st]) : '';
  }

  // 4. Subgenre quick-tap chips (books & videos only)
  const statusItems = typeItems.filter((it) => normalizeStatus(it.status) === activeStatus);

  if (state.hasSubgenres && state.subgenreChips) {
    const subCounts = new Map();
    for (const it of statusItems) {
      const sid = getSubgenreIdForCategory(it.category);
      subCounts.set(sid, (subCounts.get(sid) || 0) + 1);
    }

    const chipsSig = `${activeSub}|${statusItems.length}|` +
      typeMeta.subgenres.map((sid) => `${sid}:${subCounts.get(sid) || 0}`).join(',');

    if (state.lastSubchipsKey !== chipsSig) {
      state.subgenreChips.innerHTML = `
        <button type="button" class="chip ${activeSub === 'all' ? 'active' : ''}" data-sub="all">
          Все${statusItems.length > 0 ? ` <span class="chip-count">${statusItems.length}</span>` : ''}
        </button>
        ${typeMeta.subgenres.map((sid) => {
          const meta = getSubgenreMeta(sid);
          const cnt = subCounts.get(sid) || 0;
          return `
            <button type="button" class="chip ${activeSub === sid ? 'active' : ''}" data-sub="${escapeHtml(sid)}">
              ${escapeHtml(meta.plural || meta.label)}${cnt > 0 ? ` <span class="chip-count">${cnt}</span>` : ''}
            </button>
          `;
        }).join('')}
      `;
      state.lastSubchipsKey = chipsSig;
    }
  }

  // 5. Filter + sort visible items
  const filtered = sortItemsForStatus(
    statusItems.filter((it) => {
      if (activeSub !== 'all' && getSubgenreIdForCategory(it.category) !== activeSub) return false;
      return matchesSearch(it, query);
    }),
    activeStatus
  );

  // Prune deleted items from cardCache
  const existingIds = new Set(typeItems.map((it) => it.id));
  for (const cachedId of state.cardCache.keys()) {
    if (!existingIds.has(cachedId)) {
      state.cardCache.delete(cachedId);
    }
  }

  // 6. Reconcile grid DOM without recreating existing <img> nodes
  if (filtered.length === 0) {
    if (state.grid.childNodes.length > 0) {
      state.grid.textContent = '';
      state.lastGridOrderKey = '';
    }
    state.grid.classList.add('hidden');
    state.empty.classList.remove('hidden');
    state.empty.innerHTML = `
      <p>${query ? 'Ничего не найдено' : `В разделе «${escapeHtml(STATUS_LABELS[activeStatus])}» пока пусто`}</p>
      ${!query ? `<button type="button" class="btn btn-primary btn-sm" data-role="empty-add">+ Добавить</button>` : ''}
    `;
    return;
  }

  state.empty.classList.add('hidden');
  state.grid.classList.remove('hidden');

  const showSubBadge = state.hasSubgenres && activeSub === 'all';
  const nextNodes = filtered.map((item, idx) =>
    createOrUpdateCard(state.cardCache, item, showSubBadge, idx < 6)
  );

  const nextOrderKey = filtered.map((it) => it.id).join(',');
  if (state.lastGridOrderKey !== nextOrderKey) {
    // Reorder / attach existing nodes cleanly without innerHTML wipe
    for (let i = 0; i < nextNodes.length; i++) {
      const node = nextNodes[i];
      const currentAtPos = state.grid.children[i];
      if (currentAtPos !== node) {
        state.grid.insertBefore(node, currentAtPos || null);
      }
    }
    while (state.grid.children.length > nextNodes.length) {
      state.grid.removeChild(state.grid.lastChild);
    }
    state.lastGridOrderKey = nextOrderKey;
  }
}
