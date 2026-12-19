import { store } from './store.js';
import { telegram } from './telegram.js';
import { openModal, closeModal, showToast, confirmAction } from './modal.js';
import {
  STATUS_LABELS,
  PRIORITY_LABELS,
  UNIT_LABELS,
  escapeHtml,
  generateId,
  parseTagsInput,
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

export function openItemEditor(existingItem = null, defaultStatus = 'planned', defaultCategory = '') {
  const isEdit = Boolean(existingItem);
  const draftId = isEdit ? existingItem.id : generateId();
  const initialCategory = isEdit
    ? existingItem.category
    : (defaultCategory && defaultCategory !== 'all' ? defaultCategory : (store.categories[0]?.id || 'movie'));
  const initialCatObj = store.getCategoryById(initialCategory);

  const formState = {
    id: draftId,
    title: isEdit ? existingItem.title : '',
    original_title: isEdit ? existingItem.original_title : '',
    category: initialCategory,
    status: isEdit ? existingItem.status : defaultStatus,
    cover_url: isEdit ? existingItem.cover_url : '',
    drive_file_id: isEdit ? existingItem.drive_file_id : '',
    source_url: isEdit ? existingItem.source_url : '',
    creator: isEdit ? existingItem.creator : '',
    year: isEdit ? existingItem.year : '',
    rating: isEdit ? existingItem.rating : null,
    priority: isEdit ? existingItem.priority : 'normal',
    progress_current: isEdit ? existingItem.progress_current : 0,
    progress_total: isEdit ? existingItem.progress_total : 0,
    progress_unit: isEdit ? (existingItem.progress_unit || initialCatObj.unit) : initialCatObj.unit,
    tags: isEdit && Array.isArray(existingItem.tags) ? existingItem.tags.join(', ') : '',
    notes: isEdit ? existingItem.notes : '',
    reconsume_count: isEdit ? existingItem.reconsume_count : 0,
    completed_at: isEdit ? existingItem.completed_at : (defaultStatus === 'completed' ? todayDateMoscow() : ''),
    manualCoverTouched: isEdit && Boolean(existingItem.cover_url),
    candidates: []
  };

  let searchAbort = null;
  const popularTags = store.getAllTags().slice(0, 8);

  const html = `
    <form class="form-stack" data-role="editor-form">
      <div class="field">
        <label>Категория</label>
        <div class="chips-row" data-role="cat-chips">
          ${store.categories.map((c) => `
            <button type="button" class="chip ${c.id === formState.category ? 'active' : ''}" data-cat="${escapeHtml(c.id)}">
              <span>${escapeHtml(c.icon)}</span>
              <span>${escapeHtml(c.label)}</span>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="field">
        <label>Название или ссылка (YouTube, Steam, Кинопоиск...)</label>
        <div class="search-row">
          <input class="input" type="text" name="title" value="${escapeHtml(formState.title)}" placeholder="Например: Дюна, Ведьмак 3 или ссылка..." autocomplete="off" required />
          <button type="button" class="icon-btn accent" data-role="btn-search-cover" title="Найти обложку в интернете">🔍</button>
        </div>
        <div class="duplicate-warn hidden" data-role="dup-warn"></div>
      </div>

      <div class="field">
        <label>Обложка (автопоиск + вечное хранение в Google Drive)</label>
        <div class="cover-editor-box">
          <div class="cover-preview-wrap" data-role="cover-preview"></div>
          <div class="cover-controls">
            <div class="cover-actions-row">
              <button type="button" class="btn btn-secondary btn-sm" data-role="btn-search-cover-2">🔍 Найти</button>
              <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
                📷 Своя
                <input type="file" accept="image/*" class="hidden" data-role="file-cover" />
              </label>
              <button type="button" class="btn btn-secondary btn-sm" data-role="btn-clear-cover">✕</button>
            </div>
            <input class="input" type="url" name="cover_url" value="${escapeHtml(formState.cover_url)}" placeholder="Прямой URL картинки (опционально)" />
            <div class="cover-status-text" data-role="cover-status">
              ${formState.cover_url
                ? (isDriveUrl(formState.cover_url) ? '☁️ Сохранено на Google Диске' : '🌐 При сохранении скопируется на Google Диск')
                : 'Введи название — обложка подтянется автоматически'}
            </div>
          </div>
        </div>
        <div class="cover-candidates hidden" data-role="candidates"></div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Статус</label>
          <select class="select" name="status">
            ${Object.entries(STATUS_LABELS).map(([k, v]) => `
              <option value="${k}" ${formState.status === k ? 'selected' : ''}>${escapeHtml(v)}</option>
            `).join('')}
          </select>
        </div>
        <div class="field">
          <label>Приоритет (для плана)</label>
          <select class="select" name="priority">
            ${Object.entries(PRIORITY_LABELS).map(([k, v]) => `
              <option value="${k}" ${formState.priority === k ? 'selected' : ''}>${escapeHtml(v)}</option>
            `).join('')}
          </select>
        </div>
      </div>

      <div class="field">
        <label>Оценка (1–10) <span style="color:var(--text-muted);font-weight:400;">— нажми повторно, чтобы снять</span></label>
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
          <label>Единица</label>
          <select class="select" name="progress_unit">
            ${Object.entries(UNIT_LABELS).map(([k, v]) => `
              <option value="${k}" ${formState.progress_unit === k ? 'selected' : ''}>${escapeHtml(v)}</option>
            `).join('')}
          </select>
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Автор / Режиссёр / Студия</label>
          <input class="input" type="text" name="creator" value="${escapeHtml(formState.creator)}" placeholder="Опционально" />
        </div>
        <div class="field">
          <label>Год выхода</label>
          <input class="input" type="text" name="year" value="${escapeHtml(formState.year)}" placeholder="2024" maxlength="12" />
        </div>
      </div>

      <div class="grid-2">
        <div class="field">
          <label>Дата завершения</label>
          <input class="input" type="date" name="completed_at" value="${escapeHtml((formState.completed_at || '').slice(0, 10))}" />
        </div>
        <div class="field">
          <label>Повторов (пересмотрено)</label>
          <input class="input" type="number" min="0" max="99" name="reconsume_count" value="${escapeHtml(formState.reconsume_count)}" />
        </div>
      </div>

      <div class="field">
        <label>Теги (через запятую)</label>
        <input class="input" type="text" name="tags" value="${escapeHtml(formState.tags)}" placeholder="кооп, классика, sci-fi" />
        ${popularTags.length > 0 ? `
          <div class="chips-row" data-role="quick-tags">
            ${popularTags.map((t) => `
              <button type="button" class="tag-pill" data-add-tag="${escapeHtml(t.tag)}">#${escapeHtml(t.tag)}</button>
            `).join('')}
          </div>
        ` : ''}
      </div>

      <div class="field">
        <label>Оригинальное название</label>
        <input class="input" type="text" name="original_title" value="${escapeHtml(formState.original_title)}" placeholder="Опционально" />
      </div>

      <div class="field">
        <label>Ссылка на источник</label>
        <input class="input" type="url" name="source_url" value="${escapeHtml(formState.source_url)}" placeholder="https://..." />
      </div>

      <div class="field">
        <label>Заметка / отзыв</label>
        <textarea class="textarea" name="notes" placeholder="Впечатления, кто посоветовал, на чём остановился...">${escapeHtml(formState.notes)}</textarea>
      </div>

      <div class="modal-footer-actions">
        ${isEdit ? `<button type="button" class="btn btn-danger" data-role="btn-delete">Удалить</button>` : ''}
        <button type="submit" class="btn btn-primary" style="flex:1;">${isEdit ? 'Сохранить' : 'Добавить в список'}</button>
      </div>
    </form>
  `;

  const body = openModal({
    title: isEdit ? 'Редактировать запись' : 'Новый контент',
    content: html,
    onClose: () => {
      if (searchAbort) searchAbort.abort();
    }
  });
  if (!body) return;

  const form = body.querySelector('[data-role="editor-form"]');
  const titleInput = form.querySelector('input[name="title"]');
  const coverUrlInput = form.querySelector('input[name="cover_url"]');
  const statusSelect = form.querySelector('select[name="status"]');
  const unitSelect = form.querySelector('select[name="progress_unit"]');
  const completedInput = form.querySelector('input[name="completed_at"]');
  const previewWrap = form.querySelector('[data-role="cover-preview"]');
  const coverStatusEl = form.querySelector('[data-role="cover-status"]');
  const candidatesEl = form.querySelector('[data-role="candidates"]');
  const dupWarnEl = form.querySelector('[data-role="dup-warn"]');

  function renderPreview() {
    const cat = store.getCategoryById(formState.category);
    if (formState.cover_url) {
      previewWrap.innerHTML = `
        ${renderCoverMarkup({
          title: titleInput.value || formState.title,
          cover_url: formState.cover_url,
          drive_file_id: formState.drive_file_id
        }, cat)}
        ${isDriveUrl(formState.cover_url) ? '<span class="cover-drive-badge">☁️ Drive</span>' : ''}
      `;
      bindCoverImageFallbacks(previewWrap);
    } else {
      previewWrap.innerHTML = renderPlaceholderMarkup(titleInput.value || 'Обложка', cat);
    }
  }

  function updateDuplicateWarning() {
    const dup = store.findDuplicate(titleInput.value, isEdit ? existingItem.id : '');
    if (dup) {
      const statusText = STATUS_LABELS[dup.status] || dup.status;
      const ratingText = dup.rating ? ` · ★ ${dup.rating}/10` : '';
      dupWarnEl.textContent = `⚠️ Похоже, «${dup.title}» уже есть в списке (${statusText}${ratingText})`;
      dupWarnEl.classList.remove('hidden');
    } else {
      dupWarnEl.classList.add('hidden');
    }
  }

  function applyCandidate(cand, fillTitleIfUrl = false) {
    if (!cand) return;
    formState.cover_url = cand.coverUrl || '';
    formState.drive_file_id = '';
    coverUrlInput.value = formState.cover_url;
    coverStatusEl.textContent = formState.cover_url
      ? `Выбрано (${cand.provider || 'Интернет'}) — при сохранении скопируется на Google Диск`
      : 'Обложка не найдена';

    if (fillTitleIfUrl && cand.title) {
      titleInput.value = cand.title;
      updateDuplicateWarning();
    }
    if (cand.category && store.categories.some((c) => c.id === cand.category)) {
      selectCategory(cand.category);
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

  function selectCategory(catId) {
    formState.category = catId;
    const cat = store.getCategoryById(catId);
    form.querySelectorAll('[data-cat]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cat === catId);
    });
    if (!isEdit && cat && cat.unit) {
      unitSelect.value = cat.unit;
    }
    renderPreview();
  }

  async function runCoverSearch({ explicit = false } = {}) {
    const q = titleInput.value.trim();
    if (q.length < 2) {
      if (explicit) showToast('Введи хотя бы 2 символа названия', 'info');
      return;
    }
    if (!store.isConfigured()) {
      coverStatusEl.textContent = 'Подключи Google Apps Script в «Настройках» для автопоиска обложек';
      return;
    }
    if (!navigator.onLine) {
      coverStatusEl.textContent = 'Офлайн: обложку можно подобрать позже или вставить URL';
      return;
    }

    if (searchAbort) searchAbort.abort();
    searchAbort = new AbortController();

    const isUrlQuery = looksLikeUrl(q);
    if (isUrlQuery) {
      const detected = detectCategoryFromUrl(q);
      if (detected && detected !== 'other') selectCategory(detected);
    }

    coverStatusEl.textContent = isUrlQuery ? '⏳ Загружаю данные по ссылке...' : '⏳ Ищу обложку в интернете...';

    try {
      const res = await store.searchMedia(q, formState.category, searchAbort.signal);
      const list = (res && Array.isArray(res.results)) ? res.results : [];
      formState.candidates = list;
      if (list.length === 0) {
        coverStatusEl.textContent = 'Ничего не нашлось. Попробуй другое название или загрузи свою картинку.';
        renderCandidates();
        return;
      }

      // Automatically apply the first result if user hasn't picked/uploaded a custom cover yet (or clicked Search explicitly)
      if (!formState.manualCoverTouched || explicit || isUrlQuery) {
        applyCandidate(list[0], isUrlQuery);
      } else {
        coverStatusEl.textContent = `Найдено вариантов: ${list.length}`;
        renderCandidates();
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
      coverStatusEl.textContent = 'Не удалось выполнить поиск: ' + ((err && err.message) || 'ошибка сети');
    }
  }

  const debouncedSearch = debounce(() => {
    if (!formState.manualCoverTouched || !formState.cover_url) {
      runCoverSearch({ explicit: false });
    }
  }, 550);

  // Event bindings
  form.querySelector('[data-role="cat-chips"]').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    telegram.haptic('selection');
    selectCategory(btn.dataset.cat);
    if (titleInput.value.trim().length >= 2 && !formState.manualCoverTouched) {
      runCoverSearch({ explicit: false });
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
    const idx = Number(card.dataset.candIdx);
    const cand = formState.candidates[idx];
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
      ? (isDriveUrl(formState.cover_url) ? '☁️ Сохранено на Google Диске' : '🌐 При сохранении скопируется на Google Диск')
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

  // Upload custom cover -> WebP 400x600 -> Google Drive
  form.querySelector('[data-role="file-cover"]').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!store.isConfigured() || !navigator.onLine) {
      showToast('Загрузка файла на Google Диск требует подключения к серверу', 'error');
      return;
    }
    coverStatusEl.textContent = '⏳ Сжимаю в WebP (400×600) и загружаю на Google Диск...';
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
      coverStatusEl.textContent = `☁️ Загружено на Google Диск (${compressed.width}×${compressed.height}, ~${kb} КБ)`;
      renderPreview();
      telegram.haptic('success');
    } catch (err) {
      coverStatusEl.textContent = 'Ошибка загрузки: ' + ((err && err.message) || 'попробуй ещё раз');
      showToast(err.message || 'Не удалось загрузить обложку', 'error');
    }
  });

  // Rating 1-10 toggle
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

  // Quick tags
  const quickTagsEl = form.querySelector('[data-role="quick-tags"]');
  if (quickTagsEl) {
    quickTagsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add-tag]');
      if (!btn) return;
      const tag = btn.dataset.addTag;
      const tagsInput = form.querySelector('input[name="tags"]');
      const current = parseTagsInput(tagsInput.value);
      if (!current.some((t) => t.toLowerCase() === tag.toLowerCase())) {
        current.push(tag);
        tagsInput.value = current.join(', ');
      }
      telegram.haptic('selection');
    });
  }

  statusSelect.addEventListener('change', () => {
    if (statusSelect.value === 'completed' && !completedInput.value) {
      completedInput.value = todayDateMoscow();
    }
  });

  const deleteBtn = form.querySelector('[data-role="btn-delete"]');
  if (deleteBtn) {
    deleteBtn.addEventListener('click', async () => {
      const ok = await confirmAction(`Удалить «${existingItem.title}» из списка?`);
      if (!ok) return;
      store.deleteItem(existingItem.id);
      telegram.haptic('warning');
      showToast('Запись удалена', 'info');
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
    const status = String(fd.get('status') || 'planned');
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
      priority: String(fd.get('priority') || 'normal'),
      progress_current: status === 'completed' && progTot > 0 && progCur < progTot ? progTot : progCur,
      progress_total: progTot,
      progress_unit: String(fd.get('progress_unit') || unitSelect.value),
      tags: parseTagsInput(fd.get('tags')),
      notes: String(fd.get('notes') || ''),
      reconsume_count: Number(fd.get('reconsume_count')) || 0,
      completed_at: status === 'completed'
        ? (String(fd.get('completed_at') || '').trim() || todayDateMoscow())
        : String(fd.get('completed_at') || '').trim()
    });

    telegram.haptic('success');
    showToast(isEdit ? 'Изменения сохранены' : 'Добавлено в список', 'success');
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
        Отметить <strong style="color:var(--text-primary);">${escapeHtml(item.title)}</strong> как потреблённое:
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
        <label>Дата завершения</label>
        <input class="input" type="date" name="completed_at" value="${escapeHtml(todayDateMoscow())}" />
      </div>
      <div class="field">
        <label>Короткий отзыв (опционально)</label>
        <textarea class="textarea" name="notes" placeholder="Как впечатления?">${escapeHtml(item.notes || '')}</textarea>
      </div>
      <div class="modal-footer-actions">
        <button type="button" class="btn btn-secondary" data-role="qc-cancel">Отмена</button>
        <button type="submit" class="btn btn-primary" style="flex:1;">Готово ✓</button>
      </div>
    </form>
  `;

  const body = openModal({ title: 'Завершить контент', content: html });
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
      completed_at: String(fd.get('completed_at') || todayDateMoscow()),
      notes: String(fd.get('notes') || '')
    });
    telegram.haptic('success');
    showToast('Перенесено в «Потреблено»', 'success');
    closeModal();
  });
}

export function openItemDetailModal(item) {
  const cat = store.getCategoryById(item.category);
  const progressText = formatProgress(item, cat);
  const pct = getProgressPercent(item);
  const inDrive = isDriveUrl(item.cover_url);

  const metaParts = [
    `${cat.icon} ${cat.label}`,
    STATUS_LABELS[item.status] || item.status,
    item.year || '',
    item.creator || ''
  ].filter(Boolean);

  const html = `
    <div class="form-stack" data-role="detail-root">
      <div class="detail-hero">
        <div class="detail-cover">
          ${renderCoverMarkup(item, cat)}
        </div>
        <div class="detail-meta">
          <h3 class="detail-title">${escapeHtml(item.title)}</h3>
          ${item.original_title ? `<div class="detail-orig">${escapeHtml(item.original_title)}</div>` : ''}
          <div style="font-size:12.5px;color:var(--text-secondary);">${escapeHtml(metaParts.join(' · '))}</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:4px;">
            ${item.rating ? `<span class="rating-chip">★ ${item.rating} / 10</span>` : ''}
            ${item.priority === 'high' && item.status !== 'completed' ? `<span class="tag-pill" style="background:var(--red-soft);color:#ff9494;">Высокий приоритет</span>` : ''}
            ${item.reconsume_count > 0 ? `<span class="tag-pill">🔁 Повторов: ${item.reconsume_count}</span>` : ''}
            ${item.cover_url ? `<span class="tag-pill" style="color:${inDrive ? 'var(--green)' : 'var(--text-muted)'};">${inDrive ? '☁️ Обложка в Drive' : '🌐 Внешняя обложка'}</span>` : ''}
          </div>
          ${item.completed_at ? `<div style="font-size:12px;color:var(--text-muted);">Завершено: ${escapeHtml(formatDateRu(item.completed_at))}</div>` : ''}
          ${item.source_url ? `<a href="${escapeHtml(item.source_url)}" target="_blank" rel="noopener noreferrer" style="font-size:12.5px;">Открыть источник ↗</a>` : ''}
        </div>
      </div>

      ${progressText ? `
        <div class="card" style="margin:0;padding:11px 12px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <span style="font-size:13px;font-weight:600;">Прогресс: ${escapeHtml(progressText)}</span>
            <button type="button" class="btn btn-secondary btn-sm" data-role="detail-plus-one">+1</button>
          </div>
          ${item.progress_total > 0 ? `
            <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
          ` : ''}
        </div>
      ` : ''}

      ${Array.isArray(item.tags) && item.tags.length > 0 ? `
        <div class="list-tags">
          ${item.tags.map((t) => `<span class="tag-pill">#${escapeHtml(t)}</span>`).join('')}
        </div>
      ` : ''}

      ${item.notes ? `<div class="detail-notes">${escapeHtml(item.notes)}</div>` : ''}

      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${item.status === 'planned' || item.status === 'on_hold' ? `
          <button type="button" class="btn btn-secondary btn-sm" data-role="detail-start">▶ Начать</button>
        ` : ''}
        ${item.status !== 'completed' ? `
          <button type="button" class="btn btn-primary btn-sm" data-role="detail-complete">✓ Потреблено</button>
        ` : `
          <button type="button" class="btn btn-secondary btn-sm" data-role="detail-reconsume">🔁 Повтор +1</button>
        `}
        ${item.cover_url && !inDrive && store.isConfigured() ? `
          <button type="button" class="btn btn-secondary btn-sm" data-role="detail-archive-cover">☁️ Сохранить обложку в Drive</button>
        ` : ''}
      </div>

      <div class="modal-footer-actions">
        <button type="button" class="btn btn-danger" data-role="detail-delete">Удалить</button>
        <button type="button" class="btn btn-primary" style="flex:1;" data-role="detail-edit">Редактировать</button>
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
        status: item.status === 'planned' ? 'in_progress' : item.status,
        progress_current: tot > 0 ? Math.min(nextCur, tot) : nextCur
      });
      telegram.haptic('selection');
      if (tot > 0 && updated.progress_current >= tot && updated.status !== 'completed') {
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
      showToast('Переведено в «В процессе»', 'info');
      openItemDetailModal(updated);
    });
  }

  const compBtn = body.querySelector('[data-role="detail-complete"]');
  if (compBtn) {
    compBtn.addEventListener('click', () => openQuickCompleteModal(item));
  }

  const reBtn = body.querySelector('[data-role="detail-reconsume"]');
  if (reBtn) {
    reBtn.addEventListener('click', () => {
      const updated = store.upsertItem({
        ...item,
        reconsume_count: Number(item.reconsume_count || 0) + 1,
        completed_at: todayDateMoscow()
      });
      telegram.haptic('success');
      showToast(`Счётчик повторов: ${updated.reconsume_count}`, 'success');
      openItemDetailModal(updated);
    });
  }

  const archBtn = body.querySelector('[data-role="detail-archive-cover"]');
  if (archBtn) {
    archBtn.addEventListener('click', async () => {
      archBtn.disabled = true;
      archBtn.textContent = '⏳ Сохраняю...';
      try {
        const res = await store.archiveCover({ url: item.cover_url, itemId: item.id });
        const updated = store.upsertItem({
          ...item,
          cover_url: res.coverUrl,
          drive_file_id: res.driveFileId
        });
        telegram.haptic('success');
        showToast('Обложка сохранена на Google Диск', 'success');
        openItemDetailModal(updated);
      } catch (err) {
        archBtn.disabled = false;
        archBtn.textContent = '☁️ Сохранить обложку в Drive';
        showToast(err.message || 'Не удалось сохранить обложку', 'error');
      }
    });
  }

  body.querySelector('[data-role="detail-edit"]').addEventListener('click', () => {
    openItemEditor(item);
  });

  body.querySelector('[data-role="detail-delete"]').addEventListener('click', async () => {
    const ok = await confirmAction(`Удалить «${item.title}» из списка?`);
    if (!ok) return;
    store.deleteItem(item.id);
    telegram.haptic('warning');
    showToast('Запись удалена', 'info');
    closeModal();
  });
}
