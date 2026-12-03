// Once-per-launch check for a newer Plotline release on GitHub

export const RELEASES_API = 'https://api.github.com/repos/lains-blank/plotline/releases/latest';
const RELEASES_PAGE = 'https://github.com/lains-blank/plotline/';

/** Compare "1.2.3"-style versions (a leading v is ignored): -1, 0 or 1 */
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => v.replace(/^v/i, '').split(/[.+-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
  const pa = parts(a);
  const pb = parts(b);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) < (pb[i] ?? 0) ? -1 : 1;
  }
  return 0;
}

/**
 * Ask GitHub for the latest release. Resolves to the newer version and its page, or null when
 * up to date, offline, rate-limited, slow, or the reply looks wrong. Never throws.
 */
export async function checkForUpdate(current: string, fetchFn: typeof fetch, timeoutMs = 5000): Promise<{ version: string; url: string } | null> {
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  const check = (async () => {
    try {
      const res = await fetchFn(RELEASES_API, { headers: { Accept: 'application/vnd.github+json' } });
      if (!res.ok) return null;
      const r = await res.json();
      if (!r || typeof r.tag_name !== 'string' || typeof r.html_url !== 'string') return null;
      if (r.draft || r.prerelease) return null;
      if (!r.html_url.startsWith(RELEASES_PAGE)) return null;
      const version = r.tag_name.replace(/^v/i, '');
      return compareVersions(version, current) > 0 ? { version, url: r.html_url as string } : null;
    } catch {
      return null;
    }
  })();
  return Promise.race([check, timeout]);
}
