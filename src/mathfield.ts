// MathLive setup
import { MathfieldElement } from 'mathlive';
import { FUNCTION_NAMES } from './math/names';

const STANDARD = new Set(['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'sinh', 'cosh', 'tanh', 'coth', 'arcsin', 'arccos', 'arctan', 'ln', 'log', 'exp', 'min', 'max', 'gcd']);

let configured = false;
let shortcuts: Record<string, string> = {};

export function configureMathLive() {
  if (configured) return;
  configured = true;
  MathfieldElement.fontsDirectory = new URL('./fonts/', document.baseURI).href;
  MathfieldElement.soundsDirectory = null;
  MathfieldElement.plonkSound = null;
  MathfieldElement.keypressSound = null;
  shortcuts = {
    pi: '\\pi',
    tau: '\\tau',
    theta: '\\theta',
    alpha: '\\alpha',
    beta: '\\beta',
    gamma: '\\gamma',
    delta: '\\delta',
    Delta: '\\Delta',
    epsilon: '\\epsilon',
    lambda: '\\lambda',
    mu: '\\mu',
    sigma: '\\sigma',
    phi: '\\phi',
    omega: '\\omega',
    rho: '\\rho',
    infty: '\\infty',
    infinity: '\\infty',
    sqrt: '\\sqrt{#0}',
    cbrt: '\\sqrt[3]{#0}',
    nthroot: '\\sqrt[#?]{#0}',
    sum: '\\sum_{#?}^{#?}',
    prod: '\\prod_{#?}^{#?}',
    int: '\\int_{#?}^{#?}',
    '<=': '\\le',
    '>=': '\\ge',
    '->': '\\to',
    '*': '\\cdot',
    for: '\\operatorname{for}',
  };
  for (const f of FUNCTION_NAMES) {
    if (f === 'sqrt' || f === 'cbrt' || f === 'nthroot') continue;
    shortcuts[f] = STANDARD.has(f) ? `\\${f}` : `\\operatorname{${f}}`;
  }
  if (window.mathVirtualKeyboard) {
    window.mathVirtualKeyboard.layouts = ['numeric', 'symbols', 'alphabetic', 'greek'];
  }
}

export function createMathField(latex: string, placeholder = ''): MathfieldElement {
  configureMathLive();
  const mf = new MathfieldElement();
  // MathLive only accepts these once the element is mounted in the DOM
  const apply = () => {
    mf.smartFence = true;
    mf.smartSuperscript = true;
    mf.smartMode = false;
    mf.popoverPolicy = 'off';
    mf.mathVirtualKeyboardPolicy = 'manual';
    mf.inlineShortcuts = shortcuts;
    mf.inlineShortcutTimeout = 0;
    mf.scriptDepth = 6;
    mf.removeExtraneousParentheses = false;
    try {
      mf.menuItems = [];
    } catch {
      /* not supported */
    }
  };
  mf.addEventListener('mount', apply, { once: true });
  if (placeholder) mf.setAttribute('placeholder', placeholder);
  mf.value = latex;
  installSubscriptExit(mf);
  installComparisonKeys(mf);
  return mf;
}

export function setFieldValue(mf: MathfieldElement, latex: string) {
  if (mf.value === latex) return;
  mf.setValue(latex, { silenceNotifications: true });
}

/** True when the caret is inside a subscript (x_{1|}) */
function inSubscript(mf: MathfieldElement): boolean {
  try {
    const model = (mf as any)._mathfield?.model;
    const atom = model?.at(model.position);
    return atom?.parentBranch === 'subscript';
  } catch {
    return false;
  }
}

/** Desmos-style subscripts: typing a non-alphanumeric character leaves the subscript first */
export function installSubscriptExit(mf: MathfieldElement) {
  mf.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || /[A-Za-z0-9.]/.test(e.key)) return;
      if (inSubscript(mf)) mf.executeCommand('moveAfterParent');
    },
    { capture: true },
  );
}

/** Typing "=" right after "<" or ">" turns it into ≤ / ≥ (independent of shortcut timing) */
export function installComparisonKeys(mf: MathfieldElement) {
  mf.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key !== '=' || e.ctrlKey || e.metaKey || e.altKey) return;
      let prev = '';
      try {
        if (mf.position > 0) prev = mf.getValue(mf.position - 1, mf.position, 'latex').trim();
      } catch {
        return;
      }
      const rep = prev === '<' || prev === '\\lt' ? '\\le' : prev === '>' || prev === '\\gt' ? '\\ge' : '';
      if (!rep) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      mf.executeCommand('deleteBackward');
      mf.insert(rep, { format: 'latex' });
      mf.dispatchEvent(new Event('input', { bubbles: true }));
    },
    { capture: true },
  );
}
