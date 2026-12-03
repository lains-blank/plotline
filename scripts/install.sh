#!/bin/sh
# Install Plotline for the current user (no admin rights needed).
#
#   curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | sh
#
# Linux: unpacks the latest AppImage into ~/.local/share/plotline (no FUSE needed), adds the
#        `plotline` command, a menu entry, the icon and the .plotline file type.
# macOS: copies Plotline.app from the latest dmg into ~/Applications and clears the download
#        quarantine so it opens without the "unidentified developer" block.
# Options: --from <file>  install from a downloaded AppImage or dmg instead of the latest release
set -eu

REPO="lains-blank/plotline"
API="${PLOTLINE_API:-https://api.github.com/repos/$REPO/releases/latest}"
PAGE="https://github.com/$REPO/releases/latest"

say() { printf '%s\n' "$*"; }
die() { printf 'plotline install: %s\n' "$*" >&2; exit 1; }
usage() {
  cat <<'EOF'
Install Plotline for the current user (no admin rights needed).

  curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | sh
  curl -fsSL https://raw.githubusercontent.com/lains-blank/plotline/main/scripts/install.sh | sh -s -- --from FILE

Options:
  --from FILE   install from a downloaded AppImage (Linux) or dmg (macOS) instead of the latest release
  -h, --help    show this help
EOF
}

FROM=""
while [ $# -gt 0 ]; do
  case "$1" in
    --from) [ $# -ge 2 ] || die "--from needs a file"; FROM="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

OS="${PLOTLINE_OS:-$(uname -s)}"
ARCH="${PLOTLINE_ARCH:-$(uname -m)}"
case "$OS" in
  Linux)
    case "$ARCH" in
      x86_64|amd64) EXT="AppImage" ;;
      *) die "Plotline for Linux is built for x86_64; this machine is $ARCH" ;;
    esac ;;
  Darwin)
    case "$ARCH" in
      arm64|x86_64) EXT="dmg" ;;
      *) die "unsupported Mac architecture: $ARCH" ;;
    esac ;;
  *) die "unsupported system: $OS (on Windows, download the installer from https://github.com/$REPO/releases/latest)" ;;
esac

# Work folder. On Linux it sits next to the install (same disk, so moving the app in is instant;
# /tmp may be small or mounted noexec, which would stop the AppImage from unpacking).
if [ "$OS" = Linux ]; then
  DATA="${XDG_DATA_HOME:-$HOME/.local/share}"
  mkdir -p "$DATA/plotline" || die "can't create $DATA/plotline"
  TMP="$(mktemp -d "$DATA/plotline/.install.XXXXXX")" || die "can't create a work folder in $DATA/plotline"
  trap 'rm -rf "$TMP"; rmdir "$DATA/plotline" 2>/dev/null || true' EXIT
else
  TMP="$(mktemp -d)" || die "can't create a temporary folder"
  trap 'rm -rf "$TMP"' EXIT
fi
trap 'exit 1' INT TERM

fetch() { # url dest
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1" -o "$2"
  elif command -v wget >/dev/null 2>&1; then wget -qO "$2" "$1"
  else die "needs curl or wget"; fi
}

if [ -n "$FROM" ]; then
  [ -f "$FROM" ] || die "no such file: $FROM"
  PKG="$FROM"
else
  say "Finding the latest Plotline release…"
  if command -v curl >/dev/null 2>&1; then
    code="$(curl -sSL -o "$TMP/release.json" -w '%{http_code}' "$API" 2>/dev/null)" || code=000
  elif command -v wget >/dev/null 2>&1; then
    if wget -qO "$TMP/release.json" "$API"; then code=200; else code=000; fi
  else die "needs curl or wget"; fi
  case "$code" in
    200) ;;
    403|429) die "GitHub's hourly limit on requests from your network was reached. Try again later, or download Plotline from $PAGE" ;;
    000) die "couldn't reach GitHub (are you online?). You can also download Plotline from $PAGE" ;;
    *) die "GitHub answered with error $code. You can download Plotline from $PAGE" ;;
  esac
  URL="$(grep -o "\"browser_download_url\": *\"[^\"]*Plotline-[^\"]*\.$EXT\"" "$TMP/release.json" | head -n 1 | sed 's/.*"\(https[^"]*\)"$/\1/')"
  [ -n "$URL" ] || die "the latest release has no .$EXT download; see $PAGE"
  say "Downloading ${URL##*/}…"
  PKG="$TMP/${URL##*/}"
  fetch "$URL" "$PKG" || die "download failed"
fi

install_linux() {
  DEST="$DATA/plotline"
  BIN="$HOME/.local/bin"
  # unpack instead of running the AppImage directly: works without FUSE (libfuse2)
  cp "$PKG" "$TMP/plotline.AppImage"
  chmod +x "$TMP/plotline.AppImage"
  (cd "$TMP" && ./plotline.AppImage --appimage-extract >/dev/null) || die "couldn't unpack the AppImage"
  [ -x "$TMP/squashfs-root/plotline" ] || die "unexpected AppImage contents"
  mkdir -p "$DEST" "$BIN" "$DATA/applications" "$DATA/icons/hicolor/512x512/apps" "$DATA/icons/hicolor/512x512/mimetypes" "$DATA/mime/packages"
  rm -rf "$DEST/app"
  mv "$TMP/squashfs-root" "$DEST/app"
  # launcher: keep Chromium's sandbox unless the system forbids the user namespaces it needs
  # (AppArmor restriction on newer Ubuntu, or the unprivileged_userns_clone switch on Debian)
  cat > "$BIN/plotline" <<EOF
#!/bin/sh
k="\${PLOTLINE_PROC:-/proc}/sys/kernel"
if [ "\$(cat "\$k/apparmor_restrict_unprivileged_userns" 2>/dev/null)" = "1" ] ||
   [ "\$(cat "\$k/unprivileged_userns_clone" 2>/dev/null)" = "0" ]; then
  set -- --no-sandbox "\$@"
fi
exec "$DEST/app/plotline" "\$@"
EOF
  chmod +x "$BIN/plotline"
  if [ -f "$DEST/app/plotline.png" ]; then
    cp "$DEST/app/plotline.png" "$DATA/icons/hicolor/512x512/apps/plotline.png"
    cp "$DEST/app/plotline.png" "$DATA/icons/hicolor/512x512/mimetypes/application-x-plotline.png"
  fi
  cat > "$DATA/applications/plotline.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=Plotline
Comment=Fast graphing calculator
Exec="$BIN/plotline" %f
Icon=plotline
Terminal=false
Categories=Education;Math;Science;
Keywords=graph;calculator;math;plot;
MimeType=application/x-plotline;
StartupWMClass=Plotline
EOF
  cat > "$DATA/mime/packages/plotline.xml" <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<mime-info xmlns="http://www.freedesktop.org/standards/shared-mime-info">
  <mime-type type="application/x-plotline">
    <comment>Plotline graph</comment>
    <icon name="application-x-plotline"/>
    <glob pattern="*.plotline"/>
  </mime-type>
</mime-info>
EOF
  command -v update-mime-database >/dev/null 2>&1 && update-mime-database "$DATA/mime" >/dev/null 2>&1 || true
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$DATA/applications" >/dev/null 2>&1 || true
  command -v xdg-mime >/dev/null 2>&1 && xdg-mime default plotline.desktop application/x-plotline >/dev/null 2>&1 || true
  say "Installed Plotline. Open it from your app menu or run: plotline"
  case ":$PATH:" in *":$BIN:"*) ;; *) say "(add $BIN to your PATH to use the plotline command)" ;; esac
}

install_mac() {
  APPS="$HOME/Applications"
  MNT="$TMP/mnt"
  mkdir -p "$APPS" "$MNT"
  hdiutil attach -nobrowse -readonly -mountpoint "$MNT" "$PKG" >/dev/null || die "couldn't open the dmg"
  # copy next to the old app first, so a failed copy leaves the installed version alone
  NEW="$APPS/.plotline-installing"
  rm -rf "$NEW" && mkdir -p "$NEW"
  if ! cp -R "$MNT/Plotline.app" "$NEW/" 2>/dev/null; then
    hdiutil detach "$MNT" >/dev/null 2>&1
    rm -rf "$NEW"
    die "couldn't copy Plotline.app from the dmg (the installed version was left as it was)"
  fi
  hdiutil detach "$MNT" >/dev/null 2>&1 || true
  # downloaded apps are quarantined; Plotline isn't notarized, so clear it to allow opening
  xattr -dr com.apple.quarantine "$NEW/Plotline.app" 2>/dev/null || true
  rm -rf "$APPS/Plotline.app"
  mv "$NEW/Plotline.app" "$APPS/Plotline.app" || die "couldn't move Plotline.app into $APPS"
  rmdir "$NEW"
  say "Installed Plotline in $APPS. Open it from Launchpad or Spotlight."
}

case "$OS" in
  Linux) install_linux ;;
  Darwin) install_mac ;;
esac
