# Cross-platform Support and Easy Install Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship Plotline as installers for Windows, macOS and Linux, built by GitHub Actions and published on a public GitHub Release, with a one-line install script and an in-app "new version available" notice.

**Architecture:** electron-builder targets per OS in `package.json`; small testable modules for the OS-specific pieces (menu template, argv parsing, shortcut labels, update check); two GitHub Actions workflows (tests on push; build + smoke-launch + release on `v*` tags); a POSIX `install.sh` for Linux/macOS.

**Tech Stack:** Electron 45, electron-builder 26, Vite, TypeScript, Vitest, GitHub Actions, POSIX sh.

**Spec:** `docs/superpowers/specs/2026-12-02-cross-platform-install-design.md`

## Global Constraints

- Windows x64 NSIS one-click per-user installer named `Plotline-Setup-${version}.exe`; no admin prompt.
- macOS one universal `.dmg` named `Plotline-${version}.dmg`, ad-hoc signed.
- Linux x64 `.AppImage` and `.deb`.
- `.plotline` file association (`application/x-plotline`) on all three OSes.
- Version starts at `1.0.0`; release tag `v<version>` must equal `package.json` version.
- Nothing private in the repo or releases: deb maintainer is `lains-blank <254365850+lains-blank@users.noreply.github.com>`.
- Never touch `~/.config/plotline`; every local launch/test of the app uses `--user-data-dir=<scratch>`, every install-script test uses a temporary `HOME`.
- Local `npm run dist` (Linux folder build, offline, byte-verified) must keep working.
- Update check contacts only `https://api.github.com/repos/lains-blank/plotline/releases/latest`, at most once per launch, silent on any failure, can be turned off in Graph settings.

## Review Focus

1. macOS first launch of the downloaded, unsigned dmg → opens after the README step; `install.sh` clears quarantine so it opens directly. (Task 5: mac CI job runs `install.sh --from` on the built dmg and asserts the app exists with no quarantine attribute.)
2. Double-clicking `C:\Users\Name With Space\My graph.plotline` on Windows, with or without Plotline already open → that file opens. (Task 2: `fileFromArgv` test with Windows argv containing spaces, packaged and unpackaged.)
3. Update check offline, rate-limited (HTTP 403) or with a malformed response → no notice, no error, startup not delayed. (Task 3 tests.)
4. Running `install.sh` twice (upgrade) → one menu entry, new binary replaces old; unsupported OS/arch → clear message, non-zero exit, nothing written. (Task 5 tests.)
5. A tag whose version doesn't match `package.json` → release job fails before building. (Task 4: `check-version.cjs` tests.)

---

### Task 1: Per-OS packaging config and sharp icon

**Files:**
- Modify: `package.json` (`build` section, `scripts`)
- Modify: `scripts/package.cjs` (pass Electron dist via CLI)
- Create: `scripts/make-icon.py` (moves the existing icon drawing into the repo; renders 1024 px)
- Modify: `build/icon.png` (1024×1024)
- Test: `tests/build-config.test.ts`

**Interfaces:**
- Produces: npm scripts `dist` (local Linux folder, unchanged behavior), `dist:linux` (AppImage+deb), `dist:win` (nsis), `dist:mac` (dmg universal); artifacts in `release/`.

- [ ] **Step 1: Write the failing test** `tests/build-config.test.ts` reading `package.json`:
  - `build.electronDist` is undefined (it must not be in shared config).
  - `build.win.target` deep-equals `[{ target: 'nsis', arch: ['x64'] }]`; `build.nsis.oneClick === true`, `build.nsis.perMachine === false`; `build.win.artifactName === 'Plotline-Setup-${version}.${ext}'`.
  - `build.mac.target` deep-equals `[{ target: 'dmg', arch: ['universal'] }]`; `build.dmg.artifactName === 'Plotline-${version}.${ext}'`.
  - `build.linux.target` deep-equals `[{ target: 'AppImage', arch: ['x64'] }, { target: 'deb', arch: ['x64'] }]`; `build.deb` maintainer string equals the Global Constraints value (via `build.linux.maintainer`).
  - `build.fileAssociations[0]` has `ext: 'plotline'`, `mimeType: 'application/x-plotline'`.
  - `scripts.dist === 'vite build && node scripts/package.cjs'`; `scripts['dist:win']`, `['dist:mac']`, `['dist:linux']` each start with `vite build && electron-builder`.
  - `build/icon.png` PNG header width and height are both 1024.
- [ ] **Step 2: Run** `npx vitest run tests/build-config.test.ts` → FAIL (electronDist defined, targets missing).
- [ ] **Step 3: Implement** the config above. Also: `build.mac.category = 'public.app-category.education'`, `build.mac.identity = '-'` (ad-hoc), `build.nsis.createDesktopShortcut = true`, `build.linux.category = 'Education'`, `build.icon = 'build/icon.png'`, `build.files` add `electron/*.cjs`. In `scripts/package.cjs` pass `-c.electronDist=node_modules/electron/dist` and keep `--linux dir`. `scripts/make-icon.py` renders the existing design (rounded dark tile, grid, axes, blue sine + red parabola) at 1024 and writes `build/icon.png`.
- [ ] **Step 4: Run** the test → PASS; `npm run build` → exits 0.
- [ ] **Step 5: Verify locally** `npm run dist` prints `✓ packaged app verified`; `npm run dist:linux` produces `release/Plotline-1.0.0.AppImage` and `release/plotline_1.0.0_amd64.deb`; `dpkg-deb -I` shows the maintainer above and `dpkg-deb -c` lists `usr/share/applications/plotline.desktop`; `PLOTLINE_SMOKE=<scratch>/a.png release/Plotline-1.0.0.AppImage --user-data-dir=<scratch>/p` prints `smoke: captured`.
- [ ] **Step 6: Commit** `build: per-OS installer targets and 1024px icon`.

### Task 2: Native behavior on macOS and Windows

**Files:**
- Create: `electron/menu.cjs`, `electron/args.cjs`
- Modify: `electron/main.cjs` (use both modules)
- Create: `src/platform.ts`
- Modify: `index.html` titles stay as `Ctrl+…` text; `src/app.ts` rewrites them at startup; `src/ui/panels.ts` Help rows use `shortcutLabel`
- Test: `tests/menu.test.ts`, `tests/args.test.ts`, `tests/platform.test.ts`

**Interfaces:**
- Produces: `buildMenuTemplate(platform: string, isDev: boolean, send: (cmd: string) => void): MenuItemConstructorOptions[]` (CommonJS, no `electron` import — roles and labels only); `fileFromArgv(argv: string[], cwd: string, isPackaged: boolean): string | null` (CommonJS, uses `path.resolve` of the given platform's path module: `path.win32` when an arg looks like `C:\` or `\\`); `shortcutLabel(text: string, mac: boolean): string` and `isMac(): boolean` in `src/platform.ts`.

- [ ] **Step 1: Write failing tests:**
  - `menu.test.ts`: for `'darwin'`, first item has `role: 'appMenu'`, a `{ role: 'windowMenu' }` exists, and the File submenu contains no `role: 'quit'`; for `'linux'` and `'win32'`, no `appMenu`, File contains `role: 'quit'`; every platform's File menu has items labelled `New Graph`, `Open…`, `Save`, `Save As…`, `Export Image…`; Undo/Redo keep `registerAccelerator: false`.
  - `args.test.ts`: packaged Windows argv `['C:\\Program Files\\Plotline\\Plotline.exe', 'C:\\Users\\Name With Space\\My graph.plotline']` → that path; dev argv `['electron', '.', 'graph.plotline']` with cwd `/home/u/p` → `/home/u/p/graph.plotline`; `file:///home/u/My%20graph.plotline` → `/home/u/My graph.plotline`; flags like `--user-data-dir=/x` and non-`.plotline/.json` args → `null`; macOS `-psn_0_123` arg ignored.
  - `platform.test.ts`: `shortcutLabel('Redo (Ctrl+Shift+Z)', true) === 'Redo (⇧⌘Z)'`, `shortcutLabel('Open (Ctrl+O)', true) === 'Open (⌘O)'`, `shortcutLabel('Ctrl+B / Ctrl+K', true) === '⌘B / ⌘K'`, `shortcutLabel('Open (Ctrl+O)', false) === 'Open (Ctrl+O)'`.
- [ ] **Step 2: Run** `npx vitest run tests/menu.test.ts tests/args.test.ts tests/platform.test.ts` → FAIL (modules missing).
- [ ] **Step 3: Implement** the three modules; `main.cjs` builds the menu with `Menu.buildFromTemplate(buildMenuTemplate(process.platform, isDev, send))` and uses `fileFromArgv(argv, cwd, app.isPackaged)`; `app.ts` applies `shortcutLabel` to every `[title]` under `#app` when `isMac()` (`navigator.platform` or `navigator.userAgentData.platform` contains `Mac`); Help table uses `shortcutLabel`. Vitest config `test.include` stays `tests/**/*.test.ts`; `.cjs` modules are imported via `createRequire`.
- [ ] **Step 4: Run** the three tests → PASS; full `npx vitest run` → all pass; `npx tsc --noEmit -p .` → no errors.
- [ ] **Step 5: Verify** `npm run dist` then a smoke launch with `--user-data-dir=<scratch>` prints `smoke: captured`; opening `<scratch>/My graph.plotline` via argv in smoke mode shows that graph's title in the capture.
- [ ] **Step 6: Commit** `feat: native menus on macOS, platform shortcut labels, robust file args`.

### Task 3: "New version available" notice

**Files:**
- Create: `src/update.ts`
- Modify: `src/types.ts` (`Settings.checkUpdates: boolean`), `src/doc.ts` (default `true`), `src/ui/panels.ts` (checkbox "Check for new versions" under Appearance), `src/app.ts` (run once after startup), `vite.config.ts` (`define: { __APP_VERSION__: JSON.stringify(pkg.version) }`), `src/vite-env.d.ts` (declare `__APP_VERSION__: string`)
- Test: `tests/update.test.ts`

**Interfaces:**
- Produces: `compareVersions(a: string, b: string): number` (semver core, leading `v` ignored; returns -1/0/1); `checkForUpdate(current: string, fetchFn: typeof fetch, timeoutMs = 5000): Promise<{ version: string; url: string } | null>`; `RELEASES_API = 'https://api.github.com/repos/lains-blank/plotline/releases/latest'`.

- [ ] **Step 1: Write failing tests** `tests/update.test.ts`:
  - `compareVersions('1.0.0','1.0.1') === -1`, `('v1.2.0','1.10.0') === -1`, `('2.0.0','1.9.9') === 1`, `('1.0.0','v1.0.0') === 0`.
  - fake fetch returning `{ tag_name: 'v1.2.0', html_url: 'https://github.com/lains-blank/plotline/releases/tag/v1.2.0', draft: false, prerelease: false }` with current `1.0.0` → `{ version: '1.2.0', url: <html_url> }`; same version → `null`; older → `null`; `prerelease: true` → `null`.
  - fetch rejects (offline) → `null`; response `status: 403` → `null`; JSON without `tag_name` → `null`; `html_url` not starting with `https://github.com/lains-blank/plotline/` → `null`; fetch that never resolves → `null` after `timeoutMs` (use 20 ms in test).
  - the fake fetch is called exactly once with `RELEASES_API`.
- [ ] **Step 2: Run** `npx vitest run tests/update.test.ts` → FAIL.
- [ ] **Step 3: Implement** `src/update.ts`; in `app.ts`, 3 s after startup and only when `settings.checkUpdates` and running inside the desktop app (`window.plotline` present), call `checkForUpdate(__APP_VERSION__, fetch)`; on a result show a persistent notice in `#toast` style with text `Plotline v<version> is available` and a `Download` button that calls `window.open(url)` (main process opens it in the browser), plus a close `×`.
- [ ] **Step 4: Run** tests → PASS; `npx tsc --noEmit -p .` clean.
- [ ] **Step 5: Verify in the browser pane** with `window.plotline` stubbed and `fetch` stubbed to return `v9.0.0`: notice appears with the link; with settings `checkUpdates: false`: no fetch call. Then remove stubs.
- [ ] **Step 6: Commit** `feat: notify when a newer release is available`.

### Task 4: CI and release workflows

**Files:**
- Create: `.github/workflows/ci.yml`, `.github/workflows/release.yml`, `scripts/check-version.cjs`
- Test: `tests/check-version.test.ts`

**Interfaces:**
- Consumes: npm scripts from Task 1; `PLOTLINE_SMOKE` env hook in `electron/main.cjs`.
- Produces: `checkVersion(tag: string, pkgVersion: string): string | null` (null = ok, else error message) exported from `scripts/check-version.cjs`, CLI `node scripts/check-version.cjs <tag>` exits 1 with that message.

- [ ] **Step 1: Write failing test:** `checkVersion('v1.0.0','1.0.0') === null`; `checkVersion('v1.0.1','1.0.0')` contains `v1.0.1` and `1.0.0`; `checkVersion('1.0.0','1.0.0')` is an error (tag must start with `v`).
- [ ] **Step 2: Run** `npx vitest run tests/check-version.test.ts` → FAIL; implement; → PASS.
- [ ] **Step 3: Write `ci.yml`:** on `push` and `pull_request`; ubuntu-latest; `actions/setup-node` with `node-version: lts/*` and npm cache; `npm ci`; `npx tsc --noEmit -p .`; `npx vitest run`.
- [ ] **Step 4: Write `release.yml`:** on `push: tags: ['v*']` and `workflow_dispatch`; `permissions: contents: write`.
  - job `test`: same as ci + `node scripts/check-version.cjs "$GITHUB_REF_NAME"` (skipped for manual runs).
  - job `build` (needs test), matrix `os: [ubuntu-latest, windows-latest, macos-latest]` with `script: dist:linux | dist:win | dist:mac`: `npm ci`, `npm run <script> -- --publish never`; smoke launch with `PLOTLINE_SMOKE=$RUNNER_TEMP/smoke-<os>.png` and `--user-data-dir=$RUNNER_TEMP/profile` (Linux: `xvfb-run -a release/linux-unpacked/plotline`; Windows: `release/win-unpacked/Plotline.exe`; macOS: `release/mac-universal/Plotline.app/Contents/MacOS/Plotline`), fail unless the PNG exists; macOS only: `codesign --verify --deep --strict release/mac-universal/Plotline.app`; upload `release/*.{exe,dmg,AppImage,deb}` and the smoke PNG with `actions/upload-artifact`.
  - job `release` (needs build, only on tag): download artifacts; `gh release create "$GITHUB_REF_NAME" <installers> --title "Plotline $GITHUB_REF_NAME" --generate-notes` with `GH_TOKEN: ${{ github.token }}`.
- [ ] **Step 5: Verify locally** both files parse: `python3 -c "import yaml,sys;[yaml.safe_load(open(f)) for f in sys.argv[1:]]" .github/workflows/*.yml` exits 0. (End-to-end verification happens in Task 6.)
- [ ] **Step 6: Commit** `ci: tests on push; build, smoke-launch and release installers on tags`.

### Task 5: One-line install script

**Files:**
- Create: `scripts/install.sh`
- Test: `tests/install.test.ts` (runs the script with a temp `HOME` via `child_process`, Linux only; skipped elsewhere)
- Modify: `.github/workflows/release.yml` (macOS build job: run `sh scripts/install.sh --from release/Plotline-<version>.dmg` with `HOME=$RUNNER_TEMP/home`, then assert `$HOME/Applications/Plotline.app` exists and `xattr -p com.apple.quarantine` on it fails)

**Interfaces:**
- Consumes: release asset names from Global Constraints; `RELEASES_API`.
- Produces: `install.sh [--from <local AppImage or dmg>]`; env overrides for tests only: `PLOTLINE_OS` (`Linux`/`Darwin`), `PLOTLINE_ARCH`.
  - Linux: `~/.local/bin/plotline` (the AppImage, executable), `~/.local/share/applications/plotline.desktop` (`Exec=<that path> %f`, `MimeType=application/x-plotline;`), `~/.local/share/icons/hicolor/512x512/apps/plotline.png`, `~/.local/share/mime/packages/plotline.xml`; runs `update-desktop-database`/`update-mime-database` only if present.
  - macOS: copies `Plotline.app` from the mounted dmg to `~/Applications`, removes `com.apple.quarantine`, detaches the dmg.
  - Without `--from`, downloads the matching asset of the latest release (curl, falling back to wget).

- [ ] **Step 1: Write failing tests** (temp HOME, `--from` a dummy executable file named `Plotline-1.0.0.AppImage`, `PLOTLINE_OS=Linux PLOTLINE_ARCH=x86_64`): files above exist; desktop file contains `MimeType=application/x-plotline;` and the absolute `Exec` path; running twice leaves exactly one `plotline*.desktop` and the binary equals the second `--from` file's contents; `PLOTLINE_ARCH=riscv64` → exit code ≠ 0, stderr mentions the architecture, nothing created under HOME; `PLOTLINE_OS=FreeBSD` → same.
- [ ] **Step 2: Run** `npx vitest run tests/install.test.ts` → FAIL.
- [ ] **Step 3: Implement** `scripts/install.sh` (POSIX `sh`, `set -eu`); icon comes from `raw.githubusercontent.com/lains-blank/plotline/v<version>/build/icon.png` when downloading, or is extracted with `--appimage-extract` only when `--from` points to a real AppImage (skip icon if unavailable).
- [ ] **Step 4: Run** tests → PASS; `sh -n scripts/install.sh` → exit 0.
- [ ] **Step 5: Verify** with the real AppImage from Task 1 in a temp HOME: `HOME=<scratch>/home sh scripts/install.sh --from release/Plotline-1.0.0.AppImage`, then smoke-launch `<scratch>/home/.local/bin/plotline --user-data-dir=<scratch>/p` → `smoke: captured`.
- [ ] **Step 6: Commit** `feat: one-line installer for Linux and macOS`.

### Task 6: Docs, go public, release v1.0.0

**Files:**
- Modify: `README.md` (sections "Install" and "Releasing")

- [ ] **Step 1: Write README "Install"** — per OS: download link pattern `https://github.com/lains-blank/plotline/releases/latest`; Windows: run `Plotline-Setup-x.y.z.exe`, on "Windows protected your PC" click *More info → Run anyway*; macOS: open the dmg, drag to Applications, first launch *right-click → Open* (or `xattr -dr com.apple.quarantine /Applications/Plotline.app`); Linux: AppImage (`chmod +x`, run) or `sudo apt install ./plotline_x.y.z_amd64.deb`; one-liner `curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | sh`. "Releasing": bump `version` in `package.json`, commit, `git tag vX.Y.Z && git push --tags`.
- [ ] **Step 2: Commit and push** to `main`; confirm `ci.yml` run passes (`gh run watch` on the latest run → success).
- [ ] **Step 3: Make the repo public** `gh repo edit lains-blank/plotline --visibility public --accept-visibility-change-consequences`; verify `gh repo view --json visibility` → `PUBLIC`.
- [ ] **Step 4: Release** `git tag v1.0.0 && git push origin v1.0.0`; watch `release.yml` → all jobs succeed; `gh release view v1.0.0 --json assets` lists `Plotline-Setup-1.0.0.exe`, `Plotline-1.0.0.dmg`, `Plotline-1.0.0.AppImage`, `plotline_1.0.0_amd64.deb`; download the three smoke screenshots from the run artifacts and view them (each shows the Plotline window).
- [ ] **Step 5: Verify public install** in a temp HOME: `curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | HOME=<scratch>/home sh` → installs; smoke-launch it → `smoke: captured`. Release asset URL fetched without auth returns HTTP 200.
- [ ] **Step 6: Commit** any README fixes found while verifying; push.
