const RETRYABLE_CODES = new Set([
  'NETWORK_ERROR',
  'TIMEOUT',
  'HTTP_5XX',
  'SERVER_BUSY'
]);

const AUTH_ERROR_CODES = new Set([
  'UNAUTHORIZED',
  'TG_AUTH_EXPIRED',
  'TG_INVALID_SIGNATURE',
  'TG_NOT_CONFIGURED',
  'TG_USER_NOT_ALLOWED',
  'HTML_RESPONSE',
  'NOT_CONFIGURED'
]);

const ERROR_MESSAGES = {
  NETWORK_ERROR: 'Нет связи с сервером. Изменения сохранены локально.',
  TIMEOUT: 'Сервер Google не ответил вовремя. Повторим позже.',
  HTTP_5XX: 'Временная ошибка сервера Google.',
  HTTP_4XX: 'Некорректный запрос к серверу.',
  SERVER_BUSY: 'Таблица сейчас занята другим запросом. Повторим автоматически.',
  HTML_RESPONSE: 'Сервер вернул HTML вместо JSON. Проверь права деплоя GAS (Who has access: Anyone).',
  BAD_JSON: 'Получен повреждённый ответ от сервера.',
  UNAUTHORIZED: 'Неверный API-токен. Проверь настройки подключения.',
  NOT_CONFIGURED: 'API_TOKEN не настроен в Script Properties. Запусти initApiToken() в GAS.',
  TG_NOT_CONFIGURED: 'TG_BOT_TOKEN не задан в Script Properties Google Apps Script.',
  TG_INVALID_SIGNATURE: 'Подпись Telegram не прошла проверку.',
  TG_AUTH_EXPIRED: 'Сессия Telegram устарела (более 24 ч). Переоткрой мини-приложение.',
  TG_USER_NOT_ALLOWED: 'Твой Telegram ID не добавлен в TG_ALLOWED_USER_IDS.',
  VALIDATION_ERROR: 'Ошибка проверки данных операции.',
  INVALID_JSON: 'Неверный формат JSON запроса.',
  UNKNOWN_ACTION: 'Неизвестное действие API. Обнови деплой gas/Code.gs.',
  COVER_FETCH_FAILED: 'Не удалось скачать картинку по ссылке.'
};

export class ApiError extends Error {
  constructor(message, code, options = {}) {
    super(message || ERROR_MESSAGES[code] || code || 'Ошибка API');
    this.name = 'ApiError';
    this.code = code || 'UNKNOWN_ERROR';
    this.retryable = typeof options.retryable === 'boolean'
      ? options.retryable
      : RETRYABLE_CODES.has(this.code);
    this.isAuthError = typeof options.isAuthError === 'boolean'
      ? options.isAuthError
      : AUTH_ERROR_CODES.has(this.code);
    this.details = options.details || null;
    this.httpStatus = options.httpStatus || null;
  }
}

export function isAuthErrorCode(code) {
  return AUTH_ERROR_CODES.has(String(code || ''));
}

export function isRetryableCode(code) {
  return RETRYABLE_CODES.has(String(code || ''));
}

export function getErrorMessage(code, details) {
  if (code === 'TG_USER_NOT_ALLOWED' && details && details.userId) {
    return `Твой Telegram ID (${details.userId}) не добавлен в TG_ALLOWED_USER_IDS.`;
  }
  return ERROR_MESSAGES[code] || `Ошибка сервера: ${code || 'UNKNOWN'}`;
}

export async function callApi({
  url,
  token = '',
  tgInitData = '',
  action,
  data = {},
  timeoutMs = 20000,
  signal = null
}) {
  if (!url) {
    throw new ApiError('URL бэкенда GAS не настроен.', 'NOT_CONFIGURED', {
      retryable: false,
      isAuthError: true
    });
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Aborted', 'AbortError');
    }
    signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const body = { action, data };
  if (tgInitData) {
    body.tgInitData = tgInitData;
  } else if (token) {
    body.token = token;
  }

  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal
    });
  } catch (err) {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onExternalAbort);
    if (err && err.name === 'AbortError') {
      if (timedOut) {
        throw new ApiError(ERROR_MESSAGES.TIMEOUT, 'TIMEOUT', { retryable: true });
      }
      throw err;
    }
    throw new ApiError(ERROR_MESSAGES.NETWORK_ERROR, 'NETWORK_ERROR', { retryable: true });
  }

  clearTimeout(timer);
  if (signal) signal.removeEventListener('abort', onExternalAbort);

  if (!res.ok) {
    if (res.status >= 500) {
      throw new ApiError(ERROR_MESSAGES.HTTP_5XX, 'HTTP_5XX', {
        retryable: true,
        httpStatus: res.status
      });
    }
    throw new ApiError(ERROR_MESSAGES.HTTP_4XX, 'HTTP_4XX', {
      retryable: false,
      httpStatus: res.status
    });
  }

  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed || trimmed.startsWith('<')) {
    throw new ApiError(ERROR_MESSAGES.HTML_RESPONSE, 'HTML_RESPONSE', {
      retryable: false,
      isAuthError: true
    });
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (e) {
    throw new ApiError(ERROR_MESSAGES.BAD_JSON, 'BAD_JSON', { retryable: false });
  }

  if (!parsed || parsed.ok !== true) {
    const code = (parsed && parsed.error) || 'UNKNOWN_ERROR';
    const details = (parsed && parsed.details) || null;
    throw new ApiError(getErrorMessage(code, details), code, {
      retryable: RETRYABLE_CODES.has(code),
      isAuthError: AUTH_ERROR_CODES.has(code),
      details
    });
  }

  return parsed.data;
}
