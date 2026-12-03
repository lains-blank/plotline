import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

// js-yaml comes with electron-builder
const yaml = createRequire(import.meta.url)('js-yaml');
const load = (f: string) => yaml.load(readFileSync(new URL(`../.github/workflows/${f}`, import.meta.url), 'utf8'));

describe('release workflow permissions', () => {
  const wf = load('release.yml');
  it('is read-only by default, so test and build jobs (which run npm install) cannot change the repo', () => {
    expect(wf.permissions).toEqual({ contents: 'read' });
    for (const job of ['test', 'build']) expect(wf.jobs[job].permissions ?? wf.permissions).toEqual({ contents: 'read' });
  });
  it('only the publishing job may write, and only on tags', () => {
    expect(wf.jobs.release.permissions).toEqual({ contents: 'write' });
    expect(wf.jobs.release.if).toContain("startsWith(github.ref, 'refs/tags/')");
  });
});

describe('publishing step', () => {
  const step = load('release.yml').jobs.release.steps.find((s: { name?: string }) => s.name === 'Publish GitHub Release');
  /** run the step's script with a stand-in `gh` that records its calls */
  function publish(releaseExists: boolean): string[] {
    const dir = mkdtempSync(join(tmpdir(), 'plotline-publish-'));
    mkdirSync(join(dir, 'bin'));
    mkdirSync(join(dir, 'assets'));
    writeFileSync(join(dir, 'assets/Plotline-1.0.0.dmg'), 'x');
    const log = join(dir, 'calls');
    writeFileSync(
      join(dir, 'bin/gh'),
      `#!/bin/sh\necho "$*" >> "${log}"\n[ "$1 $2" = "release view" ] && exit ${releaseExists ? 0 : 1}\nexit 0\n`,
    );
    chmodSync(join(dir, 'bin/gh'), 0o755);
    const r = spawnSync('bash', ['-e', '-c', step.run], {
      cwd: dir,
      encoding: 'utf8',
      env: { PATH: `${join(dir, 'bin')}:${process.env.PATH}`, GITHUB_REF_NAME: 'v1.0.0', GITHUB_REPOSITORY: 'o/r' },
    });
    expect(r.status, r.stderr).toBe(0);
    return readFileSync(log, 'utf8').trim().split('\n');
  }
  it.runIf(process.platform !== 'win32')('creates the release the first time', () => {
    expect(publish(false).some((c) => c.startsWith('release create v1.0.0'))).toBe(true);
  });
  it.runIf(process.platform !== 'win32')('re-running the build replaces the files of the existing release', () => {
    const calls = publish(true);
    expect(calls.some((c) => c.startsWith('release create'))).toBe(false);
    expect(calls).toContainEqual(expect.stringMatching(/^release upload v1\.0\.0 assets\/Plotline-1\.0\.0\.dmg .*--clobber/));
  });
});
