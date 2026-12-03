import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { fileFromArgv } = require('../electron/args.cjs');

describe('graph file passed on the command line', () => {
  it('Windows path with spaces (packaged app)', () => {
    const argv = ['C:\\Program Files\\Plotline\\Plotline.exe', 'C:\\Users\\Name With Space\\My graph.plotline'];
    expect(fileFromArgv(argv, 'C:\\Windows\\System32', true)).toBe('C:\\Users\\Name With Space\\My graph.plotline');
  });
  it('relative path while developing (electron .)', () => {
    expect(fileFromArgv(['electron', '.', 'graph.plotline'], '/home/u/p', false)).toBe('/home/u/p/graph.plotline');
  });
  it('file:// URL with escaped spaces', () => {
    expect(fileFromArgv(['/opt/Plotline/plotline', 'file:///home/u/My%20graph.plotline'], '/', true)).toBe('/home/u/My graph.plotline');
  });
  it('ignores flags, macOS process serial numbers and other files', () => {
    expect(fileFromArgv(['/opt/Plotline/plotline', '--user-data-dir=/x'], '/', true)).toBeNull();
    expect(fileFromArgv(['/Applications/Plotline.app/Contents/MacOS/Plotline', '-psn_0_123'], '/', true)).toBeNull();
    expect(fileFromArgv(['/opt/Plotline/plotline', 'notes.txt'], '/', true)).toBeNull();
  });
  it('accepts .json graphs too', () => {
    expect(fileFromArgv(['/opt/Plotline/plotline', '/tmp/a.json'], '/', true)).toBe('/tmp/a.json');
  });
  it('skips a malformed file:// argument instead of crashing at startup', () => {
    const argv = ['/opt/Plotline/plotline', '/home/u/a.plotline', 'file:///home/u/bad%E0%A4%A.plotline'];
    expect(fileFromArgv(argv, '/', true)).toBe('/home/u/a.plotline');
    expect(fileFromArgv(['/opt/Plotline/plotline', 'file://[bad'], '/', true)).toBeNull();
  });
});
