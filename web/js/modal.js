import { telegram } from './telegram.js';

let _onCloseCallback = null;
let _isOpen = false;
let _bound = false;

function getElements() {
  return {
    backdrop: document.getElementById('modal-backdrop'),
    title: document.getElementById('modal-title'),
    body: document.getElementById('modal-body'),
    closeBtn: document.getElementById('modal-close'),
    toastContainer: document.getElementById('toast-container')
  };
}

function ensureBound() {
  if (_bound) return;
  _bound = true;
  const { backdrop, closeBtn } = getElements();

  if (closeBtn) {
    closeBtn.addEventListener('click', () => closeModal());
  }
  if (backdrop) {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal();
    });
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _isOpen) {
      closeModal();
    }
  });
}

export function openModal({ title = '', content = '', onClose = null }) {
  ensureBound();
  const { backdrop, title: titleEl, body } = getElements();
  if (!backdrop || !titleEl || !body) return;

  titleEl.textContent = title;
  if (typeof content === 'string') {
    body.innerHTML = content;
  } else if (content instanceof Node) {
    body.innerHTML = '';
    body.appendChild(content);
  }

  _onCloseCallback = typeof onClose === 'function' ? onClose : null;
  _isOpen = true;
  backdrop.classList.remove('hidden');
  backdrop.setAttribute('aria-hidden', 'false');
  body.scrollTop = 0;

  telegram.setBackButton(() => closeModal());
  return body;
}

export function closeModal() {
  if (!_isOpen) return;
  const { backdrop, body } = getElements();
  _isOpen = false;
  if (backdrop) {
    backdrop.classList.add('hidden');
    backdrop.setAttribute('aria-hidden', 'true');
  }
  if (body) body.innerHTML = '';
  telegram.setBackButton(null);

  const cb = _onCloseCallback;
  _onCloseCallback = null;
  if (cb) {
    try { cb(); } catch (e) {}
  }
}

export function showToast(message, type = 'info', durationMs = 2800) {
  const { toastContainer } = getElements();
  if (!toastContainer) return;

  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = String(message || '');
  toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.2s';
    setTimeout(() => toast.remove(), 220);
  }, durationMs);
}

export function confirmAction(message) {
  return telegram.confirm(message);
}
