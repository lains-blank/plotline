import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { checkVersion } = require('../scripts/check-version.cjs');

describe('release tag must match package.json', () => {
  it('accepts v<version>', () => {
    expect(checkVersion('v1.0.0', '1.0.0')).toBeNull();
  });
  it('rejects a mismatch and names both versions', () => {
    const err = checkVersion('v1.0.1', '1.0.0');
    expect(err).toContain('v1.0.1');
    expect(err).toContain('1.0.0');
  });
  it('requires the leading v', () => {
    expect(checkVersion('1.0.0', '1.0.0')).not.toBeNull();
  });
});
