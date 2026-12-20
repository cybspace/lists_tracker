import { store } from './store.js';
import { telegram } from './telegram.js';
import { openModal, closeModal, showToast, confirmAction } from './modal.js';
import {
  TYPE_ICONS_SVG,
  STATUS_ORDER,
  STATUS_LABELS,
  UNIT_LABELS,
  getContentType,
  getSubgenreMeta,
  getSubgenreIdForCategory,
  getContentTypeForCategory,
  normalizeStatus,
  escapeHtml,
  generateId,
  todayDateMoscow,
  formatDateRu,
  formatProgress,
  getProgressPercent,
  looksLikeUrl,
  detectCategoryFromUrl,
  isDriveUrl,
  renderCoverMarkup,
  renderPlaceholderMarkup,
  bindCoverImageFallbacks,
  compressImageToWebP,
  debounce
} from './utils.js';

/**
 * Step 1 of creation flow: pick one of the 3 content types (Книги, Игры, Видео).
 */
export function openTypePickerModal() {
  const order = Array.isArray(store.prefs.tabOrder) ? store.prefs.tabOrder : ['books', 'games', 'videos'];
  const orderedTypes = order.map((id) => getContentType(id));
  const html = `
    <div class="type-picker-grid" data-role="type-picker">
      ${orderedTypes.map((t) => `
        <button type="button" class="type-pick-card" data-pick-type="${escapeHtml(t.id)}">
          <span class="type-pick-icon">${TYPE_ICONS_SVG[t.id] || ''}</span>
          <span class="type-pick-info">
            <span class="type-pick-title">${escapeHtml(t.label)}</span>
            <span class="type-pick-hint">${escapeHtml(t.hint)}</span>
          </span>
        </button>
      `).join('')}
    </div>
  `;

  const body = openModal({ title: 'Что добавить?', content: html });
  if (!body) return;

  body.querySelector('[data-role="type-picker"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pick-type]');
    if (!btn) return;
    telegram.haptic('selection');
    const typeId = btn.dataset.pickType;
    const typeMeta = getContentType(typeId);
    const statusPrefKey = `${typeId}Status`;
    const subPrefKey = `${typeId}Subgenre`;
    const rawStatus = store.prefs[statusPrefKey] || 'all';
    const defaultStatus = rawStatus === 'all' ? 'planned' : rawStatus;
    const curSub = store.prefs[subPrefKey] || 'all';
    const initCat = typeMeta.subgenres.length > 0 && curSub !== 'all'
      ? curSub
      : typeMeta.defaultSubgenre;

    openItemEditor(null, defaultStatus, initCat);
  });
}

export function openItemEditor(existingItem = null, defaultStatus = 'planned', defaultCategory = 'book') {
  const isEdit = Boolean(existingItem);
  const draftId = isEdit ? existingItem.id : generateId();
  const initialCategory = isEdit
    ? getSubgenreIdForCategory(existingItem.category)
    : getSubgenreIdForCategory(defaultCategory || 'book');
  const initialCatObj = getSubgenreMeta(initialCategory);
  const typeId = getContentTypeForCategory(initialCategory);
  const typeMeta = getContentType(typeId);
  const hasSubgenres = typeMeta.subgenres.length > 0;
  const initialStatus = isEdit ? normalizeStatus(existingItem.status) : normalizeStatus(defaultStatus);

  const formState = {
    id: draftId,
    title: isEdit ? existingItem.title : '',
    original_title: isEdit ? existingItem.original_title : '',
    category: initialCategory,
    status: initialStatus,
    cover_url: isEdit ? existingItem.cover_url : '',
    drive_file_id: isEdit ? existingItem.drive_file_id : '',
    source_url: isEdit ? existingItem.source_url : '',
    creator: isEdit ? existingItem.creator : '',
    year: isEdit ? existingItem.year : '',
    rating: isEdit ? existingItem.rating : null,
    progress_current: isEdit ? existingItem.progress_current : 0,
    progress_total: isEdit ? existingItem.progress_total : 0,
    progress_unit: isEdit ? (existingItem.progress_unit || initialCatObj.unit) : initialCatObj.unit,
    notes: isEdit ? existingItem.notes : '',
    completed_at: isEdit ? existingItem.completed_at : (initialStatus === 'completed' ? todayDateMoscow() : ''),
    manualCoverTouched: isEdit && Boolean(existingItem.cover_url),
    candidates: []
  };

  let searchAbort = null;

  const modalTitle = isEdit
    ? 'Редактировать'
    : (typeId === 'games' ? 'Новая игра' : (typeId === 'books' ? 'Новая книга' : 'Новое видео'));

  const html = `
    <form class="form-stack" data-role="editor-form">
      ${hasSubgenres ? `
        <div class="field">
          <label>Поджанр</label>
          <div class="chips-row" data-role="sub-chips">
            ${typeMeta.subgenres.map((sid) => {
              const sub = getSubgenreMeta(sid);
              return `
                <button type="button" class="chip ${sid === formState.category ? 'active' : ''}" data-cat="${escapeHtml(sid)}">
                  ${escapeHtml(sub.label)}
                </button>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <div class="field">
        <label>Название или ссылка</label>
        <div class="search-row">
          <input class="input" type="text" name="title" value="${escapeHtml(formState.title)}" placeholder="Введите название или URL..." autocomplete="off" required />
          <button type="button" class="icon-btn accent" data-role="btn-search-cover" title="Найти обложку">🔍</button>
        </div>
        <div class="duplicate-warn hidden" data-role="dup-warn"></div>
      </div>

      <div class="field">
        <label>Обложка</label>
        <div class="cover-editor-box">
          <div class="cover-preview-wrap" data-role="cover-preview"></div>
          <div class="cover-controls">
            <div class="cover-actions-row">
              <button type="button" class="btn btn-secondary btn-sm" data-role="btn-search-cover-2">Найти</button>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                Своя
                <input type="file" accept="image/*" class="hidden" data-role="file-cover" />
              </label>
              <button type="button" class="btn btn-secondary btn-sm" data-role="btn-clear-cover" title="Очистить">✕</button>
            </div>
            <div class="cover-status-text" data-role="cover-status">
              ${formState.cover_url
                ? (isDriveUrl(formState.cover_url) ? 'Сохранено на Google Диске' : 'Скопируется на Google Диск при сохранении')
                : 'Подтянется автоматически по названию'}
            </div>
          </div>
        </div>
        <div class="cover-candidates hidden" data-role="candidates"></div>
      </div>

      <div class="field">
        <label>Статус</label>
        <div class="status-tabs" data-role="status-picker">
          ${STATUS_ORDER.map((st) => `
            <button type="button" class="status-tab ${formState.status === st ? 'active' : ''}" data-st="${st}">
              ${escapeHtml(STATUS_LABELS[st])}
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field">
        <label>Оценка (1–10)</label>
        <div class="rating-bar" data-role="rating-bar">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `
            <button type="button" class="rating-num-btn ${formState.rating === n ? 'active' : ''}" data-rating="${n}">${n}</button>
          `).join('')}
        </div>
      </div>

      <div class="grid-3">
        <div class="field">
          <label>Прогресс</label>
          <input class="input" type="number" min="0" step="1" name="progress_current" value="${escapeHtml(formState.progress_current)}" />
        </div>
        <div class="field">
          <label>Всего</label>
          <input class="input" type="number" min="0" step="1" name="progress_total" value="${escapeHtml(formState.progress_total)}" />
        </div>
        <div class="field">
          <label>Ед.</label>
          <select class="select" name="progress_unit">
            ${Object.entries(UNIT_LABELS).map(([k, v]) => `
              <option value="${k}" ${formState.progress_unit === k ? 'selected' : ''}>${escapeHtml(v)}</option>
            `).join('')}
          </select>
        </div>
      </div>

      <div class="field">
        <label>Заметка</label>
        <textarea class="textarea" name="notes" placeholder="Короткий отзыв или заметка...">${escapeHtml(formState.notes)}</textarea>
      </div>

      <details class="extra-details">
        <summary>Дополнительно</summary>
        <div class="form-stack">
          <div class="grid-2">
            <div class="field">
              <label>Автор / студия</label>
              <input class="input" type="text" name="creator" value="${escapeHtml(formState.creator)}" placeholder="Опционально" />
            </div>
            <div class="field">
              <label>Год</label>
              <input class="input" type="text" name="year" value="${escapeHtml(formState.year)}" placeholder="2025" maxlength="12" />
            </div>
          </div>
          <div class="grid-2">
            <div class="field">
              <label>Оригинальное название</label>
              <input class="input" type="text" name="original_title" value="${escapeHtml(formState.original_title)}" />
            </div>
            <div class="field">
              <label>Дата завершения</label>
              <input class="input" type="date" name="completed_at" value="${escapeHtml((formState.completed_at || '').slice(0, 10))}" />
            </div>
          </div>
          <div class="field">
            <label>Ссылка на источник</label>
            <input class="input" type="url" name="source_url" value="${escapeHtml(formState.source_url)}" placeholder="https://..." />
          </div>
          <div class="field">
            <label>Прямой URL обложки</label>
            <input class="input" type="url" name="cover_url" value="${escapeHtml(formState.cover_url)}" placeholder="https://..." />
          </div>
        </div>
      </details>

      <div class="modal-footer-actions">
        ${isEdit ? `<button type="button" class="btn btn-danger" data-role="btn-delete">Удалить</button>` : ''}
        <button type="submit" class="btn btn-primary" style="flex:1;">${isEdit ? 'Сохранить' : 'Добавить'}</button>
      </div>
    </form>
  `;

  const body = openModal({
    title: modalTitle,
    content: html,
    onClose: () => {
      if (searchAbort) searchAbort.abort();
    }
  });
  if (!body) return;

  const form = body.querySelector('[data-role="editor-form"]');
  const titleInput = form.querySelector('input[name="title"]');
  const coverUrlInput = form.querySelector('input[name="cover_url"]');
  const unitSelect = form.querySelector('select[name="progress_unit"]');
  const completedInput = form.querySelector('input[name="completed_at"]');
  const previewWrap = form.querySelector('[data-role="cover-preview"]');
  const coverStatusEl = form.querySelector('[data-role="cover-status"]');
  const candidatesEl = form.querySelector('[data-role="candidates"]');
  const dupWarnEl = form.querySelector('[data-role="dup-warn"]');

  function renderPreview() {
    const cat = getSubgenreMeta(formState.category);
    if (formState.cover_url || formState.drive_file_id) {
      previewWrap.innerHTML = `
        ${renderCoverMarkup({
          title: titleInput.value || formState.title,
          cover_url: formState.cover_url,
          drive_file_id: formState.drive_file_id
        }, cat, { eager: true })}
        ${isDriveUrl(formState.cover_url) ? '<span class="cover-drive-badge">Drive</span>' : ''}
      `;
      bindCoverImageFallbacks(previewWrap);
    } else {
      previewWrap.innerHTML = renderPlaceholderMarkup(titleInput.value || cat.label, cat);
    }
  }

  function updateDuplicateWarning() {
    const dup = store.findDuplicate(titleInput.value, isEdit ? existingItem.id : '');
    if (dup) {
      const stLabel = STATUS_LABELS[normalizeStatus(dup.status)] || dup.status;
      dupWarnEl.textContent = `Уже есть в списке: «${dup.title}» (${stLabel})`;
      dupWarnEl.classList.remove('hidden');
    } else {
      dupWarnEl.classList.add('hidden');
    }
  }

  function selectSubgenre(catId) {
    if (hasSubgenres && !typeMeta.subgenres.includes(catId)) return;
    formState.category = catId;
    const cat = getSubgenreMeta(catId);
    form.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cat === catId);
    });
    if (!isEdit && cat && cat.unit) {
      unitSelect.value = cat.unit;
    }
    renderPreview();
  }

  function applyCandidate(cand, fillTitleIfUrl = false) {
    if (!cand) return;
    formState.cover_url = cand.coverUrl || '';
    formState.drive_file_id = '';
    coverUrlInput.value = formState.cover_url;
    coverStatusEl.textContent = formState.cover_url
      ? `Выбрано (${cand.provider || 'Интернет'}) — сохранится на Google Диск`
      : 'Обложка не найдена';

    if (fillTitleIfUrl && cand.title) {
      titleInput.value = cand.title;
      updateDuplicateWarning();
    }
    if (cand.category && hasSubgenres && typeMeta.subgenres.includes(cand.category)) {
      selectSubgenre(cand.category);
    }

    const origInput = form.querySelector('input[name="original_title"]');
    const yearInput = form.querySelector('input[name="year"]');
    const creatorInput = form.querySelector('input[name="creator"]');
    const sourceInput = form.querySelector('input[name="source_url"]');
    const totalInput = form.querySelector('input[name="progress_total"]');

    if (cand.originalTitle && !origInput.value) origInput.value = cand.originalTitle;
    if (cand.year && !yearInput.value) yearInput.value = cand.year;
    if (cand.creator && !creatorInput.value) creatorInput.value = cand.creator;
    if (cand.sourceUrl && !sourceInput.value) sourceInput.value = cand.sourceUrl;
    if (cand.totalUnits > 0 && (!totalInput.value || Number(totalInput.value) === 0)) {
      totalInput.value = String(cand.totalUnits);
    }

    renderPreview();
    renderCandidates();
  }

  function renderCandidates() {
    if (!formState.candidates || formState.candidates.length === 0) {
      candidatesEl.classList.add('hidden');
      candidatesEl.innerHTML = '';
      return;
    }
    candidatesEl.classList.remove('hidden');
    candidatesEl.innerHTML = formState.candidates.map((c, idx) => {
      const selected = c.coverUrl === formState.cover_url;
      return `
        <button type="button" class="candidate-card ${selected ? 'selected' : ''}" data-cand-idx="${idx}">
          <img
            src="${escapeHtml(c.coverUrl)}"
            alt="${escapeHtml(c.title)}"
            loading="lazy"
            referrerpolicy="no-referrer"
            data-fallback="${escapeHtml(c.fallbackCoverUrl || '')}"
            data-cover-img="1"
          />
          <span class="candidate-caption">${escapeHtml(c.title)}${c.year ? ` (${escapeHtml(c.year)})` : ''}</span>
        </button>
      `;
    }).join('');
    bindCoverImageFallbacks(candidatesEl);
  }

  async function runCoverSearch({ explicit = false } = {}) {
    const q = titleInput.value.trim();
    if (q.length < 2) {
      if (explicit) showToast('Введи хотя бы 2 символа', 'info');
      return;
    }
    if (!store.isConfigured()) {
      coverStatusEl.textContent = 'Подключи GAS в настройках для автопоиска';
      return;
    }
    if (!navigator.onLine) {
      coverStatusEl.textContent = 'Офлайн: обложку можно добавить позже';
      return;
    }

    if (searchAbort) searchAbort.abort();
    searchAbort = new AbortController();

    const isUrlQuery = looksLikeUrl(q);
    if (isUrlQuery && hasSubgenres) {
      const detected = detectCategoryFromUrl(q);
      if (typeMeta.subgenres.includes(detected)) selectSubgenre(detected);
    }

    coverStatusEl.textContent = isUrlQuery ? 'Загружаю по ссылке…' : 'Ищу обложку…';

    try {
      const res = await store.searchMedia(q, formState.category, searchAbort.signal);
      const list = (res && Array.isArray(res.results)) ? res.results : [];
      formState.candidates = list;
      if (list.length === 0) {
        coverStatusEl.textContent = 'Ничего не найдено';
        renderCandidates();
        return;
      }

      if (!formState.manualCoverTouched || explicit || isUrlQuery) {
        applyCandidate(list[0], isUrlQuery);
      } else {
        coverStatusEl.textContent = `Найдено: ${list.length}`;
        renderCandidates();
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      coverStatusEl.textContent = 'Ошибка поиска: ' + ((err && err.message) || 'сеть');
    }
  }

  const debouncedSearch = debounce(() => {
    if (!formState.manualCoverTouched || !formState.cover_url) {
      runCoverSearch({ explicit: false });
    }
  }, 550);

  // Bindings
  const subChipsEl = form.querySelector('[data-role="sub-chips"]');
  if (subChipsEl) {
    subChipsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-cat]');
      if (!btn) return;
      telegram.haptic('selection');
      selectSubgenre(btn.dataset.cat);
      if (titleInput.value.trim().length >= 2 && !formState.manualCoverTouched) {
        runCoverSearch({ explicit: false });
      }
    });
  }

  form.querySelector('[data-role="status-picker"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-st]');
    if (!btn) return;
    telegram.haptic('selection');
    formState.status = btn.dataset.st;
    form.querySelectorAll('[data-st]').forEach((b) => {
      b.classList.toggle('active', b.dataset.st === formState.status);
    });
    if (formState.status === 'completed' && !completedInput.value) {
      completedInput.value = todayDateMoscow();
    }
  });

  titleInput.addEventListener('input', () => {
    updateDuplicateWarning();
    renderPreview();
    debouncedSearch();
  });

  form.querySelector('[data-role="btn-search-cover"]').addEventListener('click', () => runCoverSearch({ explicit: true }));
  form.querySelector('[data-role="btn-search-cover-2"]').addEventListener('click', () => runCoverSearch({ explicit: true }));

  candidatesEl.addEventListener('click', (e) => {
    const card = e.target.closest('[data-cand-idx]');
    if (!card) return;
    const cand = formState.candidates[Number(card.dataset.candIdx)];
    if (!cand) return;
    telegram.haptic('selection');
    formState.manualCoverTouched = true;
    applyCandidate(cand, false);
  });

  coverUrlInput.addEventListener('input', () => {
    formState.manualCoverTouched = true;
    formState.cover_url = coverUrlInput.value.trim();
    formState.drive_file_id = '';
    coverStatusEl.textContent = formState.cover_url
      ? (isDriveUrl(formState.cover_url) ? 'Сохранено на Google Диске' : 'Скопируется на Google Диск при сохранении')
      : 'Обложка не указана';
    renderPreview();
  });

  form.querySelector('[data-role="btn-clear-cover"]').addEventListener('click', () => {
    formState.manualCoverTouched = true;
    formState.cover_url = '';
    formState.drive_file_id = '';
    coverUrlInput.value = '';
    coverStatusEl.textContent = 'Обложка очищена';
    renderPreview();
    renderCandidates();
  });

  form.querySelector('[data-role="file-cover"]').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!store.isConfigured() || !navigator.onLine) {
      showToast('Загрузка обложки требует подключения', 'error');
      return;
    }
    coverStatusEl.textContent = 'Сжимаю и загружаю на Google Диск…';
    try {
      const compressed = await compressImageToWebP(file, 400, 600, 0.8);
      const uploaded = await store.uploadCover({
        base64: compressed.base64,
        mimeType: compressed.mimeType,
        itemId: draftId
      });
      formState.manualCoverTouched = true;
      formState.cover_url = uploaded.coverUrl;
      formState.drive_file_id = uploaded.driveFileId;
      coverUrlInput.value = uploaded.coverUrl;
      const kb = Math.max(1, Math.round(compressed.sizeBytes / 1024));
      coverStatusEl.textContent = `Загружено на Drive (~${kb} КБ)`;
      renderPreview();
      telegram.haptic('success');
    } catch (err) {
      coverStatusEl.textContent = 'Ошибка загрузки';
      showToast((err && err.message) || 'Не удалось загрузить', 'error');
    }
  });

  form.querySelector('[data-role="rating-bar"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rating]');
    if (!btn) return;
    const val = Number(btn.dataset.rating);
    formState.rating = formState.rating === val ? null : val;
    telegram.haptic('selection');
    form.querySelectorAll('[data-rating]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.rating) === formState.rating);
    });
  });

  const deleteBtn = form.querySelector('[data-role="btn-delete"]');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const ok = await confirmAction(`Удалить «${existingItem.title}»?`);
      if (!ok) return;
      store.deleteItem(existingItem.id);
      telegram.haptic('warning');
      showToast('Удалено', 'info');
      closeModal();
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = titleInput.value.trim();
    if (!title) {
      showToast('Укажи название', 'error');
      return;
    }

    const fd = new FormData(form);
    const status = formState.status;
    const progCur = Number(fd.get('progress_current')) || 0;
    const progTot = Number(fd.get('progress_total')) || 0;

    store.upsertItem({
      id: draftId,
      title,
      original_title: String(fd.get('original_title') || '').trim(),
      category: formState.category,
      status,
      cover_url: String(fd.get('cover_url') || '').trim(),
      drive_file_id: formState.drive_file_id,
      source_url: String(fd.get('source_url') || '').trim(),
      creator: String(fd.get('creator') || '').trim(),
      year: String(fd.get('year') || '').trim(),
      rating: formState.rating,
      progress_current: status === 'completed' && progTot > 0 && progCur < progTot ? progTot : progCur,
      progress_total: progTot,
      progress_unit: String(fd.get('progress_unit') || unitSelect.value),
      notes: String(fd.get('notes') || ''),
      completed_at: status === 'completed'
        ? (String(fd.get('completed_at') || '').trim() || todayDateMoscow())
        : String(fd.get('completed_at') || '').trim()
    });

    // Switch to the item's tab & status if adding new so user sees it immediately
    if (!isEdit) {
      const targetType = getContentTypeForCategory(formState.category);
      const targetMeta = getContentType(targetType);
      const curStatusFilter = store.prefs[`${targetType}Status`] || 'all';
      const prefPatch = {
        activeTab: targetType
      };
      if (curStatusFilter !== 'all' && curStatusFilter !== status) {
        prefPatch[`${targetType}Status`] = status;
      }
      if (targetMeta.subgenres.length > 0) {
        const curSub = store.prefs[`${targetType}Subgenre`] || 'all';
        if (curSub !== 'all' && curSub !== formState.category) {
          prefPatch[`${targetType}Subgenre`] = 'all';
        }
      }
      store.setPref(prefPatch);
    }

    telegram.haptic('success');
    showToast(isEdit ? 'Сохранено' : 'Добавлено', 'success');
    closeModal();
  });

  renderPreview();
  updateDuplicateWarning();
  if (!isEdit) {
    setTimeout(() => titleInput.focus(), 60);
  }
}

export function openQuickCompleteModal(item) {
  let chosenRating = item.rating || null;
  const html = `
    <form class="form-stack" data-role="complete-form">
      <div style="font-size:14px;color:var(--text-secondary);">
        <strong style="color:var(--text-primary);">${escapeHtml(item.title)}</strong>
      </div>
      <div class="field">
        <label>Оценка (1–10)</label>
        <div class="rating-bar" data-role="qc-rating">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => `
            <button type="button" class="rating-num-btn ${chosenRating === n ? 'active' : ''}" data-rating="${n}">${n}</button>
          `).join('')}
        </div>
      </div>
      <div class="field">
        <label>Заметка</label>
        <textarea class="textarea" name="notes" placeholder="Впечатления...">${escapeHtml(item.notes || '')}</textarea>
      </div>
      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary" data-role="qc-cancel">Отмена</button>
        <button type="submit" class="btn btn-primary" style="flex:1;">Завершить ✓</button>
      </div>
    </form>
  `;

  const body = openModal({ title: 'Завершить', content: html });
  if (!body) return;
  const form = body.querySelector('[data-role="complete-form"]');

  form.querySelector('[data-role="qc-rating"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rating]');
    if (!btn) return;
    const val = Number(btn.dataset.rating);
    chosenRating = chosenRating === val ? null : val;
    telegram.haptic('selection');
    form.querySelectorAll('[data-rating]').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.rating) === chosenRating);
    });
  });

  form.querySelector('[data-role="qc-cancel"]').addEventListener('click', () => closeModal());

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const total = Number(item.progress_total || 0);
    store.upsertItem({
      ...item,
      status: 'completed',
      rating: chosenRating,
      progress_current: total > 0 ? total : item.progress_current,
      completed_at: todayDateMoscow(),
      notes: String(fd.get('notes') || '')
    });
    telegram.haptic('success');
    showToast('Завершено', 'success');
    closeModal();
  });
}

export function openItemDetailModal(item) {
  const subId = getSubgenreIdForCategory(item.category);
  const cat = getSubgenreMeta(subId);
  const normStatus = normalizeStatus(item.status);
  const progressText = formatProgress(item, cat);
  const pct = getProgressPercent(item);
  const inDrive = isDriveUrl(item.cover_url) || Boolean(item.drive_file_id);

  const metaParts = [cat.label, STATUS_LABELS[normStatus], item.year || '', item.creator || ''].filter(Boolean);

  const html = `
    <div class="form-stack" data-role="detail-root">
      <div class="detail-hero">
        <div class="detail-cover">
          ${renderCoverMarkup(item, cat, { eager: true })}
        </div>
        <div class="detail-meta">
          <h3 class="detail-title">${escapeHtml(item.title)}</h3>
          ${item.original_title ? `<div class="detail-orig">${escapeHtml(item.original_title)}</div>` : ''}
          <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(metaParts.join(' · '))}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px;">
            ${item.rating ? `<span class="rating-chip">★ ${item.rating}/10</span>` : ''}
            ${item.completed_at && normStatus === 'completed' ? `<span class="pill-muted">${escapeHtml(formatDateRu(item.completed_at))}</span>` : ''}
          </div>
          ${item.source_url ? `<a href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener noreferrer" style="font-size:12.5px;">Открыть источник ↗</a>` : ''}
        </div>
      </div>

      ${progressText ? `
        <div class="card" style="margin:0;padding:10px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <span style="font-size:13px;font-weight:600;">${escapeHtml(progressText)}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-role="detail-plus-one">+1</button>
          </div>
          ${item.progress_total > 0 ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>` : ''}
        </div>
      ` : ''}

      ${item.notes ? `<div class="detail-notes">${escapeHtml(item.notes)}</div>` : ''}

      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${normStatus !== 'in_progress' ? `
          <button type="button" class="btn btn-secondary btn-sm" data-role="detail-start">▶ В процессе</button>
        ` : ''}
        ${normStatus !== 'planned' ? `
          <button type="button" class="btn btn-secondary btn-sm" data-role="detail-plan">В планах</button>
        ` : ''}
        ${normStatus !== 'completed' ? `
          <button type="button" class="btn btn-primary btn-sm" data-role="detail-complete">✓ Завершил</button>
        ` : ''}
        ${item.cover_url && !inDrive && store.isConfigured() ? `
          <button type="button" class="btn btn-secondary btn-sm" data-role="detail-archive-cover">В Drive</button>
        ` : ''}
      </div>

      <div class="modal-footer-actions">
        <button type="button" class="btn btn-danger" data-role="detail-delete">Удалить</button>
        <button type="button" class="btn btn-primary" style="flex:1;" data-role="detail-edit">Изменить</button>
      </div>
    </div>
  `;

  const body = openModal({ title: cat.label, content: html });
  if (!body) return;
  bindCoverImageFallbacks(body);

  const plusBtn = body.querySelector('[data-role="detail-plus-one"]');
  if (plusBtn) {
    plusBtn.addEventListener('click', () => {
      const nextCur = Number(item.progress_current || 0) + 1;
      const tot = Number(item.progress_total || 0);
      const updated = store.upsertItem({
        ...item,
        status: normStatus === 'planned' ? 'in_progress' : item.status,
        progress_current: tot > 0 ? Math.min(nextCur, tot) : nextCur
      });
      telegram.haptic('selection');
      if (tot > 0 && updated.progress_current >= tot && normalizeStatus(updated.status) !== 'completed') {
        openQuickCompleteModal(updated);
      } else {
        openItemDetailModal(updated);
      }
    });
  }

  const startBtn = body.querySelector('[data-role="detail-start"]');
  if (startBtn) {
    startBtn.addEventListener('click', () => {
      const updated = store.upsertItem({ ...item, status: 'in_progress' });
      telegram.haptic('light');
      openItemDetailModal(updated);
    });
  }

  const planBtn = body.querySelector('[data-role="detail-plan"]');
  if (planBtn) {
    planBtn.addEventListener('click', () => {
      const updated = store.upsertItem({ ...item, status: 'planned' });
      telegram.haptic('light');
      openItemDetailModal(updated);
    });
  }

  const compBtn = body.querySelector('[data-role="detail-complete"]');
  if (compBtn) {
    compBtn.addEventListener('click', () => openQuickCompleteModal(item));
  }

  const archBtn = body.querySelector('[data-role="detail-archive-cover"]');
  if (archBtn) {
    archBtn.addEventListener('click', async () => {
      archBtn.disabled = true;
      archBtn.textContent = 'Сохраняю…';
      try {
        const res = await store.archiveCover({ url: item.cover_url, itemId: item.id });
        const updated = store.upsertItem({
          ...item,
          cover_url: res.coverUrl,
          drive_file_id: res.driveFileId
        });
        telegram.haptic('success');
        showToast('Обложка в Drive', 'success');
        openItemDetailModal(updated);
      } catch (err) {
        archBtn.disabled = false;
        archBtn.textContent = 'В Drive';
        showToast((err && err.message) || 'Ошибка', 'error');
      }
    });
  }

  body.querySelector('[data-role="detail-edit"]').addEventListener('click', () => {
    openItemEditor(item);
  });

  body.querySelector('[data-role="detail-delete"]').addEventListener('click', async () => {
    const ok = await confirmAction(`Удалить «${item.title}»?`);
    if (!ok) return;
    store.deleteItem(item.id);
    telegram.haptic('warning');
    showToast('Удалено', 'info');
    closeModal();
  });
}
