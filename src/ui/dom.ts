// Tiny DOM helpers + popovers/modals
type Child = Node | string | null | undefined | false;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, any> = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'string') el.setAttribute('style', v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k in el && typeof v !== 'string') (el as any)[k] = v;
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

export function svg(path: string, size = 18, extra = ''): SVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" ${extra}>${path}</svg>`;
  return t.content.firstElementChild as SVGElement;
}

export const ICONS = {
  close: '<path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
  warn: '<path d="M12 3 1.8 20.5h20.4z" fill="currentColor"/><path d="M12 9.5v5M12 17.3v.4" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/>',
  table: '<rect x="3.5" y="4.5" width="17" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 9.5h17M10 4.5v15" stroke="currentColor" stroke-width="1.8"/>',
  note: '<path d="M5 6h14M5 11h14M5 16h9" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  expr: '<text x="4" y="17" font-size="15" font-style="italic" font-family="serif" fill="currentColor">f(x)</text>',
  gear: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
};

let activePopover: { el: HTMLElement; close: () => void } | null = null;

export function closePopover() {
  activePopover?.close();
}

/** Open a floating popover next to an anchor element */
export function openPopover(anchor: HTMLElement | DOMRect, content: HTMLElement, placement: 'right' | 'below' | 'left' = 'right', onClose?: () => void): () => void {
  closePopover();
  const root = document.getElementById('popover-root')!;
  const pop = h('div', { class: 'popover' }, content);
  root.append(pop);
  const r = anchor instanceof HTMLElement ? anchor.getBoundingClientRect() : anchor;
  const pr = pop.getBoundingClientRect();
  let x: number, y: number;
  if (placement === 'right') {
    x = r.right + 8;
    y = r.top - 4;
  } else if (placement === 'left') {
    x = r.left - pr.width - 8;
    y = r.top;
  } else {
    x = r.left;
    y = r.bottom + 6;
  }
  x = Math.max(6, Math.min(x, window.innerWidth - pr.width - 6));
  y = Math.max(6, Math.min(y, window.innerHeight - pr.height - 6));
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
  const onDown = (e: PointerEvent) => {
    const t = e.target as Node;
    if (pop.contains(t)) return;
    if (anchor instanceof HTMLElement && anchor.contains(t)) {
      e.stopPropagation();
    }
    close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close();
  };
  const close = () => {
    if (!pop.isConnected) return;
    pop.remove();
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
    if (activePopover?.el === pop) activePopover = null;
    onClose?.();
  };
  setTimeout(() => {
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
  });
  activePopover = { el: pop, close };
  return close;
}

export function menu(items: ({ label: string; icon?: string; kbd?: string; action: () => void } | 'sep')[]): HTMLElement {
  const m = h('div', { class: 'menu' });
  for (const it of items) {
    if (it === 'sep') {
      m.append(h('hr'));
      continue;
    }
    const b = h('button', { onclick: () => (closePopover(), it.action()) }, it.icon ? svg(it.icon, 18) : null, it.label, it.kbd ? h('span', { class: 'kbd' }, it.kbd) : null);
    m.append(b);
  }
  return m;
}

export function openModal(content: HTMLElement): () => void {
  const back = h('div', { class: 'modal-back' });
  const modal = h('div', { class: 'modal' }, content);
  back.append(modal);
  const close = () => {
    back.remove();
    document.removeEventListener('keydown', onKey, true);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  back.addEventListener('pointerdown', (e) => {
    if (e.target === back) close();
  });
  document.addEventListener('keydown', onKey, true);
  document.body.append(back);
  return close;
}

let toastTimer = 0;
export function toast(msg: string) {
  const t = document.getElementById('toast')!;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 2200);
}
