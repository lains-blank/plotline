import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SCRIPT = new URL('../scripts/install.sh', import.meta.url).pathname;
const linux = process.platform === 'linux';

/** A stand-in AppImage: supports --appimage-extract like the real one, its app prints `marker` */
function fakeAppImage(dir: string, marker: string): string {
  const p = join(dir, `Plotline-1.0.0-${marker}.AppImage`);
  writeFileSync(
    p,
    `#!/bin/sh
if [ "$1" = "--appimage-extract" ]; then
  mkdir -p squashfs-root
  printf '#!/bin/sh\\necho ${marker} "$@"\\n' > squashfs-root/plotline
  chmod +x squashfs-root/plotline
  printf 'png' > squashfs-root/plotline.png
fi
`,
  );
  chmodSync(p, 0o755);
  return p;
}

/** run the installed launcher as on a system with no user-namespace restrictions */
function launch(bin: string, args: string[] = []) {
  const proc = mkdtempSync(join(tmpdir(), 'plotline-proc-'));
  return spawnSync(bin, args, { encoding: 'utf8', env: { ...process.env, PLOTLINE_PROC: proc } }).stdout.trim();
}

function run(home: string, args: string[], env: Record<string, string> = {}) {
  return spawnSync('sh', [SCRIPT, ...args], {
    env: { PATH: process.env.PATH ?? '', HOME: home, PLOTLINE_OS: 'Linux', PLOTLINE_ARCH: 'x86_64', ...env },
    encoding: 'utf8',
  });
}

describe.runIf(linux)('install.sh on Linux', () => {
  it('installs the app, menu entry, icon and .plotline file type into the home folder', () => {
    const home = mkdtempSync(join(tmpdir(), 'plotline-home-'));
    const r = run(home, ['--from', fakeAppImage(home, 'first')]);
    expect(r.status, r.stderr).toBe(0);
    const bin = join(home, '.local/bin/plotline');
    expect(launch(bin)).toBe('first');
    const desktop = readFileSync(join(home, '.local/share/applications/plotline.desktop'), 'utf8');
    expect(desktop).toContain('MimeType=application/x-plotline;');
    expect(desktop).toContain(`Exec="${bin}" %f`);
    expect(existsSync(join(home, '.local/share/icons/hicolor/512x512/apps/plotline.png'))).toBe(true);
    expect(readFileSync(join(home, '.local/share/mime/packages/plotline.xml'), 'utf8')).toContain('*.plotline');
  });

  it('running it again upgrades in place', () => {
    const home = mkdtempSync(join(tmpdir(), 'plotline-home-'));
    expect(run(home, ['--from', fakeAppImage(home, 'first')]).status).toBe(0);
    expect(run(home, ['--from', fakeAppImage(home, 'second')]).status).toBe(0);
    expect(readdirSync(join(home, '.local/share/applications')).filter((f) => f.startsWith('plotline'))).toEqual(['plotline.desktop']);
    expect(launch(join(home, '.local/bin/plotline'))).toBe('second');
  });

  it('launcher turns off Chromium\'s sandbox only where the system forbids what it needs', () => {
    const home = mkdtempSync(join(tmpdir(), 'plotline-home-'));
    expect(run(home, ['--from', fakeAppImage(home, 'app')]).status).toBe(0);
    const launch = (files: Record<string, string>) => {
      const proc = mkdtempSync(join(tmpdir(), 'plotline-proc-'));
      mkdirSync(join(proc, 'sys/kernel'), { recursive: true });
      for (const [f, v] of Object.entries(files)) writeFileSync(join(proc, 'sys/kernel', f), v + '\n');
      const r = spawnSync(join(home, '.local/bin/plotline'), ['g.plotline'], { encoding: 'utf8', env: { ...process.env, PLOTLINE_PROC: proc } });
      return r.stdout.trim();
    };
    expect(launch({})).toBe('app g.plotline');
    expect(launch({ unprivileged_userns_clone: '1', apparmor_restrict_unprivileged_userns: '0' })).toBe('app g.plotline');
    expect(launch({ apparmor_restrict_unprivileged_userns: '1' })).toBe('app --no-sandbox g.plotline');
    expect(launch({ unprivileged_userns_clone: '0' })).toBe('app --no-sandbox g.plotline'); // Debian-style switch
  });

  it('works when the system temp folder is unusable (noexec or tiny /tmp) and leaves no temp files', () => {
    const home = mkdtempSync(join(tmpdir(), 'plotline-home-'));
    const r = run(home, ['--from', fakeAppImage(home, 'app')], { TMPDIR: join(home, 'missing/tmp') });
    expect(r.status, r.stderr).toBe(0);
    expect(launch(join(home, '.local/bin/plotline'))).toBe('app');
    expect(readdirSync(join(home, '.local/share/plotline'))).toEqual(['app']);
  });

  it('--help works when the script is piped into sh', () => {
    const r = spawnSync('sh', ['-s', '--', '--help'], { input: readFileSync(SCRIPT), encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('--from');
  });

  it("says when GitHub's request limit was hit, rather than that it couldn't be reached", async () => {
    const server = createServer((_req, res) => {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end('{"message":"API rate limit exceeded"}');
    });
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
    const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    const home = mkdtempSync(join(tmpdir(), 'plotline-home-'));
    const r = await new Promise<{ status: number | null; stderr: string }>((ok) => {
      const c = spawn('sh', [SCRIPT], { env: { PATH: process.env.PATH ?? '', HOME: home, PLOTLINE_OS: 'Linux', PLOTLINE_ARCH: 'x86_64', PLOTLINE_API: api } });
      let stderr = '';
      c.stderr.on('data', (d) => (stderr += d));
      c.on('close', (status) => ok({ status, stderr }));
    });
    server.close();
    expect(r.status).not.toBe(0);
    expect(r.stderr).toMatch(/limit/i);
    expect(r.stderr).not.toMatch(/couldn't reach/i);
    expect(r.stderr).toContain('github.com/lains-blank/plotline/releases/latest');
    expect(existsSync(join(home, '.local/share/plotline'))).toBe(false);
  });

  it('refuses unsupported systems without touching anything', () => {
    for (const env of [{ PLOTLINE_ARCH: 'riscv64' }, { PLOTLINE_OS: 'FreeBSD' }]) {
      const home = mkdtempSync(join(tmpdir(), 'plotline-home-'));
      const r = run(home, ['--from', '/nonexistent.AppImage'], env);
      expect(r.status).not.toBe(0);
      expect(r.stderr).toContain(Object.values(env)[0]);
      expect(readdirSync(home)).toEqual([]);
    }
  });
});

describe.runIf(process.platform !== 'win32')('install.sh on macOS (disk-image tools faked)', () => {
  /** fake hdiutil: "mounts" a dmg whose text is the version, or an empty disk for "broken" */
  function macTools(dir: string) {
    const bin = join(dir, 'fakebin');
    mkdirSync(bin);
    writeFileSync(
      join(bin, 'hdiutil'),
      `#!/bin/sh
if [ "$1" = attach ]; then
  for a; do mnt="$pkg"; pkg="$a"; done
  shift; while [ $# -gt 0 ]; do [ "$1" = -mountpoint ] && mnt="$2"; shift; done
  v="$(cat "$pkg")"
  [ "$v" = broken ] && exit 0
  mkdir -p "$mnt/Plotline.app/Contents" && echo "$v" > "$mnt/Plotline.app/Contents/version"
fi
exit 0
`,
    );
    writeFileSync(join(bin, 'xattr'), '#!/bin/sh\nexit 0\n');
    chmodSync(join(bin, 'hdiutil'), 0o755);
    chmodSync(join(bin, 'xattr'), 0o755);
    return bin;
  }
  function installDmg(home: string, bin: string, version: string) {
    const dmg = join(home, `Plotline-${version}.dmg`);
    writeFileSync(dmg, version);
    return spawnSync('sh', [SCRIPT, '--from', dmg], {
      env: { PATH: `${bin}:${process.env.PATH}`, HOME: home, PLOTLINE_OS: 'Darwin', PLOTLINE_ARCH: 'arm64' },
      encoding: 'utf8',
    });
  }
  const installed = (home: string) => readFileSync(join(home, 'Applications/Plotline.app/Contents/version'), 'utf8').trim();

  it('upgrades in place', () => {
    const home = mkdtempSync(join(tmpdir(), 'plotline-mac-'));
    const bin = macTools(home);
    expect(installDmg(home, bin, '1.0.0').status).toBe(0);
    expect(installDmg(home, bin, '1.1.0').status).toBe(0);
    expect(installed(home)).toBe('1.1.0');
    expect(readdirSync(join(home, 'Applications'))).toEqual(['Plotline.app']);
  });

  it('keeps the installed app when the new one cannot be copied', () => {
    const home = mkdtempSync(join(tmpdir(), 'plotline-mac-'));
    const bin = macTools(home);
    expect(installDmg(home, bin, '1.0.0').status).toBe(0);
    const r = installDmg(home, bin, 'broken');
    expect(r.status).not.toBe(0);
    expect(installed(home)).toBe('1.0.0');
    expect(readdirSync(join(home, 'Applications'))).toEqual(['Plotline.app']);
  });
});
