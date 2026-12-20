export const COVER_CACHE_NAME = 'medialist-covers-v1';
const MAX_CACHED_COVERS = 250;

export const CONTENT_TYPES = [
  {
    id: 'books',
    label: 'Книги',
    hint: 'Книга, манга, комикс, статья',
    defaultSubgenre: 'book',
    subgenres: ['book', 'manga', 'comics', 'article']
  },
  {
    id: 'games',
    label: 'Игры',
    hint: 'Игры',
    defaultSubgenre: 'game',
    subgenres: []
  },
  {
    id: 'videos',
    label: 'Видео',
    hint: 'Фильм, сериал, аниме, шоу, другое',
    defaultSubgenre: 'movie',
    subgenres: ['movie', 'series', 'anime', 'show', 'other']
  }
];

export const DEFAULT_CATEGORIES = [
  { id: 'book',    type: 'books',  label: 'Книга',   plural: 'Книги',   icon: '📖', color: '#f59e0b', unit: 'page', aspect: '2:3', builtin: true, sort_order: 1 },
  { id: 'manga',   type: 'books',  label: 'Манга',   plural: 'Манга',   icon: '🎌', color: '#ec4899', unit: 'page', aspect: '2:3', builtin: true, sort_order: 2 },
  { id: 'comics',  type: 'books',  label: 'Комикс',  plural: 'Комиксы', icon: '💬', color: '#f97316', unit: 'page', aspect: '2:3', builtin: true, sort_order: 3 },
  { id: 'article', type: 'books',  label: 'Статья',  plural: 'Статьи',  icon: '📄', color: '#06b6d4', unit: 'min',  aspect: '2:3', builtin: true, sort_order: 4 },
  { id: 'game',    type: 'games',  label: 'Игра',    plural: 'Игры',    icon: '🎮', color: '#22c55e', unit: 'hour', aspect: '2:3', builtin: true, sort_order: 5 },
  { id: 'movie',   type: 'videos', label: 'Фильм',   plural: 'Фильмы',  icon: '🎬', color: '#ef4444', unit: 'min',  aspect: '2:3', builtin: true, sort_order: 6 },
  { id: 'series',  type: 'videos', label: 'Сериал',  plural: 'Сериалы', icon: '📺', color: '#8b5cf6', unit: 'ep',   aspect: '2:3', builtin: true, sort_order: 7 },
  { id: 'anime',   type: 'videos', label: 'Аниме',   plural: 'Аниме',   icon: '⛩️', color: '#e93d82', unit: 'ep',   aspect: '2:3', builtin: true, sort_order: 8 },
  { id: 'show',    type: 'videos', label: 'Шоу',     plural: 'Шоу',     icon: '🎙️', color: '#3b82f6', unit: 'ep',   aspect: '2:3', builtin: true, sort_order: 9 },
  { id: 'other',   type: 'videos', label: 'Другое',  plural: 'Другое',  icon: '✨', color: '#14b8a6', unit: 'min',  aspect: '2:3', builtin: true, sort_order: 10 }
];

const CATEGORY_MAP = new Map(DEFAULT_CATEGORIES.map((c) => [c.id, c]));
const CONTENT_TYPE_MAP = new Map(CONTENT_TYPES.map((t) => [t.id, t]));

export const TYPE_ICONS_SVG = {
  books: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20"/></svg>`,
  games: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="6" x2="10" y1="12" y2="12"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="15" x2="15.01" y1="13" y2="13"/><line x1="18" x2="18.01" y1="11" y2="11"/><rect width="20" height="12" x="2" y="6" rx="3.5"/></svg>`,
  videos: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="20" height="14" x="2" y="5" rx="3"/><polygon points="10 9 15 12 10 15 10 9" fill="currentColor" stroke="none"/></svg>`
};

export const STATUS_FILTER_ORDER = ['all', 'in_progress', 'planned', 'completed'];
export const STATUS_ORDER = ['in_progress', 'planned', 'completed'];

export const STATUS_LABELS = {
  all: 'Все',
  in_progress: 'В процессе',
  planned: 'В планах',
  completed: 'Завершил'
};

export const UNIT_LABELS = {
  ep: 'сер.',
  page: 'стр.',
  hour: 'ч',
  min: 'мин',
  percent: '%'
};

const GAS_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec$/;

export function isValidGasUrl(url) {
  return GAS_URL_RE.test(String(url || '').trim());
}

export function getContentType(typeId) {
  return CONTENT_TYPE_MAP.get(typeId) || CONTENT_TYPES[0];
}

export function getSubgenreMeta(catId) {
  const clean = String(catId || '').trim().toLowerCase();
  return CATEGORY_MAP.get(clean) || CATEGORY_MAP.get('other');
}

export function getSubgenreIdForCategory(catId) {
  const clean = String(catId || '').trim().toLowerCase();
  if (CATEGORY_MAP.has(clean)) return clean;
  return 'other';
}

export function getContentTypeForCategory(catId) {
  const sub = getSubgenreMeta(catId);
  return sub ? sub.type : 'videos';
}

export function normalizeStatus(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'in_progress') return 'in_progress';
  if (s === 'completed' || s === 'dropped') return 'completed';
  return 'planned';
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function generateId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function nowIsoMoscow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Moscow',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).formatToParts(now);
  const map = {};
  for (const p of parts) map[p.type] = p.value;
  return `${map.year}-${map.month}-${map.day}T${map.hour}:${map.minute}:${map.second}+03:00`;
}

export function todayDateMoscow() {
  return nowIsoMoscow().slice(0, 10);
}

export function formatDateRu(isoStr) {
  if (!isoStr) return '';
  const m = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(isoStr);
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export function looksLikeUrl(str) {
  return /^https?:\/\/\S+/i.test(String(str || '').trim());
}

export function detectCategoryFromUrl(url) {
  const u = String(url || '').toLowerCase();
  if (/steampowered\.com|gog\.com|epicgames\.com|rawg\.io|igdb\.com/.test(u)) return 'game';
  if (/shikimori\.|myanimelist\.net|anilist\.co/.test(u)) return 'anime';
  if (/kinopoisk\.ru|imdb\.com|themoviedb\.org|letterboxd\.com/.test(u)) return 'movie';
  if (/mangadex\.org|mangalib\.me|remanga\.org/.test(u)) return 'manga';
  if (/goodreads\.com|livelib\.ru|litres\.ru|openlibrary\.org|books\.google/.test(u)) return 'book';
  if (/habr\.com|medium\.com|substack\.com|vc\.ru/.test(u)) return 'article';
  if (/youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|rutube\.ru|vkvideo/.test(u)) return 'other';
  return 'other';
}

export function getUnitLabel(unit) {
  return UNIT_LABELS[unit] || unit || '';
}

export function formatProgress(item, category) {
  const cur = Number(item.progress_current || 0);
  const tot = Number(item.progress_total || 0);
  const unit = getUnitLabel(item.progress_unit || (category && category.unit) || '');
  if (!cur && !tot) return '';
  if (tot > 0) return `${cur} / ${tot}${unit ? ' ' + unit : ''}`;
  return `${cur}${unit ? ' ' + unit : ''}`;
}

export function getProgressPercent(item) {
  const cur = Number(item.progress_current || 0);
  const tot = Number(item.progress_total || 0);
  if (tot <= 0) return 0;
  return Math.max(0, Math.min(100, Math.round((cur / tot) * 100)));
}

// ============================================================================
// Google Drive Cover Optimization + Verified Cache Storage
// ============================================================================

export function isDriveUrl(url) {
  const s = String(url || '');
  return s.includes('drive.google.com/thumbnail?id=') || s.includes('lh3.googleusercontent.com/d/');
}

export function extractDriveFileId(url, driveFileId = '') {
  const direct = String(driveFileId || '').trim();
  if (direct) return direct;
  const s = String(url || '').trim();
  if (!s) return '';
  const mThumb = s.match(/[?&]id=([^&]+)/);
  if (mThumb && mThumb[1]) return decodeURIComponent(mThumb[1]);
  const mLh3 = s.match(/lh3\.googleusercontent\.com\/d\/([^=?/#&]+)/);
  if (mLh3 && mLh3[1]) return decodeURIComponent(mLh3[1]);
  return '';
}

/**
 * Prefer direct Google Drive CDN (lh3.googleusercontent.com/d/<id>=w400) to avoid
 * uncached 302 redirects from drive.google.com/thumbnail and halve transfer size.
 */
export function resolveCoverUrls(item) {
  const rawUrl = String((item && item.cover_url) || '').trim();
  const driveId = extractDriveFileId(rawUrl, item && item.drive_file_id);
  if (driveId) {
    return {
      primary: `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveId)}=w400`,
      fallback: `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w400`,
      isDrive: true,
      driveId
    };
  }
  return {
    primary: rawUrl,
    fallback: '',
    isDrive: false,
    driveId: ''
  };
}

const _verifiedCoverUrls = new Set();
const _pendingCacheUrls = new Set();
const _cacheQueue = [];
let _cacheWorkers = 0;

function drainCoverCacheQueue() {
  if (typeof caches === 'undefined') {
    _cacheQueue.length = 0;
    return;
  }
  while (_cacheWorkers < 2 && _cacheQueue.length > 0) {
    const url = _cacheQueue.shift();
    _cacheWorkers++;
    caches.open(COVER_CACHE_NAME)
      .then(async (cache) => {
        const existing = await cache.match(url);
        if (existing) return;
        const resp = await fetch(url, {
          mode: 'no-cors',
          credentials: 'omit',
          referrerPolicy: 'no-referrer'
        });
        if (resp && (resp.ok || resp.type === 'opaque')) {
          await cache.put(url, resp);
          const keys = await cache.keys();
          if (keys.length > MAX_CACHED_COVERS) {
            const overflow = keys.length - MAX_CACHED_COVERS;
            for (let i = 0; i < overflow; i++) {
              await cache.delete(keys[i]);
            }
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        _pendingCacheUrls.delete(url);
        _cacheWorkers--;
        drainCoverCacheQueue();
      });
  }
}

export function cacheVerifiedCover(url) {
  const clean = String(url || '').trim();
  if (!clean || !isDriveUrl(clean)) return;
  if (_verifiedCoverUrls.has(clean)) return;
  _verifiedCoverUrls.add(clean);
  if (typeof caches === 'undefined' || _pendingCacheUrls.has(clean)) return;
  _pendingCacheUrls.add(clean);
  _cacheQueue.push(clean);
  drainCoverCacheQueue();
}

export function evictCachedCover(url) {
  const clean = String(url || '').trim();
  if (!clean) return;
  _verifiedCoverUrls.delete(clean);
  if (typeof caches === 'undefined') return;
  caches.open(COVER_CACHE_NAME)
    .then((cache) => cache.delete(clean))
    .catch(() => {});
}

export async function clearCoverCache() {
  _verifiedCoverUrls.clear();
  _pendingCacheUrls.clear();
  _cacheQueue.length = 0;
  if (typeof caches === 'undefined') return false;
  return caches.delete(COVER_CACHE_NAME);
}

function hashColorPair(seed, accentColor) {
  const base = accentColor || '#7c6eff';
  let hash = 0;
  const s = String(seed || 'media');
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  const deg = Math.abs(hash) % 360;
  return `linear-gradient(${120 + (deg % 60)}deg, ${base}45 0%, #141821 78%)`;
}

export function renderPlaceholderMarkup(title, category) {
  const icon = (category && category.icon) || '✨';
  const bg = hashColorPair(title, category && category.color);
  return `
    <div class="cover-placeholder" style="background:${bg}">
      <span class="ph-icon">${escapeHtml(icon)}</span>
      <span class="ph-title">${escapeHtml(title || 'Без названия')}</span>
    </div>
  `;
}

export function renderCoverMarkup(item, category, { eager = false } = {}) {
  const resolved = resolveCoverUrls(item);
  if (!resolved.primary) {
    return renderPlaceholderMarkup(item.title, category);
  }
  const safeUrl = escapeHtml(resolved.primary);
  const safeFallback = escapeHtml(resolved.fallback);
  const safeTitle = escapeHtml(item.title || '');
  const isWarm = _verifiedCoverUrls.has(resolved.primary);
  return `
    <img
      src="${safeUrl}"
      alt="${safeTitle}"
      loading="${eager ? 'eager' : 'lazy'}"
      ${eager ? 'fetchpriority="high"' : ''}
      decoding="async"
      referrerpolicy="no-referrer"
      class="cover-img${isWarm ? ' is-loaded' : ''}"
      data-fallback="${safeFallback}"
      data-cover-img="1"
    />
    <div class="cover-fallback-slot hidden">${renderPlaceholderMarkup(item.title, category)}</div>
  `;
}

export function bindCoverImageFallbacks(rootEl) {
  if (!rootEl) return;
  const imgs = rootEl.querySelectorAll('img[data-cover-img="1"]');
  imgs.forEach((img) => {
    if (img.dataset.boundCover === '1') return;
    img.dataset.boundCover = '1';

    const markLoaded = () => {
      if (img.naturalWidth > 0) {
        img.classList.add('is-loaded');
        cacheVerifiedCover(img.currentSrc || img.src);
      }
    };

    if (img.complete) {
      if (img.naturalWidth > 0) {
        markLoaded();
      }
    } else {
      img.addEventListener('load', markLoaded, { once: true });
    }

    img.addEventListener('error', () => {
      const failedUrl = img.currentSrc || img.getAttribute('src') || '';
      evictCachedCover(failedUrl);
      const fb = img.dataset.fallback;
      if (fb && img.dataset.triedFallback !== '1') {
        img.dataset.triedFallback = '1';
        img.addEventListener('load', markLoaded, { once: true });
        img.src = fb;
        return;
      }
      img.classList.add('hidden');
      const slot = img.nextElementSibling;
      if (slot && slot.classList.contains('cover-fallback-slot')) {
        slot.classList.remove('hidden');
      }
    });
  });
}

/**
 * Compress and resize local image file to WebP (400x600 max, q=0.80), fallback JPEG.
 */
export function compressImageToWebP(file, maxW = 400, maxH = 600, quality = 0.8) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      reject(new Error('Выберите файл изображения'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Не удалось прочитать файл'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Не удалось декодировать изображение'));
      img.onload = () => {
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        const scale = Math.min(1, maxW / w, maxH / h);
        w = Math.max(1, Math.round(w * scale));
        h = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);

        let mimeType = 'image/webp';
        let dataUrl = canvas.toDataURL('image/webp', quality);
        if (!dataUrl.startsWith('data:image/webp')) {
          mimeType = 'image/jpeg';
          dataUrl = canvas.toDataURL('image/jpeg', quality);
        }
        const base64 = dataUrl.split(',')[1] || '';
        const sizeBytes = Math.round((base64.length * 3) / 4);
        resolve({ base64, mimeType, width: w, height: h, sizeBytes, dataUrl });
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

export function debounce(fn, delayMs) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}
