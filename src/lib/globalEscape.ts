// ESC fecha a janela aberta por cima de tudo, em qualquer página.
// Janelas que já tratam o ESC fecham sozinhas; para as que não tratam, clicamos no botão de fechar dela.
const CLOSE_SELECTOR = [
  'button[aria-label^="Fechar" i]',
  'button[aria-label*="fechar" i]',
  'button[title^="Fechar" i]',
  'button[aria-label="Close" i]',
].join(',');
const CLOSE_TEXT = /^(fechar|voltar|cancelar)$/i;

function visible(el: Element): boolean {
  const r = (el as HTMLElement).getBoundingClientRect();
  if (r.width === 0 && r.height === 0) return false;
  const st = getComputedStyle(el as HTMLElement);
  return st.visibility !== 'hidden' && st.display !== 'none';
}

function topLayer(): HTMLElement | null {
  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"],[aria-modal="true"],dialog[open]')].filter(visible);
  if (dialogs.length) return dialogs[dialogs.length - 1];
  // Janelas antigas sem role="dialog": camada fixa que cobre a tela.
  const overlays = [...document.querySelectorAll<HTMLElement>('div.fixed.inset-0')].filter((el) => visible(el) && el.children.length > 0);
  return overlays.length ? overlays[overlays.length - 1] : null;
}

function findClose(layer: HTMLElement): HTMLElement | null {
  const byLabel = [...layer.querySelectorAll<HTMLElement>(CLOSE_SELECTOR)].find(visible);
  if (byLabel) return byLabel;
  const byText = [...layer.querySelectorAll<HTMLElement>('button')].find((b) => CLOSE_TEXT.test((b.textContent || '').trim()) && visible(b));
  if (byText) return byText;
  // Botão só com o ícone X (lucide).
  return [...layer.querySelectorAll<HTMLElement>('button')].find((b) => !b.textContent?.trim() && b.querySelector('svg.lucide-x') && visible(b)) || null;
}

let installed = false;
export function installGlobalEscapeClose(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    const layer = topLayer();
    if (!layer || layer.closest('[data-no-esc]')) return;
    // Dá tempo da própria janela tratar o ESC; se continuar aberta, fecha pelo botão.
    window.setTimeout(() => {
      if (!layer.isConnected || !visible(layer)) return;
      findClose(layer)?.click();
    }, 60);
  });
}
