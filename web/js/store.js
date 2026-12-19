import { callApi, ApiError, isAuthErrorCode } from './api.js';
import { telegram } from './telegram.js';
import {
  DEFAULT_CATEGORIES,
  generateId,
  isValidGasUrl,
  nowIsoMoscow,
  todayDateMoscow
} from './utils.js';

const KEYS = {
  CONFIG: 'ml_config_v1',
  CACHE: 'ml_cache_v1',
  QUEUE: 'ml_queue_v1',
  FAILED: 'ml_failed_ops_v1',
  PREFS: 'ml_ui_prefs_v1'
};

const CLOUD_PREFS_KEY = 'medialist_ui_prefs';
const VISIBILITY_DEBOUNCE_MS = 10000;
const POLL_INTERVAL_MS = 60000;
const MAX_BATCH_SIZE = 15;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    // Ignore storage quota issues gracefully
  }
}

class MediaStore {
  constructor() {
    this._listeners = new Set();
    this._flushing = false;
    this._refreshing = false;
    this._lastVisibilitySync = 0;
    this._pollTimer = null;

    this.config = readJson(KEYS.CONFIG, { url: '', token: '' });
    const cached = readJson(KEYS.CACHE, { rev: 0, items: [], categories: DEFAULT_CATEGORIES });
    this.rev = Number(cached.rev) || 0;
    this.items = Array.isArray(cached.items) ? cached.items : [];
    this.categories = Array.isArray(cached.categories) && cached.categories.length > 0
      ? cached.categories
      : DEFAULT_CATEGORIES.slice();

    this.queue = readJson(KEYS.QUEUE, []);
    this.failedOps = readJson(KEYS.FAILED, []);

    this.prefs = Object.assign({
      activeTab: 'planned',
      viewMode: 'grid',
      plannedCategory: 'all',
      plannedSort: 'priority',
      plannedStatusFilter: 'all',
      consumedCategory: 'all',
      consumedSort: 'completed_desc',
      consumedStatusFilter: 'completed',
      selectedTag: ''
    }, readJson(KEYS.PREFS, {}));

    this.searchQuery = '';
    this.syncStatus = 'idle'; // idle | cached | syncing | synced | offline | pending | error | auth_error
    this.lastError = null;
    this.lastErrorDetails = null;
    this.lastSyncAt = null;
  }

  subscribe(fn) {
    this._listeners.add(fn);
    return () => this._listeners.delete(fn);
  }

  emit() {
    for (const fn of this._listeners) {
      try { fn(this); } catch (e) { console.error(e); }
    }
  }

  _persistCache() {
    writeJson(KEYS.CACHE, {
      rev: this.rev,
      items: this.items,
      categories: this.categories
    });
  }

  _persistQueue() {
    writeJson(KEYS.QUEUE, this.queue);
  }

  _persistFailed() {
    writeJson(KEYS.FAILED, this.failedOps);
  }

  _persistConfig() {
    writeJson(KEYS.CONFIG, this.config);
  }

  setPref(patch) {
    this.prefs = Object.assign({}, this.prefs, patch);
    writeJson(KEYS.PREFS, this.prefs);
    // Sync only non-secret UI display preferences to Telegram CloudStorage
    telegram.cloudSet(CLOUD_PREFS_KEY, {
      viewMode: this.prefs.viewMode,
      plannedSort: this.prefs.plannedSort,
      consumedSort: this.prefs.consumedSort
    }).catch(() => {});
    this.emit();
  }

  setSearchQuery(q) {
    this.searchQuery = String(q || '');
    this.emit();
  }

  isConfigured() {
    return Boolean(this.config.url && (telegram.hasAuth() || this.config.token));
  }

  getAuthPayload() {
    return {
      url: this.config.url,
      tgInitData: telegram.hasAuth() ? telegram.getInitData() : '',
      token: telegram.hasAuth() ? '' : this.config.token
    };
  }

  saveConfig({ url, token }) {
    const cleanUrl = String(url || '').trim();
    const cleanToken = String(token || '').trim();
    this.config = {
      url: cleanUrl,
      token: telegram.hasAuth() ? '' : cleanToken
    };
    this._persistConfig();
    this.lastError = null;
    this.lastErrorDetails = null;
    this.emit();
  }

  buildInviteLink() {
    if (!this.config.url || !this.config.token) return '';
    const json = JSON.stringify({ url: this.config.url, token: this.config.token });
    const encoded = encodeURIComponent(btoa(unescape(encodeURIComponent(json))));
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}#setup=${encoded}`;
  }

  buildBotFatherUrl() {
    if (!this.config.url) return '';
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?api=${encodeURIComponent(this.config.url)}`;
  }

  /**
   * Safe onboarding from ?api=<GAS_URL> (BotFather, no token) and #setup=<base64> (PWA invite).
   */
  applyOnboardingFromUrl() {
    let changed = false;
    let needsHistoryClean = false;

    // 1. Check ?api= (strictly URL only, never read token from query string)
    try {
      const searchParams = new URLSearchParams(window.location.search);
      const apiParam = searchParams.get('api');
      if (apiParam && isValidGasUrl(apiParam)) {
        if (this.config.url !== apiParam) {
          this.config.url = apiParam;
          changed = true;
        }
      }
    } catch (e) {}

    // 2. Check #setup= (strictly in URL hash so secret token never hits HTTP servers)
    const rawHash = window.location.hash || '';
    const setupMatch = rawHash.match(/(?:^#|&)setup=([^&]+)/);
    if (setupMatch && setupMatch[1]) {
      needsHistoryClean = true;
      try {
        const b64 = decodeURIComponent(setupMatch[1]);
        const decoded = decodeURIComponent(escape(atob(b64)));
        const parsed = JSON.parse(decoded);
        if (parsed && isValidGasUrl(parsed.url)) {
          this.config.url = parsed.url;
          if (!telegram.hasAuth() && typeof parsed.token === 'string' && parsed.token.trim()) {
            this.config.token = parsed.token.trim();
          }
          changed = true;
        }
      } catch (e) {
        console.warn('Invalid #setup payload');
      }
    }

    if (changed) {
      this._persistConfig();
    }
    if (needsHistoryClean) {
      try {
        const cleanUrl = `${window.location.pathname}${window.location.search}`;
        window.history.replaceState(null, '', cleanUrl);
      } catch (e) {}
    }
    return changed;
  }

  async bootstrap() {
    // 1. Telegram init strictly first
    await telegram.init();

    // 2. Onboarding params (?api= / #setup=)
    this.applyOnboardingFromUrl();

    // 3. Instant Boot from cache
    this.syncStatus = this.items.length > 0 ? 'cached' : 'idle';
    if (!navigator.onLine) {
      this.syncStatus = 'offline';
    }
    this.emit();

    // 4. Soft-merge non-secret UI prefs from Telegram CloudStorage
    if (telegram.canUseCloudStorage()) {
      telegram.cloudGet(CLOUD_PREFS_KEY).then((remotePrefs) => {
        if (remotePrefs && typeof remotePrefs === 'object') {
          this.prefs = Object.assign({}, this.prefs, {
            viewMode: remotePrefs.viewMode || this.prefs.viewMode,
            plannedSort: remotePrefs.plannedSort || this.prefs.plannedSort,
            consumedSort: remotePrefs.consumedSort || this.prefs.consumedSort
          });
          writeJson(KEYS.PREFS, this.prefs);
          this.emit();
        }
      }).catch(() => {});
    }

    // 5. Sync if configured
    if (this.isConfigured()) {
      await this.flushQueue();
      await this.refresh({ force: false });
    }

    // 6. Background sync triggers
    this._bindSyncTriggers();
  }

  _bindSyncTriggers() {
    window.addEventListener('online', () => {
      if (this.isConfigured()) {
        this.flushQueue().then(() => this.refresh({ force: false }));
      } else {
        this.syncStatus = 'idle';
        this.emit();
      }
    });

    window.addEventListener('offline', () => {
      this.syncStatus = this.queue.length > 0 ? 'pending' : 'offline';
      this.emit();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible') return;
      if (!navigator.onLine || !this.isConfigured()) return;
      const now = Date.now();
      if (now - this._lastVisibilitySync < VISIBILITY_DEBOUNCE_MS) return;
      this._lastVisibilitySync = now;
      this.flushQueue().then(() => this.refresh({ force: false }));
    });

    if (this._pollTimer) clearInterval(this._pollTimer);
    this._pollTimer = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine && this.isConfigured()) {
        this.flushQueue().then(() => this.refresh({ force: false }));
      }
    }, POLL_INTERVAL_MS);
  }

  getCategoryById(id) {
    return this.categories.find((c) => c.id === id) ||
      this.categories.find((c) => c.id === 'other') ||
      DEFAULT_CATEGORIES[DEFAULT_CATEGORIES.length - 1];
  }

  getAllTags() {
    const counts = new Map();
    for (const item of this.items) {
      if (!Array.isArray(item.tags)) continue;
      for (const t of item.tags) {
        counts.set(t, (counts.get(t) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([tag, count]) => ({ tag, count }));
  }

  findDuplicate(title, excludeId = '') {
    const clean = String(title || '').trim().toLowerCase();
    if (clean.length < 2) return null;
    return this.items.find((it) => {
      if (excludeId && it.id === excludeId) return false;
      const t = String(it.title || '').trim().toLowerCase();
      const orig = String(it.original_title || '').trim().toLowerCase();
      return t === clean || (orig && orig === clean);
    }) || null;
  }

  // ---- Optimistic Mutations + Offline Queue ----

  upsertItem(itemInput) {
    const now = nowIsoMoscow();
    const existingIdx = itemInput.id
      ? this.items.findIndex((x) => x.id === itemInput.id)
      : -1;
    const prev = existingIdx >= 0 ? this.items[existingIdx] : null;
    const cat = this.getCategoryById(itemInput.category || (prev && prev.category) || 'other');

    const status = itemInput.status || (prev && prev.status) || 'planned';
    let startedAt = itemInput.started_at !== undefined ? itemInput.started_at : (prev ? prev.started_at : '');
    let completedAt = itemInput.completed_at !== undefined ? itemInput.completed_at : (prev ? prev.completed_at : '');

    if (status === 'in_progress' && !startedAt) startedAt = todayDateMoscow();
    if (status === 'completed' && !completedAt) completedAt = todayDateMoscow();

    const item = {
      id: (prev && prev.id) || itemInput.id || generateId(),
      title: String(itemInput.title || '').trim(),
      original_title: String(itemInput.original_title ?? (prev ? prev.original_title : '')).trim(),
      category: cat.id,
      status,
      cover_url: String(itemInput.cover_url ?? (prev ? prev.cover_url : '')).trim(),
      drive_file_id: String(itemInput.drive_file_id ?? (prev ? prev.drive_file_id : '')).trim(),
      source_url: String(itemInput.source_url ?? (prev ? prev.source_url : '')).trim(),
      creator: String(itemInput.creator ?? (prev ? prev.creator : '')).trim(),
      year: String(itemInput.year ?? (prev ? prev.year : '')).trim(),
      rating: itemInput.rating !== undefined ? itemInput.rating : (prev ? prev.rating : null),
      priority: itemInput.priority || (prev && prev.priority) || 'normal',
      progress_current: Number(itemInput.progress_current ?? (prev ? prev.progress_current : 0)) || 0,
      progress_total: Number(itemInput.progress_total ?? (prev ? prev.progress_total : 0)) || 0,
      progress_unit: String(itemInput.progress_unit ?? (prev ? prev.progress_unit : cat.unit) ?? cat.unit),
      tags: Array.isArray(itemInput.tags) ? itemInput.tags : (prev && Array.isArray(prev.tags) ? prev.tags : []),
      notes: String(itemInput.notes ?? (prev ? prev.notes : '')),
      reconsume_count: Number(itemInput.reconsume_count ?? (prev ? prev.reconsume_count : 0)) || 0,
      added_at: (prev && prev.added_at) || itemInput.added_at || now,
      started_at: startedAt,
      completed_at: completedAt,
      updated_at: now
    };

    if (existingIdx >= 0) {
      this.items[existingIdx] = item;
    } else {
      this.items.unshift(item);
    }
    this._persistCache();

    this._enqueue('upsertItem', item);
    return item;
  }

  deleteItem(id) {
    const idx = this.items.findIndex((x) => x.id === id);
    if (idx >= 0) {
      this.items.splice(idx, 1);
      this._persistCache();
    }
    this._enqueue('deleteItem', { id });
  }

  saveCategories(nextCategories) {
    this.categories = nextCategories.map((c, idx) => ({
      ...c,
      sort_order: idx + 1
    }));
    this._persistCache();
    this._enqueue('saveCategories', { categories: this.categories });
  }

  _enqueue(action, data) {
    this.queue.push({
      opId: generateId(),
      action,
      data,
      createdAt: nowIsoMoscow()
    });
    this._persistQueue();
    this.syncStatus = navigator.onLine && this.isConfigured() ? 'syncing' : 'pending';
    this.emit();

    if (this.isConfigured() && navigator.onLine) {
      this.flushQueue();
    }
  }

  async flushQueue() {
    if (this._flushing || this.queue.length === 0) return;
    if (!this.isConfigured()) return;
    if (!navigator.onLine) {
      this.syncStatus = 'pending';
      this.emit();
      return;
    }

    this._flushing = true;
    this.syncStatus = 'syncing';
    this.emit();

    try {
      while (this.queue.length > 0) {
        const auth = this.getAuthPayload();

        if (this.queue.length === 1) {
          const op = this.queue[0];
          try {
            const res = await callApi({
              ...auth,
              action: op.action,
              data: op.data,
              timeoutMs: 25000
            });
            this._applyServerMutationResult(op.action, res);
            this.queue.shift();
            this._persistQueue();
          } catch (err) {
            if (this._handleQueueFailure(err, op)) {
              break;
            }
          }
        } else {
          const batch = this.queue.slice(0, MAX_BATCH_SIZE);
          try {
            const res = await callApi({
              ...auth,
              action: 'syncBatch',
              data: { ops: batch },
              timeoutMs: 30000
            });
            if (res && typeof res.rev === 'number') {
              this.rev = res.rev;
            }
            const results = (res && Array.isArray(res.results)) ? res.results : [];
            const resultMap = new Map(results.map((r) => [r.opId, r]));
            const removeIds = new Set();

            for (const op of batch) {
              const r = resultMap.get(op.opId);
              if (!r) continue;
              if (r.ok) {
                this._applyServerMutationResult(op.action, r.data);
                removeIds.add(op.opId);
              } else if (isAuthErrorCode(r.error)) {
                this.syncStatus = 'auth_error';
                this.lastError = r.error;
                break;
              } else {
                // Poison pill isolation: move failed permanent op out of queue
                removeIds.add(op.opId);
                this._recordFailedOp(op, r.error || 'VALIDATION_ERROR');
              }
            }

            this.queue = this.queue.filter((q) => !removeIds.has(q.opId));
            this._persistQueue();
            this._persistCache();
            if (this.syncStatus === 'auth_error') break;
          } catch (err) {
            if (this._handleQueueFailure(err, null)) {
              break;
            }
          }
        }
      }

      if (this.queue.length === 0 && this.syncStatus !== 'auth_error') {
        this.syncStatus = 'synced';
        this.lastError = null;
        this.lastErrorDetails = null;
        this.lastSyncAt = nowIsoMoscow();
      }
    } finally {
      this._flushing = false;
      this.emit();
    }
  }

  _applyServerMutationResult(action, res) {
    if (!res) return;
    if (typeof res.rev === 'number') {
      this.rev = res.rev;
    }
    // If GAS archived an external cover to Google Drive during upsertItem, update local item immediately
    if (action === 'upsertItem' && res.item && res.item.id) {
      const idx = this.items.findIndex((x) => x.id === res.item.id);
      if (idx >= 0) {
        this.items[idx] = Object.assign({}, this.items[idx], {
          cover_url: res.item.cover_url,
          drive_file_id: res.item.drive_file_id
        });
        this._persistCache();
      }
    }
  }

  _handleQueueFailure(err, singleOp) {
    if (err instanceof ApiError) {
      this.lastError = err.message;
      this.lastErrorDetails = err.details;
      if (err.retryable) {
        this.syncStatus = navigator.onLine ? 'pending' : 'offline';
        return true; // stop loop, preserve queue
      }
      if (err.isAuthError) {
        this.syncStatus = 'auth_error';
        return true; // stop loop, preserve queue until re-auth
      }
      // Permanent data error for single op -> isolate poison pill and continue
      if (singleOp) {
        this.queue.shift();
        this._persistQueue();
        this._recordFailedOp(singleOp, err.code || err.message);
        return false;
      }
    }
    this.syncStatus = 'error';
    this.lastError = (err && err.message) || 'Ошибка синхронизации';
    return true;
  }

  _recordFailedOp(op, reason) {
    this.failedOps.unshift({
      ...op,
      failedReason: reason,
      failedAt: nowIsoMoscow()
    });
    if (this.failedOps.length > 20) this.failedOps.length = 20;
    this._persistFailed();
  }

  retryFailedOps() {
    if (this.failedOps.length === 0) return;
    const toRetry = this.failedOps.splice(0, this.failedOps.length);
    for (const op of toRetry) {
      this.queue.push({
        opId: generateId(),
        action: op.action,
        data: op.data,
        createdAt: nowIsoMoscow()
      });
    }
    this._persistFailed();
    this._persistQueue();
    this.emit();
    this.flushQueue();
  }

  clearFailedOps() {
    this.failedOps = [];
    this._persistFailed();
    this.emit();
  }

  async refresh({ force = false } = {}) {
    if (this._refreshing || !this.isConfigured()) return;
    if (!navigator.onLine) {
      this.syncStatus = this.queue.length > 0 ? 'pending' : 'offline';
      this.emit();
      return;
    }

    this._refreshing = true;
    if (this.queue.length === 0) {
      this.syncStatus = 'syncing';
      this.emit();
    }

    try {
      const auth = this.getAuthPayload();
      const res = await callApi({
        ...auth,
        action: 'getState',
        data: { knownRev: force ? 0 : this.rev },
        timeoutMs: 20000
      });

      if (res && res.unchanged === true) {
        this.rev = Number(res.rev) || this.rev;
      } else if (res && Array.isArray(res.items)) {
        // Avoid clobbering unsent local queue ops
        if (this.queue.length === 0) {
          this.items = res.items;
          if (Array.isArray(res.categories) && res.categories.length > 0) {
            this.categories = res.categories;
          }
          this.rev = Number(res.rev) || this.rev;
          this._persistCache();
        }
      }

      this.syncStatus = this.queue.length > 0 ? 'pending' : 'synced';
      this.lastError = null;
      this.lastErrorDetails = null;
      this.lastSyncAt = nowIsoMoscow();
    } catch (err) {
      if (err instanceof ApiError) {
        this.lastError = err.message;
        this.lastErrorDetails = err.details;
        if (err.isAuthError) {
          this.syncStatus = 'auth_error';
        } else if (err.retryable) {
          this.syncStatus = navigator.onLine ? 'cached' : 'offline';
        } else {
          this.syncStatus = 'error';
        }
      } else {
        this.syncStatus = 'error';
        this.lastError = (err && err.message) || 'Ошибка обновления';
      }
    } finally {
      this._refreshing = false;
      this.emit();
    }
  }

  // ---- Direct Online Actions (Search, URL Resolve, Drive Cover Upload, Ping, Import) ----

  async ping() {
    return callApi({
      ...this.getAuthPayload(),
      action: 'ping',
      data: {},
      timeoutMs: 15000
    });
  }

  async searchMedia(query, category, signal = null) {
    return callApi({
      ...this.getAuthPayload(),
      action: 'searchMedia',
      data: { query, category },
      timeoutMs: 15000,
      signal
    });
  }

  async resolveUrl(url, signal = null) {
    return callApi({
      ...this.getAuthPayload(),
      action: 'resolveUrl',
      data: { url },
      timeoutMs: 15000,
      signal
    });
  }

  async uploadCover({ base64, mimeType, itemId }) {
    return callApi({
      ...this.getAuthPayload(),
      action: 'uploadCover',
      data: { base64, mimeType, itemId },
      timeoutMs: 25000
    });
  }

  async archiveCover({ url, itemId, driveFileId = '' }) {
    return callApi({
      ...this.getAuthPayload(),
      action: 'archiveCover',
      data: { url, itemId, driveFileId },
      timeoutMs: 25000
    });
  }

  async importItems(items) {
    const res = await callApi({
      ...this.getAuthPayload(),
      action: 'importItems',
      data: { items },
      timeoutMs: 30000
    });
    await this.refresh({ force: true });
    return res;
  }
}

export const store = new MediaStore();
