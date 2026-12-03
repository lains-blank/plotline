import { describe, expect, it, vi } from 'vitest';
import { checkForUpdate, compareVersions, RELEASES_API } from '../src/update';

const URL_120 = 'https://github.com/lains-blank/plotline/releases/tag/v1.2.0';
const reply = (body: unknown, status = 200) =>
  vi.fn(async () => ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response);

describe('version comparison', () => {
  it('orders versions numerically and ignores a leading v', () => {
    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
    expect(compareVersions('v1.2.0', '1.10.0')).toBe(-1);
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.0.0', 'v1.0.0')).toBe(0);
  });
});

describe('checking for a newer release', () => {
  it('reports a newer release with its page', async () => {
    const f = reply({ tag_name: 'v1.2.0', html_url: URL_120, draft: false, prerelease: false });
    expect(await checkForUpdate('1.0.0', f)).toEqual({ version: '1.2.0', url: URL_120 });
    expect(f).toHaveBeenCalledTimes(1);
    expect((f.mock.calls[0] as unknown[])[0]).toBe(RELEASES_API);
  });
  it('stays quiet when up to date, older, or a prerelease', async () => {
    expect(await checkForUpdate('1.2.0', reply({ tag_name: 'v1.2.0', html_url: URL_120 }))).toBeNull();
    expect(await checkForUpdate('1.3.0', reply({ tag_name: 'v1.2.0', html_url: URL_120 }))).toBeNull();
    expect(await checkForUpdate('1.0.0', reply({ tag_name: 'v1.2.0', html_url: URL_120, prerelease: true }))).toBeNull();
  });
  it('stays quiet offline, when rate-limited, or on a malformed reply', async () => {
    const offline = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }) as unknown as typeof fetch;
    expect(await checkForUpdate('1.0.0', offline)).toBeNull();
    expect(await checkForUpdate('1.0.0', reply({ message: 'API rate limit exceeded' }, 403))).toBeNull();
    expect(await checkForUpdate('1.0.0', reply({ html_url: URL_120 }))).toBeNull();
    expect(await checkForUpdate('1.0.0', reply('not json at all'))).toBeNull();
  });
  it('never links anywhere but this project’s releases', async () => {
    expect(await checkForUpdate('1.0.0', reply({ tag_name: 'v9.0.0', html_url: 'https://evil.example/download' }))).toBeNull();
  });
  it('gives up on a request that hangs', async () => {
    const hang = vi.fn(() => new Promise<Response>(() => {})) as unknown as typeof fetch;
    expect(await checkForUpdate('1.0.0', hang, 20)).toBeNull();
  });
});
