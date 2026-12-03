# Plotline

A fast desktop graphing calculator (Electron + TypeScript + Canvas, MathLive for math input).

## Install

Download the file for your system from the **[latest release](https://github.com/lains-blank/plotline/releases/latest)**.
Plotline isn't signed with a paid certificate, so each system asks once whether you trust it.

### Windows
1. Download `Plotline-Setup-x.y.z.exe` and run it. It installs for your user only (no admin prompt)
   and adds Start-menu and desktop shortcuts.
2. If Windows shows *"Windows protected your PC"*, click **More info → Run anyway**.

### macOS (Apple Silicon and Intel)
1. Download `Plotline-x.y.z.dmg`, open it and drag **Plotline** into **Applications**.
2. Open Plotline once. macOS says it can't check it for malicious software; click **Done**.
3. Open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to
   *"Plotline" was blocked*, then confirm. After that it opens normally.

   (Or skip steps 2–3 by running `xattr -dr com.apple.quarantine /Applications/Plotline.app` in Terminal.)

Or install from Terminal in one step (no warning):
```bash
curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | sh
```

### Linux (x86-64)
One command, no root needed. It adds the `plotline` command, a menu entry and the `.plotline` file type:
```bash
curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | sh
```
Or download a package:
- **Ubuntu / Debian:** `sudo apt install ./plotline_x.y.z_amd64.deb`
- **Any distribution:** `Plotline-x.y.z.AppImage`, then `chmod +x Plotline-*.AppImage` and run it.
  If it says *"AppImages require FUSE"*, install FUSE 2 (`sudo apt install libfuse2t64` on Ubuntu 24.04+)
  or use the command above, which doesn't need it.

Plotline checks GitHub once per launch for a newer version and shows a small notice when there is
one. Turn it off under **Graph settings → Check for new versions** (it stays off for every graph).

## Develop

Requires Node.js 22 or newer.

```bash
npm ci                   # install dependencies
npm start                # build + run from source
npm run dev              # browser dev server at http://localhost:5199
npm test                 # unit tests
npm run dist             # Linux folder build in release/linux-unpacked (offline; verifies the packaged files)
npm run dist:linux       # AppImage + .deb   (dist:win and dist:mac build on those systems)
```

## Releasing

1. Bump `version` in `package.json` and commit.
2. Tag and push: `git tag vX.Y.Z && git push origin main vX.Y.Z`
3. The **Release** workflow tests, builds the installers on Windows, macOS and Linux, launches each
   once, and publishes them on a GitHub Release. The tag must match `package.json`'s version.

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
- **Desktop**: Windows, macOS and Linux installers, `.plotline` file association, update notice
- **Graph**: pan/zoom/pinch, trace, points of interest (intercepts, extrema, intersections; double-click one to
  save it as a point), draggable points, ≤/≥ toggle for inequalities, `.plotline` file association,
  π-labeled axis, degrees mode, dark mode, PNG export, save/open `.plotline` files, undo/redo, autosave

## Layout

- `src/math/` — LaTeX parser, typed compiler (AST → JS), symbolic differentiation, runtime library
- `src/engine.ts` — dependency resolution, classification of expressions into graphs, regressions, tables
- `src/graph/` — adaptive samplers, marching squares, canvas renderer and interaction
- `src/ui/`, `src/app.ts` — expression list, popovers, app controller
- `electron/` — main process (menus, file dialogs)
