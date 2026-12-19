const TG_SCRIPT_URL = 'https://telegram.org/js/telegram-web-app.js';
const TG_LOAD_TIMEOUT_MS = 3500;
const DARK_BG = '#0b0d12';

let _tg = null;
let _active = false;
let _initialized = false;
let _backButtonHandler = null;

function detectTelegramEnvironment() {
  const existing = window.Telegram && window.Telegram.WebApp;
  if (existing && typeof existing.initData === 'string' && existing.initData.length > 0) {
    return true;
  }
  if (existing && existing.platform && existing.platform !== 'unknown') {
    return true;
  }
  if (window.TelegramWebviewProxy || window.TelegramWebview) {
    return true;
  }
  return /(^|[#&])tgWebApp(Version|Platform|Data)=/.test(window.location.hash || '');
}

function loadTelegramScript() {
  if (window.Telegram && window.Telegram.WebApp) {
    return Promise.resolve(window.Telegram.WebApp);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const timer = setTimeout(() => finish(null), TG_LOAD_TIMEOUT_MS);
    const script = document.createElement('script');
    script.src = TG_SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      clearTimeout(timer);
      finish((window.Telegram && window.Telegram.WebApp) || null);
    };
    script.onerror = () => {
      clearTimeout(timer);
      finish(null);
    };
    document.head.appendChild(script);
  });
}

function applySafeAreas(tg) {
  if (!tg) return;
  const sys = tg.safeAreaInset || {};
  const content = tg.contentSafeAreaInset || {};
  const top = (Number(sys.top) || 0) + (Number(content.top) || 0);
  const bottom = (Number(sys.bottom) || 0) + (Number(content.bottom) || 0);
  const root = document.documentElement;
  root.style.setProperty('--tg-safe-top', `${top}px`);
  root.style.setProperty('--tg-safe-bottom', `${bottom}px`);
  if (tg.viewportStableHeight) {
    root.style.setProperty('--tg-viewport-stable-height', `${tg.viewportStableHeight}px`);
  }
}

export const telegram = {
  async init() {
    if (_initialized) return _active;
    _initialized = true;

    if (!detectTelegramEnvironment()) {
      _active = false;
      return false;
    }

    const tg = await loadTelegramScript();
    if (!tg) {
      _active = false;
      return false;
    }

    const isRealTma = Boolean(
      (typeof tg.initData === 'string' && tg.initData.length > 0) ||
      (tg.platform && tg.platform !== 'unknown')
    );

    if (!isRealTma) {
      _active = false;
      return false;
    }

    _tg = tg;
    _active = true;
    document.documentElement.classList.add('is-tma');

    try { tg.ready(); } catch (e) {}
    try { tg.expand(); } catch (e) {}
    try {
      if (typeof tg.disableVerticalSwipes === 'function') {
        tg.disableVerticalSwipes();
      }
    } catch (e) {}

    // Dark-only cinema theme colors
    try {
      if (typeof tg.setHeaderColor === 'function') tg.setHeaderColor(DARK_BG);
      if (typeof tg.setBackgroundColor === 'function') tg.setBackgroundColor(DARK_BG);
    } catch (e) {}

    applySafeAreas(tg);
    try {
      tg.onEvent('safeAreaChanged', () => applySafeAreas(tg));
      tg.onEvent('contentSafeAreaChanged', () => applySafeAreas(tg));
      tg.onEvent('viewportChanged', () => applySafeAreas(tg));
    } catch (e) {}

    return true;
  },

  isActive() {
    return _active && Boolean(_tg);
  },

  hasAuth() {
    return Boolean(_tg && typeof _tg.initData === 'string' && _tg.initData.length > 0);
  },

  getInitData() {
    return this.hasAuth() ? _tg.initData : '';
  },

  getUser() {
    return (_tg && _tg.initDataUnsafe && _tg.initDataUnsafe.user) || null;
  },

  setBackButton(onClick) {
    if (!this.isActive() || !_tg.BackButton) return;
    if (_backButtonHandler) {
      try { _tg.BackButton.offClick(_backButtonHandler); } catch (e) {}
      _backButtonHandler = null;
    }
    if (typeof onClick === 'function') {
      _backButtonHandler = onClick;
      try {
        _tg.BackButton.onClick(_backButtonHandler);
        _tg.BackButton.show();
      } catch (e) {}
    } else {
      try { _tg.BackButton.hide(); } catch (e) {}
    }
  },

  confirm(message) {
    if (this.isActive() && typeof _tg.showConfirm === 'function') {
      return new Promise((resolve) => {
        try {
          _tg.showConfirm(String(message), (ok) => resolve(Boolean(ok)));
        } catch (e) {
          resolve(window.confirm(String(message)));
        }
      });
    }
    return Promise.resolve(window.confirm(String(message)));
  },

  haptic(kind = 'light') {
    if (!this.isActive() || !_tg.HapticFeedback) return;
    const hf = _tg.HapticFeedback;
    try {
      if (kind === 'selection') {
        hf.selectionChanged();
      } else if (kind === 'success' || kind === 'warning' || kind === 'error') {
        hf.notificationOccurred(kind);
      } else {
        hf.impactOccurred(kind);
      }
    } catch (e) {}
  },

  canUseCloudStorage() {
    return Boolean(
      this.isActive() &&
      _tg.CloudStorage &&
      typeof _tg.isVersionAtLeast === 'function' &&
      _tg.isVersionAtLeast('6.9')
    );
  },

  // Strictly for NON-SECRET UI preferences (view mode, filters). NEVER store API_TOKEN here.
  cloudGet(key) {
    if (!this.canUseCloudStorage()) return Promise.resolve(null);
    return new Promise((resolve) => {
      try {
        _tg.CloudStorage.getItem(String(key), (err, value) => {
          if (err || !value) return resolve(null);
          try { resolve(JSON.parse(value)); } catch (e) { resolve(value); }
        });
      } catch (e) {
        resolve(null);
      }
    });
  },

  cloudSet(key, value) {
    if (!this.canUseCloudStorage()) return Promise.resolve(false);
    return new Promise((resolve) => {
      try {
        const serialized = typeof value === 'string' ? value : JSON.stringify(value);
        _tg.CloudStorage.setItem(String(key), serialized, (err) => resolve(!err));
      } catch (e) {
        resolve(false);
      }
    });
  }
};
