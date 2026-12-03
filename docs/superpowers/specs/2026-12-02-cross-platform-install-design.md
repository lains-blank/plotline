# Cross-platform support and easy install — design

## Intent

Plotline currently runs only on Linux, installed by hand on one machine. It should run on
Windows, macOS and Linux, and installing it should take one download and a double-click (or
one terminal command). It's mainly for the owner across their own computers, and possibly for
a few people they know, so downloads must work without a GitHub account.

## Goals

- Installers for **Windows** (x64), **macOS** (Apple Silicon and Intel) and **Linux** (x64), built
  automatically by GitHub Actions on real machines of each OS and attached to a GitHub Release.
- Installing needs no admin rights, sets up a menu/Start/Launchpad entry, and registers the
  `.plotline` file type, so double-clicking a graph opens Plotline.
- One place to get it: the repo's Releases page, linked from a README "Install" section with
  per-OS steps, plus a one-line install command for Linux and macOS.
- The app behaves natively on each OS (macOS app menu, ⌘ in shortcut hints).
- Publishing a new version is: bump the version, push a tag.

## Non-goals

- Code signing / notarization (paid certificates). Unsigned-app warnings stay; the README
  explains the one-time "allow it" step for each OS.
- App stores and package managers (Microsoft Store, Mac App Store, Homebrew, winget, Flathub).
- Fully automatic background updates (macOS can't auto-update unsigned apps anyway).
- ARM builds for Windows/Linux (Windows on ARM runs the x64 installer under emulation).

## Anti-goals (failure even if it "works")

- Installers that need admin/root, or that only work on the build machine.
- Anything private in the public repo or the release files (real email address, local paths).
- Breaking the owner's current Linux install or autosaved graphs (`~/.config/plotline` is never
  touched by builds, tests or install scripts).
- A release that ships with untested installers: each OS's build is launched once in CI before
  the release is published.

## Constraints

- Development machine is Linux: Windows/macOS installers can only be built and checked in CI.
- npm 11 blocks dependency install scripts; Electron's binary download can't be relied on in CI,
  so CI lets electron-builder fetch Electron itself.
- The existing offline `npm run dist` (Linux folder build, byte-for-byte verified) keeps working
  for local testing.

## Approaches (decided)

1. **Public repo + installers built by GitHub Actions on each OS** — *chosen.* Free CI for public
   repos, downloads without a GitHub account, one release page. Code becomes visible (owner: "no
   need to hide the code").
2. Private code + separate public downloads repo — rejected: needs an access token that expires,
   uses paid CI minutes (macOS at 10×), only worth it to hide code.
3. Building installers locally and sharing files by hand — rejected: a macOS installer can't be
   built on Linux.

## Design

**Packaging (electron-builder, `package.json` → `build`)**
- Windows: NSIS one-click installer, per-user (no admin), Start-menu + desktop shortcut,
  `Plotline-Setup-<version>.exe`.
- macOS: one universal `.dmg` (Apple Silicon + Intel) — one file is simpler for people than
  choosing a chip; ad-hoc signed so it launches on Apple Silicon. `Plotline-<version>.dmg`.
- Linux: `.AppImage` (any distro) and `.deb` (Ubuntu/Debian; installs menu entry + file type).
- `.plotline` file association on all three; app icon regenerated at 1024 px from the same
  drawing so macOS/Windows icons are sharp.
- The Linux-only `electronDist` setting moves out of shared config into the local
  `scripts/package.cjs`, so CI builds use the right Electron for each OS.

**App changes**
- macOS: standard app menu (About, Hide, Quit) and Window menu; File menu without Quit there.
- Shortcut hints in tooltips and Help show ⌘/⇧ on macOS, Ctrl elsewhere.
- *Proposal (owner may drop it):* a once-per-launch check of the latest GitHub release; if newer,
  a small "Plotline vX is available — Download" notice linking to the release page. Can be turned
  off in Graph settings; silent when offline. It contacts api.github.com only.

**CI (`.github/workflows/`)**
- `ci.yml`: on every push — install, typecheck, unit tests.
- `release.yml`: on a `v*` tag (or manual run) — tests, then a build matrix on ubuntu, windows
  and macos; each job builds its installers and launches the built app once with the existing
  `PLOTLINE_SMOKE` capture (Linux under a virtual display), uploading the screenshot as a build
  artifact; then one job creates the GitHub Release for the tag with all installers attached.

**Install scripts**
- `scripts/install.sh` (Linux + macOS, `curl … | sh`): finds the latest release via the public
  API. Linux: installs the AppImage to `~/.local/bin/plotline`, plus menu entry, icon and
  `.plotline` file type (like the current manual setup). macOS: copies Plotline.app from the dmg
  into `~/Applications` (no admin) and clears the download-quarantine flag so it opens without
  the Gatekeeper block.
- Windows: download link in the README (the installer is already one click).

**Release & docs**
- README "Install" section (per OS, with the unsigned-app steps) and "Releasing" section.
- Make the repo public, then release `v1.0.0`.

## Builder's calls (made, can be revisited)

- x64 only for Windows/Linux; universal dmg for macOS.
- Ad-hoc signing on macOS (check in CI that the app is signed and launches).
- Version starts at `1.0.0`; the tag must match `package.json`'s version (CI checks).
- `deb` maintainer field uses the GitHub no-reply address.
- The owner's current Linux install stays as is; switching it to the AppImage via
  `install.sh` is optional.
