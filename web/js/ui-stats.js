import { store } from './store.js';
import { openItemDetailModal } from './ui-editor.js';
import { escapeHtml, formatDateRu, todayDateMoscow } from './utils.js';

export function renderStatsView(container) {
  if (!container) return;

  const items = store.items;
  const currentYear = todayDateMoscow().slice(0, 4);
  const completed = items.filter((i) => i.status === 'completed');
  const planned = items.filter((i) => i.status === 'planned' || i.status === 'in_progress');
  const completedThisYear = completed.filter((i) => String(i.completed_at || '').startsWith(currentYear));

  const rated = items.filter((i) => typeof i.rating === 'number' && i.rating >= 1 && i.rating <= 10);
  const avgRating = rated.length > 0
    ? (rated.reduce((sum, i) => sum + i.rating, 0) / rated.length).toFixed(1)
    : '—';

  // Category breakdown
  const catStats = store.categories.map((c) => {
    const allInCat = items.filter((i) => i.category === c.id);
    const doneInCat = allInCat.filter((i) => i.status === 'completed').length;
    return {
      cat: c,
      total: allInCat.length,
      done: doneInCat
    };
  }).filter((x) => x.total > 0);
  const maxCatTotal = Math.max(1, ...catStats.map((x) => x.total));

  // Rating histogram 10..1
  const ratingCounts = Array.from({ length: 10 }, (_, idx) => {
    const score = 10 - idx;
    return {
      score,
      count: rated.filter((i) => i.rating === score).length
    };
  });
  const maxRatingCount = Math.max(1, ...ratingCounts.map((r) => r.count));

  // Recent completions
  const recent = completed
    .slice()
    .sort((a, b) => String(b.completed_at || b.updated_at || '').localeCompare(String(a.completed_at || a.updated_at || '')))
    .slice(0, 10);

  container.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-value">${items.length}</div>
        <div class="kpi-label">Всего в библиотеке</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--green);">${completed.length}</div>
        <div class="kpi-label">Потреблено всего</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--accent-hover);">${completedThisYear.length}</div>
        <div class="kpi-label">За ${escapeHtml(currentYear)} год</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-value" style="color:var(--gold);">${escapeHtml(avgRating)}</div>
        <div class="kpi-label">Средняя оценка (из 10)</div>
      </div>
    </div>

    <div class="card">
      <h3>По категориям (потреблено / всего)</h3>
      ${catStats.length === 0 ? `<div style="color:var(--text-muted);font-size:13px;">Пока нет данных</div>` : catStats.map((row) => `
        <div class="bar-row">
          <span class="bar-label">${escapeHtml(row.cat.icon)} ${escapeHtml(row.cat.label)}</span>
          <div class="bar-track">
            <div class="bar-fill" style="width:${Math.round((row.total / maxCatTotal) * 100)}%;background:${escapeHtml(row.cat.color || '#7c6eff')};"></div>
          </div>
          <span class="bar-num" style="width:52px;">${row.done}/${row.total}</span>
        </div>
      `).join('')}
      <div style="margin-top:8px;font-size:12px;color:var(--text-muted);">
        В плане и в процессе сейчас: <strong>${planned.length}</strong>
      </div>
    </div>

    <div class="card">
      <h3>Распределение оценок (1–10)</h3>
      ${rated.length === 0 ? `<div style="color:var(--text-muted);font-size:13px;">Ещё нет оценённых записей</div>` : ratingCounts.map((r) => `
        <div class="bar-row">
          <span class="bar-label" style="width:42px;color:var(--gold);font-weight:700;">★ ${r.score}</span>
          <div class="bar-track">
            <div class="bar-fill" style="width:${Math.round((r.count / maxRatingCount) * 100)}%;background:var(--gold);"></div>
          </div>
          <span class="bar-num">${r.count}</span>
        </div>
      `).join('')}
    </div>

    <div class="card">
      <h3>Последние завершённые</h3>
      ${recent.length === 0 ? `<div style="color:var(--text-muted);font-size:13px;">Пока ничего не завершено</div>` : `
        <div class="form-stack" style="gap:6px;">
          ${recent.map((it) => {
            const c = store.getCategoryById(it.category);
            return `
              <button type="button" class="status-kv" data-stat-open="${escapeHtml(it.id)}" style="width:100%;text-align:left;">
                <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding-right:10px;">
                  ${escapeHtml(c.icon)} <strong>${escapeHtml(it.title)}</strong>
                </span>
                <span style="flex-shrink:0;color:var(--text-secondary);">
                  ${it.rating ? `<span style="color:var(--gold);font-weight:700;margin-right:8px;">★ ${it.rating}</span>` : ''}
                  ${escapeHtml(formatDateRu(it.completed_at))}
                </span>
              </button>
            `;
          }).join('')}
        </div>
      `}
    </div>
  `;

  container.onclick = (e) => {
    const btn = e.target.closest('[data-stat-open]');
    if (!btn) return;
    const item = store.items.find((x) => x.id === btn.dataset.statOpen);
    if (item) openItemDetailModal(item);
  };
}
