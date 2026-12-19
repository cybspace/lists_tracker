import { store } from './store.js';
import { telegram } from './telegram.js';
import { showToast } from './modal.js';
import { openItemEditor, openItemDetailModal, openQuickCompleteModal } from './ui-editor.js';
import {
  STATUS_LABELS,
  escapeHtml,
  formatDateRu,
  formatProgress,
  getProgressPercent,
  renderCoverMarkup,
  bindCoverImageFallbacks
} from './utils.js';

const PRIORITY_WEIGHT = { high: 3, normal: 2, low: 1 };

function matchesSearch(item, q) {
  if (!q) return true;
  const needle = q.toLowerCase();
  const hay = [
    item.title,
    item.original_title,
    item.creator,
    item.year,
    item.notes,
    Array.isArray(item.tags) ? item.tags.join(' ') : ''
  ].join(' ').toLowerCase();
  return hay.includes(needle);
}

function sortItems(items, sortBy) {
  const arr = items.slice();
  if (sortBy === 'priority') {
    arr.sort((a, b) =>
      (PRIORITY_WEIGHT[b.priority] || 2) - (PRIORITY_WEIGHT[a.priority] || 2) ||
      String(b.added_at || '').localeCompare(String(a.added_at || ''))
    );
  } else if (sortBy === 'added_desc') {
    arr.sort((a, b) => String(b.added_at || '').localeCompare(String(a.added_at || '')));
  } else if (sortBy === 'completed_desc') {
    arr.sort((a, b) =>
      String(b.completed_at || b.updated_at || '').localeCompare(String(a.completed_at || a.updated_at || ''))
    );
  } else if (sortBy === 'rating_desc') {
    arr.sort((a, b) =>
      (Number(b.rating) || 0) - (Number(a.rating) || 0) ||
      String(b.completed_at || '').localeCompare(String(a.completed_at || ''))
    );
  } else if (sortBy === 'year_desc') {
    arr.sort((a, b) => (parseInt(b.year, 10) || 0) - (parseInt(a.year, 10) || 0));
  } else if (sortBy === 'title_asc') {
    arr.sort((a, b) => String(a.title || '').localeCompare(String(b.title || ''), 'ru'));
  }
  return arr;
}

function renderStatusBanner(onGoSettings) {
  if (store.syncStatus === 'auth_error') {
    const uid = store.lastErrorDetails && store.lastErrorDetails.userId;
    return `
      <div class="alert-banner danger">
        <div>
          <strong>Ошибка доступа:</strong> ${escapeHtml(store.lastError || 'Проверь настройки подключения')}
          ${uid ? `<div style="margin-top:4px;font-size:12px;">Твой Telegram ID: <code>${escapeHtml(uid)}</code></div>` : ''}
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-role="go-settings">Настройки</button>
      </div>
    `;
  }
  if (!store.isConfigured()) {
    return `
      <div class="alert-banner warn">
        <div>
          <strong>Локальный режим:</strong> можно добавлять записи уже сейчас, а для синка с Google Sheets и автопоиска обложек подключи GAS.
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-role="go-settings">Подключить</button>
      </div>
    `;
  }
  return '';
}

function renderPosterCard(item, mode) {
  const cat = store.getCategoryById(item.category);
  const progText = formatProgress(item, cat);
  const pct = getProgressPercent(item);
  const isWide = cat.aspect === '16:9';

  const metaBits = [item.year, item.creator, mode === 'consumed' && item.completed_at ? formatDateRu(item.completed_at) : '']
    .filter(Boolean)
    .join(' · ');

  let quickActions = '';
  if (item.status === 'in_progress') {
    quickActions = `
      <div class="poster-actions">
        <button type="button" class="mini-btn primary" data-action="plus" data-id="${escapeHtml(item.id)}">+1</button>
        <button type="button" class="mini-btn success" data-action="complete" data-id="${escapeHtml(item.id)}">✓</button>
      </div>
    `;
  } else if (item.status === 'planned') {
    quickActions = `
      <div class="poster-actions">
        <button type="button" class="mini-btn" data-action="start" data-id="${escapeHtml(item.id)}">▶ Начать</button>
        <button type="button" class="mini-btn success" data-action="complete" data-id="${escapeHtml(item.id)}">✓</button>
      </div>
    `;
  }

  return `
    <article class="poster-card" data-open-id="${escapeHtml(item.id)}">
      <div class="poster-media ${isWide ? 'aspect-wide' : ''}">
        ${renderCoverMarkup(item, cat)}
        <div class="poster-scrim"></div>
        <span class="badge-cat">${escapeHtml(cat.icon)} ${escapeHtml(cat.label)}</span>
        ${item.rating ? `<span class="badge-rating">★ ${item.rating}</span>` : ''}
        ${!item.rating && item.status !== 'completed' && item.priority === 'high' ? `<span class="badge-priority high">Важно</span>` : ''}
        ${!item.rating && item.status !== 'completed' && item.priority === 'low' ? `<span class="badge-priority low">Низк.</span>` : ''}
        ${progText ? `
          <div class="poster-bottom-overlay">
            <span style="font-size:11px;font-weight:700;color:#fff;text-shadow:0 1px 4px rgba(0,0,0,0.8);">${escapeHtml(progText)}</span>
            ${item.progress_total > 0 ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>` : ''}
          </div>
        ` : ''}
      </div>
      <div class="poster-body">
        <h3 class="poster-title">${escapeHtml(item.title)}</h3>
        ${metaBits ? `<div class="poster-meta">${escapeHtml(metaBits)}</div>` : ''}
        ${quickActions}
      </div>
    </article>
  `;
}

function renderListRow(item, mode) {
  const cat = store.getCategoryById(item.category);
  const progText = formatProgress(item, cat);
  const pct = getProgressPercent(item);
  const isWide = cat.aspect === '16:9';
  const subParts = [
    `${cat.icon} ${cat.label}`,
    item.year,
    item.creator,
    progText,
    mode === 'consumed' && item.completed_at ? formatDateRu(item.completed_at) : ''
  ].filter(Boolean);

  let rightActions = '';
  if (item.status === 'in_progress') {
    rightActions = `
      <div class="list-actions-inline">
        <button type="button" class="mini-btn primary" style="flex:none;padding:0 10px;" data-action="plus" data-id="${escapeHtml(item.id)}">+1</button>
        <button type="button" class="mini-btn success" style="flex:none;padding:0 9px;" data-action="complete" data-id="${escapeHtml(item.id)}">✓</button>
      </div>
    `;
  } else if (item.status === 'planned') {
    rightActions = `
      <div class="list-actions-inline">
        <button type="button" class="mini-btn" style="flex:none;padding:0 9px;" data-action="start" data-id="${escapeHtml(item.id)}" title="Начать">▶</button>
        <button type="button" class="mini-btn success" style="flex:none;padding:0 9px;" data-action="complete" data-id="${escapeHtml(item.id)}" title="Отметить потреблённым">✓</button>
      </div>
    `;
  } else {
    rightActions = `<span style="font-size:11px;color:var(--text-muted);">${escapeHtml(STATUS_LABELS[item.status] || '')}</span>`;
  }

  return `
    <article class="list-row" data-open-id="${escapeHtml(item.id)}">
      <div class="list-thumb ${isWide ? 'wide' : ''}">
        ${renderCoverMarkup(item, cat)}
      </div>
      <div class="list-info">
        <div class="list-title-line">
          <span class="list-title">${escapeHtml(item.title)}</span>
          ${item.status !== 'completed' && item.priority === 'high' ? `<span class="list-priority-dot" title="Высокий приоритет"></span>` : ''}
        </div>
        <div class="list-sub">${escapeHtml(subParts.join(' · '))}</div>
        ${item.status === 'in_progress' && item.progress_total > 0 ? `
          <div class="progress-track" style="max-width:200px;margin-top:2px;"><div class="progress-fill" style="width:${pct}%"></div></div>
        ` : ''}
        ${Array.isArray(item.tags) && item.tags.length > 0 ? `
          <div class="list-tags">
            ${item.tags.slice(0, 4).map((t) => `<span class="tag-pill" data-filter-tag="${escapeHtml(t)}">#${escapeHtml(t)}</span>`).join('')}
          </div>
        ` : ''}
      </div>
      <div class="list-right">
        ${item.rating ? `<span class="rating-chip">★ ${item.rating}/10</span>` : ''}
        ${rightActions}
      </div>
    </article>
  `;
}

function renderItemsCollection(items, mode) {
  if (store.prefs.viewMode === 'list') {
    return `<div class="compact-list">${items.map((it) => renderListRow(it, mode)).join('')}</div>`;
  }
  return `<div class="poster-grid">${items.map((it) => renderPosterCard(it, mode)).join('')}</div>`;
}

export function renderListView(container, mode, onGoSettings) {
  if (!container) return;
  const isPlanned = mode === 'planned';
  const catPrefKey = isPlanned ? 'plannedCategory' : 'consumedCategory';
  const sortPrefKey = isPlanned ? 'plannedSort' : 'consumedSort';
  const statusPrefKey = isPlanned ? 'plannedStatusFilter' : 'consumedStatusFilter';

  const activeCategory = store.prefs[catPrefKey] || 'all';
  const activeSort = store.prefs[sortPrefKey] || (isPlanned ? 'priority' : 'completed_desc');
  const activeStatusFilter = store.prefs[statusPrefKey] || (isPlanned ? 'all' : 'completed');
  const selectedTag = store.prefs.selectedTag || '';
  const query = store.searchQuery || '';

  // Pool of items belonging to this tab
  const tabPool = store.items.filter((it) => {
    if (isPlanned) {
      if (activeStatusFilter === 'in_progress') return it.status === 'in_progress';
      if (activeStatusFilter === 'planned') return it.status === 'planned';
      return it.status === 'planned' || it.status === 'in_progress';
    }
    if (activeStatusFilter === 'all') {
      return it.status === 'completed' || it.status === 'on_hold' || it.status === 'dropped';
    }
    return it.status === activeStatusFilter;
  });

  // Category counts based on current tabPool
  const catCounts = new Map();
  for (const it of tabPool) {
    catCounts.set(it.category, (catCounts.get(it.category) || 0) + 1);
  }

  const filtered = sortItems(
    tabPool.filter((it) => {
      if (activeCategory !== 'all' && it.category !== activeCategory) return false;
      if (selectedTag && (!Array.isArray(it.tags) || !it.tags.includes(selectedTag))) return false;
      return matchesSearch(it, query);
    }),
    activeSort
  );

  // Remember focus if search input was active
  const hadSearchFocus = document.activeElement &&
    document.activeElement.dataset &&
    document.activeElement.dataset.role === `search-${mode}`;
  const selStart = hadSearchFocus ? document.activeElement.selectionStart : null;

  let contentHtml = '';
  if (filtered.length === 0) {
    contentHtml = `
      <div class="empty-state">
        <div class="empty-icon">${isPlanned ? '🎬' : '🏆'}</div>
        <h3>${tabPool.length === 0
          ? (isPlanned ? 'Список планов пока пуст' : 'Пока нет завершённого контента')
          : 'Ничего не найдено'}</h3>
        <p>${tabPool.length === 0
          ? 'Нажми «+ Добавить», введи название фильма, книги, игры или вставь ссылку — обложка подтянется сама.'
          : 'Попробуй сбросить фильтры или изменить поисковый запрос.'}</p>
        <button type="button" class="btn btn-primary" data-role="empty-add">+ Добавить контент</button>
      </div>
    `;
  } else if (isPlanned && activeStatusFilter === 'all') {
    const inProgress = filtered.filter((it) => it.status === 'in_progress');
    const planned = filtered.filter((it) => it.status === 'planned');
    contentHtml = `
      ${inProgress.length > 0 ? `
        <div class="section-heading">
          <h2>🔥 Сейчас в процессе</h2>
          <span>${inProgress.length}</span>
        </div>
        ${renderItemsCollection(inProgress, mode)}
      ` : ''}
      ${planned.length > 0 ? `
        <div class="section-heading">
          <h2>📌 Запланировано</h2>
          <span>${planned.length}</span>
        </div>
        ${renderItemsCollection(planned, mode)}
      ` : ''}
    `;
  } else {
    contentHtml = `
      <div class="section-heading">
        <h2>${isPlanned ? 'Список' : (STATUS_LABELS[activeStatusFilter] || 'Все записи')}</h2>
        <span>${filtered.length}</span>
      </div>
      ${renderItemsCollection(filtered, mode)}
    `;
  }

  container.innerHTML = `
    ${renderStatusBanner(onGoSettings)}

    <div class="toolbar">
      <div class="search-row">
        <div class="search-input-wrap">
          <span class="search-icon">🔍</span>
          <input
            type="search"
            class="search-input"
            data-role="search-${mode}"
            value="${escapeHtml(query)}"
            placeholder="Поиск по названию, автору, тегу..."
          />
          ${query ? `<button type="button" class="search-clear" data-role="clear-search">✕</button>` : ''}
        </div>
        ${isPlanned ? `<button type="button" class="icon-btn accent" data-role="btn-random" title="Случайный выбор">🎲</button>` : ''}
      </div>

      <div class="chips-row" data-role="cat-filter">
        <button type="button" class="chip ${activeCategory === 'all' ? 'active' : ''}" data-cat="all">
          Все <span class="chip-count">${tabPool.length}</span>
        </button>
        ${store.categories.map((c) => {
          const cnt = catCounts.get(c.id) || 0;
          return `
            <button type="button" class="chip ${activeCategory === c.id ? 'active' : ''}" data-cat="${escapeHtml(c.id)}">
              <span>${escapeHtml(c.icon)}</span>
              <span>${escapeHtml(c.label)}</span>
              ${cnt > 0 ? `<span class="chip-count">${cnt}</span>` : ''}
            </button>
          `;
        }).join('')}
      </div>

      <div class="subfilter-row">
        <div class="segmented" data-role="status-filter">
          ${isPlanned ? `
            <button type="button" class="seg-btn ${activeStatusFilter === 'all' ? 'active' : ''}" data-st="all">Все</button>
            <button type="button" class="seg-btn ${activeStatusFilter === 'in_progress' ? 'active' : ''}" data-st="in_progress">В процессе</button>
            <button type="button" class="seg-btn ${activeStatusFilter === 'planned' ? 'active' : ''}" data-st="planned">В плане</button>
          ` : `
            <button type="button" class="seg-btn ${activeStatusFilter === 'completed' ? 'active' : ''}" data-st="completed">Потреблено</button>
            <button type="button" class="seg-btn ${activeStatusFilter === 'on_hold' ? 'active' : ''}" data-st="on_hold">Отложено</button>
            <button type="button" class="seg-btn ${activeStatusFilter === 'dropped' ? 'active' : ''}" data-st="dropped">Брошено</button>
            <button type="button" class="seg-btn ${activeStatusFilter === 'all' ? 'active' : ''}" data-st="all">Все</button>
          `}
        </div>

        <div class="subfilter-right">
          <select class="sort-select" data-role="sort-select" aria-label="Сортировка">
            ${isPlanned ? `
              <option value="priority" ${activeSort === 'priority' ? 'selected' : ''}>По приоритету</option>
              <option value="added_desc" ${activeSort === 'added_desc' ? 'selected' : ''}>Сначала новые</option>
              <option value="title_asc" ${activeSort === 'title_asc' ? 'selected' : ''}>По алфавиту</option>
              <option value="year_desc" ${activeSort === 'year_desc' ? 'selected' : ''}>По году выхода</option>
            ` : `
              <option value="completed_desc" ${activeSort === 'completed_desc' ? 'selected' : ''}>Недавние</option>
              <option value="rating_desc" ${activeSort === 'rating_desc' ? 'selected' : ''}>По оценке ↓</option>
              <option value="title_asc" ${activeSort === 'title_asc' ? 'selected' : ''}>По алфавиту</option>
              <option value="year_desc" ${activeSort === 'year_desc' ? 'selected' : ''}>По году выхода</option>
            `}
          </select>
          <div class="view-toggle" data-role="view-mode-switch" role="group" aria-label="Режим отображения">
            <button type="button" class="view-toggle-btn ${store.prefs.viewMode === 'grid' ? 'active' : ''}" data-view-mode="grid" title="Отображение плиткой">⊞ Плитка</button>
            <button type="button" class="view-toggle-btn ${store.prefs.viewMode === 'list' ? 'active' : ''}" data-view-mode="list" title="Отображение списком">☰ Список</button>
          </div>
        </div>
      </div>

      ${selectedTag ? `
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="chip active" style="padding:4px 10px;font-size:12px;">
            #${escapeHtml(selectedTag)}
            <button type="button" data-role="clear-tag" style="margin-left:4px;color:#fff;font-weight:700;">✕</button>
          </span>
        </div>
      ` : ''}
    </div>

    ${contentHtml}
  `;

  bindCoverImageFallbacks(container);

  // Restore search focus cleanly
  const searchInput = container.querySelector(`[data-role="search-${mode}"]`);
  if (hadSearchFocus && searchInput) {
    searchInput.focus();
    if (selStart !== null) {
      try { searchInput.setSelectionRange(selStart, selStart); } catch (e) {}
    }
  }

  // Bind controls
  const goSettingsBtn = container.querySelector('[data-role="go-settings"]');
  if (goSettingsBtn) goSettingsBtn.addEventListener('click', () => onGoSettings());

  if (searchInput) {
    searchInput.addEventListener('input', (e) => store.setSearchQuery(e.target.value));
  }

  const clearSearchBtn = container.querySelector('[data-role="clear-search"]');
  if (clearSearchBtn) {
    clearSearchBtn.addEventListener('click', () => store.setSearchQuery(''));
  }

  const clearTagBtn = container.querySelector('[data-role="clear-tag"]');
  if (clearTagBtn) {
    clearTagBtn.addEventListener('click', () => store.setPref({ selectedTag: '' }));
  }

  const viewSwitch = container.querySelector('[data-role="view-mode-switch"]');
  if (viewSwitch) {
    viewSwitch.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-view-mode]');
      if (!btn) return;
      const nextMode = btn.dataset.viewMode;
      if (nextMode && nextMode !== store.prefs.viewMode) {
        telegram.haptic('selection');
        store.setPref({ viewMode: nextMode });
      }
    });
  }

  const randBtn = container.querySelector('[data-role="btn-random"]');
  if (randBtn) {
    randBtn.addEventListener('click', () => {
      if (filtered.length === 0) {
        showToast('Нет записей для выбора', 'info');
        return;
      }
      const pick = filtered[Math.floor(Math.random() * filtered.length)];
      telegram.haptic('medium');
      showToast(`🎲 Выпало: ${pick.title}`, 'info');
      openItemDetailModal(pick);
    });
  }

  container.querySelector('[data-role="cat-filter"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    telegram.haptic('selection');
    store.setPref({ [catPrefKey]: btn.dataset.cat });
  });

  container.querySelector('[data-role="status-filter"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-st]');
    if (!btn) return;
    telegram.haptic('selection');
    store.setPref({ [statusPrefKey]: btn.dataset.st });
  });

  container.querySelector('[data-role="sort-select"]').addEventListener('change', (e) => {
    store.setPref({ [sortPrefKey]: e.target.value });
  });

  const emptyAddBtn = container.querySelector('[data-role="empty-add"]');
  if (emptyAddBtn) {
    emptyAddBtn.addEventListener('click', () => {
      openItemEditor(null, isPlanned ? 'planned' : 'completed', activeCategory);
    });
  }

  // Delegated card / action clicks
  container.onclick = (e) => {
    const tagBtn = e.target.closest('[data-filter-tag]');
    if (tagBtn) {
      e.stopPropagation();
      telegram.haptic('selection');
      store.setPref({ selectedTag: tagBtn.dataset.filterTag });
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
        showToast(`Начато: ${item.title}`, 'info');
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
  };
}
