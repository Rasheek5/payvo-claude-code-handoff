/**
 * Dims the merchant's page while checkout is open in its popup, with a way back to the popup
 * and a way out. Built with DOM APIs and textContent only (no HTML strings), and styled through
 * the CSSOM, which a strict Content-Security-Policy on the merchant's page still allows.
 */
export interface OverlayActions {
  focusPopup(): void;
  cancel(): void;
}

const VIOLET = '#6C47FF';
const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";

function el<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, style: Partial<CSSStyleDeclaration>, text?: string) {
  const node = doc.createElement(tag);
  Object.assign(node.style, style);
  if (text) node.textContent = text;
  return node;
}

const button = (doc: Document, label: string, primary: boolean) => {
  const b = el(doc, 'button', {
    padding: '.45rem .875rem',
    fontSize: '13px',
    fontWeight: '500',
    fontFamily: FONT,
    borderRadius: '8px',
    cursor: 'pointer',
    border: `1px solid ${primary ? VIOLET : '#D9D9E3'}`,
    background: primary ? VIOLET : '#FFFFFF',
    color: primary ? '#FFFFFF' : '#1A1A2E',
  }, label);
  b.type = 'button';
  return b;
};

/** Shows the overlay; returns a function that removes it and gives focus back. */
export function showOverlay(doc: Document, actions: OverlayActions): () => void {
  const previousFocus = doc.activeElement as HTMLElement | null;

  const backdrop = el(doc, 'div', {
    position: 'fixed',
    inset: '0',
    zIndex: '2147483647',
    background: 'rgba(17, 17, 39, 0.72)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '24px',
  });
  const card = el(doc, 'div', {
    maxWidth: '360px',
    background: '#FFFFFF',
    borderRadius: '14px',
    padding: '24px',
    textAlign: 'center',
    fontFamily: FONT,
    boxShadow: '0 20px 60px rgba(0,0,0,.25)',
  });
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-modal', 'true');
  card.setAttribute('aria-labelledby', 'payvo-checkout-overlay-title');

  const title = el(doc, 'h2', { margin: '0 0 8px', fontSize: '17px', fontWeight: '600', color: '#1A1A2E' }, 'Finish paying in the Payvo window');
  title.id = 'payvo-checkout-overlay-title';
  const text = el(doc, 'p', { margin: '0 0 20px', fontSize: '14px', lineHeight: '1.5', color: '#5A5A72' }, "Don't see it? It may be behind this window.");
  const row = el(doc, 'div', { display: 'flex', gap: '8px', justifyContent: 'center' });
  const show = button(doc, 'Show payment window', true);
  const cancel = button(doc, 'Cancel', false);
  show.addEventListener('click', () => actions.focusPopup());
  cancel.addEventListener('click', () => actions.cancel());

  row.append(show, cancel);
  card.append(title, text, row);
  backdrop.append(card);
  doc.body.append(backdrop);
  show.focus();

  return () => {
    backdrop.remove();
    previousFocus?.focus?.();
  };
}
