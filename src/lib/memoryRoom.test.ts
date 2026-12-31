import { describe, expect, it } from 'vitest';
import { ROOM_SHARE, UNSAID, solverRoom } from './memoryRoom.ts';

// Past its limit the browser closes the tab, so what a solve may take is a share of what the browser says, or of a careful guess.
const of = (limit: number) => Math.round(limit * ROOM_SHARE);
const agent = (userAgent: string, maxTouchPoints = 0) => ({ navigator: { userAgent, maxTouchPoints } });

describe('the memory a solve may take', () => {
  it('is a share of what the browser says, on a phone too', () => {
    const performance = { memory: { jsHeapSizeLimit: 1_200e6 } };
    expect(solverRoom({ performance })).toBe(of(1_200e6));
    expect(solverRoom({ performance, ...agent('Android Mobile') })).toBe(of(1_200e6));
  });

  it('is a guess where it says nothing: a phone, a tablet, and an iPad that calls itself a Mac, have less', () => {
    expect(solverRoom({ ...agent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Mobile') })).toBe(of(UNSAID.phone));
    expect(solverRoom({ ...agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5) })).toBe(of(UNSAID.phone));
    expect(solverRoom({ ...agent('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)') })).toBe(of(UNSAID.computer));
    expect(solverRoom({ ...agent('Mozilla/5.0 (Windows NT 10.0) Firefox/140.0', 10), performance: { memory: { jsHeapSizeLimit: 0 } } })).toBe(of(UNSAID.computer));
    expect(solverRoom({})).toBe(of(UNSAID.computer));
  });
});
