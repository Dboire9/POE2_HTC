import { afterEach, describe, expect, it, vi } from 'vitest';
import { CACHE_VERSION, clearStaleCache } from './cacheVersion';

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

describe('clearStaleCache', () => {
  it('drops old data once, and keeps the player’s settings', () => {
    localStorage.setItem('old', 'x');
    localStorage.setItem('poe2htc.exclusions.v1', '{}');
    clearStaleCache();
    expect(localStorage.getItem('old')).toBeNull();
    expect(localStorage.getItem('poe2htc.exclusions.v1')).toBe('{}');
    expect(localStorage.getItem('app_version')).toBe(CACHE_VERSION);
  });

  it('never throws where storage is blocked or full: that left a blank page', () => {
    const refuse = (): never => { throw new DOMException('denied', 'SecurityError'); };
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(refuse);
    expect(clearStaleCache).not.toThrow();
    vi.restoreAllMocks();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(refuse);
    expect(clearStaleCache).not.toThrow();
  });
});
