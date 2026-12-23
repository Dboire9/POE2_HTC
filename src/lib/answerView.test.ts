import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

beforeEach(() => { vi.resetModules(); localStorage.clear(); });
afterEach(() => { vi.restoreAllMocks(); });

/** The value a fresh page starts with: the module reads storage once, when it loads. */
async function startsOn(): Promise<string> {
  const { renderHook } = await import('@testing-library/react');
  const { useAnswerView } = await import('./answerView');
  return renderHook(() => useAnswerView()).result.current;
}

describe('the answer view', () => {
  it('starts a newcomer on the best plan', async () => {
    expect(await startsOn()).toBe('plan');
  });

  it('reopens on the view last picked', async () => {
    const { setAnswerView } = await import('./answerView');
    setAnswerView('lists');
    vi.resetModules();
    expect(await startsOn()).toBe('lists');
  });

  it('ignores a stored view it does not know, and a browser that blocks storage', async () => {
    const { ANSWER_VIEW_KEY } = await import('./answerView');
    localStorage.setItem(ANSWER_VIEW_KEY, 'graph3d');
    vi.resetModules();
    expect(await startsOn()).toBe('plan');
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('blocked'); });
    vi.resetModules();
    expect(await startsOn()).toBe('plan');
    const { setAnswerView } = await import('./answerView');
    expect(() => setAnswerView('situations')).not.toThrow();
  });
});
