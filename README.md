# Plotline

A fast desktop graphing calculator (Electron + TypeScript + Canvas, MathLive for math input).

## Run

```bash
plotline                 # installed launcher (also in your app menu)
npm start                # build + run from source
npm run dev              # browser dev server at http://localhost:5199
npm test                 # math engine unit tests
npm run dist             # package to release/linux-unpacked (offline; verifies the packaged files)
```

Node lives in `~/.local/node/bin` (add it to PATH to use npm).

## Features

- **Graphs**: `y=f(x)`, `x=f(y)`, implicit `F(x,y)=G(x,y)`, polar `r=f(θ)`, parametric `(f(t), g(t))`,
  points, point lists, `polygon(...)`
- **Inequalities**: shaded regions (explicit and implicit), dashed strict boundaries, chained `a<y<b`
- **Definitions**: variables → sliders (animate: loop/bounce/once, step, speed), functions `f(x)=…`
- **Calculus**: symbolic derivatives `f'(x)`, `d/dx`, numeric integrals (Gauss–Kronrod, infinite bounds), Σ and Π
- **Lists**: `[1...10]`, `[a,b,...,c]`, comprehensions, indexing/filtering, broadcasting `y=[1,2,3]x`
- **Tables**: editable columns, computed columns (`f(x_1)`), points/lines, "Create table" from a function;
  paste data from a spreadsheet/CSV to create a table (or fill cells), up to 5,000 rows
- **Regressions**: the table's Regression button fits linear, quadratic, cubic, quartic, exponential,
  logarithmic, power, logistic or sinusoidal models (switch with the Model menu); or type any model
  `y_1 ~ …` with free parameters. Linear-in-parameter models are solved exactly; others use
  Levenberg–Marquardt with data-driven starting guesses. Shows R².
- **Statistics**: mean, median, stdev(p), var(p), mad, quartile, quantile, cov, corr, sort, unique, join, normalpdf/cdf…
- **Graph**: pan/zoom/pinch, trace, points of interest (intercepts, extrema, intersections; double-click one to
  save it as a point), draggable points, ≤/≥ toggle for inequalities, `.plotline` file association,
  π-labeled axis, degrees mode, dark mode, PNG export, save/open `.plotline` files, undo/redo, autosave

## Layout

- `src/math/` — LaTeX parser, typed compiler (AST → JS), symbolic differentiation, runtime library
- `src/engine.ts` — dependency resolution, classification of expressions into graphs, regressions, tables
- `src/graph/` — adaptive samplers, marching squares, canvas renderer and interaction
- `src/ui/`, `src/app.ts` — expression list, popovers, app controller
- `electron/` — main process (menus, file dialogs)
