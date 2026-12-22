// Accessible Escape, backdrop-close & focus-trap support for non-native modals
const MODAL_IDS = ['journalSummaryModal', 'pinCodeModal'];
const lastFocused = new Map();
const FOCUSABLE_SEL = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function closeModal(modal) {
  if (!modal || modal.classList.contains('hidden')) return;
  modal.classList.add('hidden');
  if (modal.id === 'pinCodeModal') {
    const pw = document.getElementById('pinModalInput');
    if (pw) pw.value = '';
  }
  const prev = lastFocused.get(modal.id);
  lastFocused.delete(modal.id);
  prev?.focus?.();
}

function topVisibleModal() {
  for (let i = MODAL_IDS.length - 1; i >= 0; i--) {
    const el = document.getElementById(MODAL_IDS[i]);
    if (el && !el.classList.contains('hidden')) return el;
  }
  return null;
}

export function setupModalA11y() {
  if (typeof document === 'undefined') return;

  for (const id of MODAL_IDS) {
    const modal = document.getElementById(id);
    if (!modal) continue;
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal(modal);
    });
    const observer = new MutationObserver(() => {
      if (!modal.classList.contains('hidden') && !lastFocused.has(id)) {
        lastFocused.set(id, document.activeElement);
      } else if (modal.classList.contains('hidden') && lastFocused.has(id)) {
        const prev = lastFocused.get(id);
        lastFocused.delete(id);
        prev?.focus?.();
      }
    });
    observer.observe(modal, { attributes: true, attributeFilter: ['class'] });
  }

  document.addEventListener('keydown', (e) => {
    const modal = topVisibleModal();
    if (!modal) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeModal(modal);
      return;
    }
    if (e.key === 'Tab') {
      const items = [...modal.querySelectorAll(FOCUSABLE_SEL)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  });
}
