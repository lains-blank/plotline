import { readFileSync } from 'node:fs';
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
