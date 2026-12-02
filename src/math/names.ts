// Known function names (for parsing letter runs into function tokens)

export const TRIG = ['sin', 'cos', 'tan', 'sec', 'csc', 'cot'];
export const INV_TRIG = ['arcsin', 'arccos', 'arctan', 'arcsec', 'arccsc', 'arccot'];
export const HYP = ['sinh', 'cosh', 'tanh', 'sech', 'csch', 'coth'];
export const INV_HYP = ['arcsinh', 'arccosh', 'arctanh', 'arcsech', 'arccsch', 'arccoth'];

export const FUNCTION_NAMES = [
  ...TRIG,
  ...INV_TRIG,
  ...HYP,
  ...INV_HYP,
  'arsinh', 'arcosh', 'artanh',
  'ln', 'log', 'exp', 'sqrt', 'cbrt', 'nthroot', 'abs', 'sign', 'sgn', 'floor', 'ceil', 'round', 'mod', 'gcd', 'lcm',
  'min', 'max', 'mean', 'median', 'total', 'length', 'count', 'stdev', 'stddev', 'stdevp', 'var', 'variance', 'varp',
  'mad', 'cov', 'corr', 'quartile', 'quantile', 'sort', 'unique', 'join', 'reverse', 'nCr', 'nPr', 'erf',
  'distance', 'midpoint', 'polygon', 'factorial', 'trunc', 'normalpdf', 'normalcdf',
  'cumsum',
];

export const FUNCTION_SET = new Set(FUNCTION_NAMES);

/** Letter-run words recognized as identifiers or keywords when typed as plain letters */
export const WORD_IDS: Record<string, string> = {
  pi: 'pi',
  tau: 'tau',
  theta: 'theta',
  phi: 'phi',
  alpha: 'alpha',
  beta: 'beta',
  infty: 'infty',
  infinity: 'infty',
};
export const KEYWORDS = new Set(['for']);

export const GREEK = new Set([
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'varepsilon', 'zeta', 'eta', 'theta', 'vartheta', 'iota', 'kappa',
  'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'varrho', 'sigma', 'varsigma', 'tau', 'upsilon', 'phi', 'varphi', 'chi',
  'psi', 'omega', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon', 'Phi', 'Psi', 'Omega',
]);

/** Pretty display names for identifiers */
export function displayName(name: string): string {
  const greek: Record<string, string> = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ',
    vartheta: 'ϑ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ', pi: 'π', rho: 'ρ', sigma: 'σ',
    tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω', Gamma: 'Γ', Delta: 'Δ',
    Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  };
  const [base, sub] = name.split('_');
  const b = greek[base] ?? base;
  return sub !== undefined ? `${b}${sub.replace(/\d/g, (d) => '₀₁₂₃₄₅₆₇₈₉'[+d])}` : b;
}

/** LaTeX for an identifier name */
export function nameToLatex(name: string): string {
  const [base, sub] = name.split('_');
  const b = GREEK.has(base) ? `\\${base}` : base;
  return sub !== undefined ? `${b}_{${sub}}` : b;
}
