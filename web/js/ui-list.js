import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast } from './modal.js';
import { openItemEditor, openItemDetailModal, openQuickCompleteModal } from './ui-editor.js';
import {
  STATUS_FILTER_ORDER,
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

function getOrCreateImgSlot(imgSlotCache, item, cat, eager) {
  const resolved = resolveCoverUrls(item);
  const coverKey = `${resolved.primary}|${resolved.fallback}|${!resolved.primary ? (item.title + '|' + cat.id) : ''}`;
  let entry = imgSlotCache.get(item.id);
  if (!entry) {
    const el = document.createElement('div');
    el.className = 'cover-img-slot';
    entry = { coverKey: '', el };
    imgSlotCache.set(item.id, entry);
  }
  if (entry.coverKey !== coverKey) {
    entry.el.innerHTML = renderCoverMarkup(item, cat, { eager });
    bindCoverImageFallbacks(entry.el);
    entry.coverKey = coverKey;
  }
  return entry.el;
}

function buildGridOverlayHtml(item, cat, showSubBadge) {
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

function buildGridBodyHtml(item) {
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

function buildListInfoHtml(item, cat, showSubBadge) {
  const normStatus = normalizeStatus(item.status);
  const progText = normStatus === 'in_progress' ? formatProgress(item, cat) : '';
  const pct = getProgressPercent(item);
  const metaParts = [
    showSubBadge ? cat.label : '',
    item.year || '',
    progText
  ].filter(Boolean);

  return `
    <div class="list-title">${escapeHtml(item.title)}</div>
    ${metaParts.length > 0 ? `<div class="list-sub">${escapeHtml(metaParts.join(' · '))}</div>` : ''}
    ${normStatus === 'in_progress' && item.progress_total > 0 ? `
      <div class="progress-track list-progress"><div class="progress-fill" style="width:${pct}%"></div></div>
    ` : ''}
  `;
}

function buildListRightHtml(item) {
  const normStatus = normalizeStatus(item.status);
  let actions = '';
  if (normStatus === 'in_progress') {
    actions = `
      <div class="list-actions-inline">
        <button type="button" class="mini-btn primary list-mini-btn" data-action="plus" data-id="${escapeHtml(item.id)}">+1</button>
        <button type="button" class="mini-btn success list-mini-btn" data-action="complete" data-id="${escapeHtml(item.id)}">✓</button>
      </div>
    `;
  } else if (normStatus === 'planned') {
    actions = `
      <div class="list-actions-inline">
        <button type="button" class="mini-btn list-mini-btn" data-action="start" data-id="${escapeHtml(item.id)}" title="Начать">▶</button>
        <button type="button" class="mini-btn success list-mini-btn" data-action="complete" data-id="${escapeHtml(item.id)}" title="Завершил">✓</button>
      </div>
    `;
  }

  return `
    ${item.rating ? `<span class="rating-chip">★ ${item.rating}</span>` : ''}
    ${actions}
  `;
}

function createOrUpdateItemNode(state, item, showSubBadge, eager, viewMode) {
  const subId = getSubgenreIdForCategory(item.category);
  const cat = getSubgenreMeta(subId);
  const imgSlotEl = getOrCreateImgSlot(state.imgSlotCache, item, cat, eager);

  let card = state.cardCache.get(item.id);
  const needsStructure = !card || card.dataset.viewMode !== viewMode;

  if (needsStructure) {
    card = document.createElement('article');
    card.dataset.openId = item.id;
    card.dataset.viewMode = viewMode;
    if (viewMode === 'grid') {
      card.className = 'poster-card';
      card.innerHTML = `
        <div class="poster-media">
          <div class="poster-overlay-slot"></div>
        </div>
        <div class="poster-body"></div>
      `;
      const media = card.querySelector('.poster-media');
      media.insertBefore(imgSlotEl, media.firstChild);
    } else {
      card.className = 'list-row';
      card.innerHTML = `
        <div class="list-thumb"></div>
        <div class="list-info"></div>
        <div class="list-right"></div>
      `;
      card.querySelector('.list-thumb').appendChild(imgSlotEl);
    }
    state.cardCache.set(item.id, card);
  } else {
    const host = viewMode === 'grid' ? card.querySelector('.poster-media') : card.querySelector('.list-thumb');
    if (host && imgSlotEl.parentNode !== host) {
      host.insertBefore(imgSlotEl, host.firstChild);
    }
  }

  const contentSig = `${showSubBadge ? cat.id : ''}|${item.title}|${item.year || ''}|${item.rating || ''}|${item.status}|${item.progress_current || 0}|${item.progress_total || 0}|${item.progress_unit || ''}`;
  if (card.dataset.contentSig !== contentSig) {
    if (viewMode === 'grid') {
      card.querySelector('.poster-overlay-slot').innerHTML = buildGridOverlayHtml(item, cat, showSubBadge);
      card.querySelector('.poster-body').innerHTML = buildGridBodyHtml(item);
    } else {
      card.querySelector('.list-info').innerHTML = buildListInfoHtml(item, cat, showSubBadge);
      card.querySelector('.list-right').innerHTML = buildListRightHtml(item);
    }
    card.dataset.contentSig = contentSig;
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
      <div class="status-tabs status-tabs-4" data-role="status-tabs">
        ${STATUS_FILTER_ORDER.map((st) => `
          <button type="button" class="status-tab" data-status="${st}">
            <span>${escapeHtml(STATUS_LABELS[st])}</span>
          </button>
        `).join('')}
      </div>
      ${hasSubgenres ? `<div class="chips-row" data-role="subgenre-chips"></div>` : ''}
    </div>
    <div class="status-groups" data-role="groups-wrap">
      ${STATUS_ORDER.map((st) => `
        <div class="status-group hidden" data-group="${st}">
          <div class="status-divider" data-divider="${st}">
            <span class="status-divider-label">${escapeHtml(STATUS_LABELS[st])}</span>
            <span class="status-divider-line" aria-hidden="true"></span>
            <span class="status-divider-count" data-divider-count="${st}">0</span>
          </div>
          <div class="compact-list" data-group-items="${st}"></div>
        </div>
      `).join('')}
    </div>
    <div class="empty-state hidden" data-role="empty"></div>
  `;

  const groups = {};
  for (const st of STATUS_ORDER) {
    groups[st] = {
      root: container.querySelector(`[data-group="${st}"]`),
      divider: container.querySelector(`[data-divider="${st}"]`),
      countEl: container.querySelector(`[data-divider-count="${st}"]`),
      itemsEl: container.querySelector(`[data-group-items="${st}"]`),
      lastOrderKey: ''
    };
  }

  state = {
    typeId,
    hasSubgenres,
    bannerSlot: container.querySelector('[data-role="banner-slot"]'),
    searchBox: container.querySelector('[data-role="search-box"]'),
    searchInput: container.querySelector('[data-role="search-input"]'),
    searchClear: container.querySelector('[data-role="search-clear"]'),
    statusTabs: container.querySelector('[data-role="status-tabs"]'),
    subgenreChips: container.querySelector('[data-role="subgenre-chips"]'),
    groupsWrap: container.querySelector('[data-role="groups-wrap"]'),
    groups,
    empty: container.querySelector('[data-role="empty"]'),
    cardCache: new Map(),
    imgSlotCache: new Map(),
    lastBannerKey: '',
    lastSubchipsKey: ''
  };

  const statusPrefKey = `${typeId}Status`;
  const subPrefKey = `${typeId}Subgenre`;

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
      const rawStatus = store.prefs[statusPrefKey] || 'all';
      const defaultStatus = rawStatus === 'all' ? 'planned' : rawStatus;
      const activeSub = hasSubgenres ? (store.prefs[subPrefKey] || 'all') : 'game';
      const initCat = activeSub !== 'all' ? activeSub : typeMeta.defaultSubgenre;
      openItemEditor(null, defaultStatus, initCat);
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
  const activeStatus = store.prefs[statusPrefKey] || 'all';
  const activeSub = state.hasSubgenres ? (store.prefs[subPrefKey] || 'all') : 'all';
  const viewMode = store.prefs.viewMode === 'grid' ? 'grid' : 'list';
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

  for (const st of STATUS_FILTER_ORDER) {
    const btn = state.statusTabs.querySelector(`[data-status="${st}"]`);
    if (btn) btn.classList.toggle('active', st === activeStatus);
  }

  // 4. Subgenre quick-tap chips (books & videos only)
  const statusPool = activeStatus === 'all'
    ? typeItems
    : typeItems.filter((it) => normalizeStatus(it.status) === activeStatus);

  if (state.hasSubgenres && state.subgenreChips) {
    const subCounts = new Map();
    for (const it of statusPool) {
      const sid = getSubgenreIdForCategory(it.category);
      subCounts.set(sid, (subCounts.get(sid) || 0) + 1);
    }

    const chipsSig = `${activeSub}|${statusPool.length}|` +
      typeMeta.subgenres.map((sid) => `${sid}:${subCounts.get(sid) || 0}`).join(',');

    if (state.lastSubchipsKey !== chipsSig) {
      state.subgenreChips.innerHTML = `
        <button type="button" class="chip ${activeSub === 'all' ? 'active' : ''}" data-sub="all">
          Все${statusPool.length > 0 ? ` <span class="chip-count">${statusPool.length}</span>` : ''}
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

  // 5. Filter by subgenre + search, then partition by status
  const matched = statusPool.filter((it) => {
    if (activeSub !== 'all' && getSubgenreIdForCategory(it.category) !== activeSub) return false;
    return matchesSearch(it, query);
  });

  // Prune deleted items from caches
  const existingIds = new Set(typeItems.map((it) => it.id));
  for (const cachedId of state.cardCache.keys()) {
    if (!existingIds.has(cachedId)) state.cardCache.delete(cachedId);
  }
  for (const cachedId of state.imgSlotCache.keys()) {
    if (!existingIds.has(cachedId)) state.imgSlotCache.delete(cachedId);
  }

  // 6. Render persistent status groups (with horizontal dividers in 'all' mode)
  const isAllMode = activeStatus === 'all';
  const showSubBadge = state.hasSubgenres && activeSub === 'all';

  if (matched.length === 0) {
    state.groupsWrap.classList.add('hidden');
    state.empty.classList.remove('hidden');
    const emptyText = query
      ? 'Ничего не найдено'
      : (isAllMode ? 'Список пока пуст' : `В разделе «${escapeHtml(STATUS_LABELS[activeStatus])}» пока пусто`);
    state.empty.innerHTML = `
      <p>${emptyText}</p>
      ${!query ? `<button type="button" class="btn btn-primary btn-sm" data-role="empty-add">+ Добавить</button>` : ''}
    `;
    return;
  }

  state.empty.classList.add('hidden');
  state.groupsWrap.classList.remove('hidden');

  let eagerRemaining = 8;

  for (const st of STATUS_ORDER) {
    const grp = state.groups[st];
    const shouldConsider = isAllMode || activeStatus === st;
    const grpItems = shouldConsider
      ? sortItemsForStatus(matched.filter((it) => normalizeStatus(it.status) === st), st)
      : [];

    if (grpItems.length === 0) {
      grp.root.classList.add('hidden');
      continue;
    }

    grp.root.classList.remove('hidden');
    grp.divider.classList.toggle('hidden', !isAllMode);
    if (isAllMode) {
      grp.countEl.textContent = String(grpItems.length);
    }

    grp.itemsEl.className = viewMode === 'grid' ? 'poster-grid' : 'compact-list';

    const nextNodes = grpItems.map((item) => {
      const eager = eagerRemaining > 0;
      if (eager) eagerRemaining--;
      return createOrUpdateItemNode(state, item, showSubBadge, eager, viewMode);
    });

    const nextOrderKey = `${viewMode}|` + grpItems.map((it) => it.id).join(',');
    if (grp.lastOrderKey !== nextOrderKey) {
      for (let i = 0; i < nextNodes.length; i++) {
        const node = nextNodes[i];
        const currentAtPos = grp.itemsEl.children[i];
        if (currentAtPos !== node) {
          grp.itemsEl.insertBefore(node, currentAtPos || null);
        }
      }
      while (grp.itemsEl.children.length > nextNodes.length) {
        grp.itemsEl.removeChild(grp.itemsEl.lastChild);
      }
      grp.lastOrderKey = nextOrderKey;
    }
  }
}
