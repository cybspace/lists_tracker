export const DEFAULT_CATEGORIES = [
  { id: 'movie',  label: 'Фильмы',  icon: '🎬', color: '#e5484d', unit: 'min',     aspect: '2:3',  builtin: true, sort_order: 1 },
  { id: 'series', label: 'Сериалы', icon: '📺', color: '#8e4ec6', unit: 'ep',      aspect: '2:3',  builtin: true, sort_order: 2 },
  { id: 'anime',  label: 'Аниме',   icon: '⛩️', color: '#e93d82', unit: 'ep',      aspect: '2:3',  builtin: true, sort_order: 3 },
  { id: 'book',   label: 'Книги',   icon: '📚', color: '#f5a623', unit: 'page',    aspect: '2:3',  builtin: true, sort_order: 4 },
  { id: 'game',   label: 'Игры',    icon: '🎮', color: '#30a46c', unit: 'hour',    aspect: '2:3',  builtin: true, sort_order: 5 },
  { id: 'video',  label: 'Видео',   icon: '▶️', color: '#3b82f6', unit: 'min',     aspect: '16:9', builtin: true, sort_order: 6 },
  { id: 'other',  label: 'Другое',  icon: '✨', color: '#14b8a6', unit: 'percent', aspect: '2:3',  builtin: true, sort_order: 7 }
];

export const STATUS_LABELS = {
  planned: 'Запланировано',
  in_progress: 'В процессе',
  completed: 'Потреблено',
  on_hold: 'Отложено',
  dropped: 'Брошено'
};

export const PRIORITY_LABELS = {
  high: 'Высокий',
  normal: 'Обычный',
  low: 'Низкий'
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

export function parseTagsInput(raw) {
  const seen = new Set();
  const out = [];
  for (const part of String(raw || '').split(/[,;]+/)) {
    const clean = part.trim().replace(/^#/, '').slice(0, 32);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
  }
  return out;
}

export function looksLikeUrl(str) {
  return /^https?:\/\/\S+/i.test(String(str || '').trim());
}

export function detectCategoryFromUrl(url) {
  const u = String(url || '').toLowerCase();
  if (/youtube\.com|youtu\.be|vimeo\.com|twitch\.tv|rutube\.ru|vkvideo/.test(u)) return 'video';
  if (/steampowered\.com|gog\.com|epicgames\.com|rawg\.io|igdb\.com/.test(u)) return 'game';
  if (/shikimori\.|myanimelist\.net|anilist\.co/.test(u)) return 'anime';
  if (/kinopoisk\.ru|imdb\.com|themoviedb\.org|letterboxd\.com/.test(u)) return 'movie';
  if (/goodreads\.com|livelib\.ru|litres\.ru|openlibrary\.org|books\.google/.test(u)) return 'book';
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

export function isDriveUrl(url) {
  const s = String(url || '');
  return s.includes('drive.google.com/thumbnail?id=') || s.includes('lh3.googleusercontent.com/d/');
}

export function getDriveFallbackUrl(url, driveFileId) {
  let id = String(driveFileId || '').trim();
  if (!id && url) {
    const m = String(url).match(/[?&]id=([^&]+)/);
    if (m) id = decodeURIComponent(m[1]);
  }
  return id ? `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w600` : '';
}

function hashColorPair(seed, accentColor) {
  const base = accentColor || '#7c6eff';
  let hash = 0;
  const s = String(seed || 'media');
  for (let i = 0; i < s.length; i++) {
    hash = ((hash << 5) - hash + s.charCodeAt(i)) | 0;
  }
  const deg = Math.abs(hash) % 360;
  return `linear-gradient(${120 + (deg % 60)}deg, ${base}55 0%, #151a26 75%)`;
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

export function renderCoverMarkup(item, category) {
  const url = String(item.cover_url || '').trim();
  if (!url) {
    return renderPlaceholderMarkup(item.title, category);
  }
  const fallback = getDriveFallbackUrl(url, item.drive_file_id);
  const safeUrl = escapeHtml(url);
  const safeFallback = escapeHtml(fallback);
  const safeTitle = escapeHtml(item.title || '');
  return `
    <img
      src="${safeUrl}"
      alt="${safeTitle}"
      loading="lazy"
      decoding="async"
      referrerpolicy="no-referrer"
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
    if (img.dataset.boundError) return;
    img.dataset.boundError = '1';
    img.addEventListener('error', () => {
      const fb = img.dataset.fallback;
      if (fb && img.dataset.triedFallback !== '1') {
        img.dataset.triedFallback = '1';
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
