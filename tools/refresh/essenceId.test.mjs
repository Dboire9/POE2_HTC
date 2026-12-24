import { describe, expect, it } from 'vitest';
import { essenceId } from './essenceId.mjs';

describe('essenceId', () => {
  it('names an essence as poe.ninja does, level by level', () => {
    expect(essenceId('the Body', 'GREATER')).toBe('greater-essence-of-the-body');
    expect(essenceId('the Sanguar', 'NORMAL')).toBe('essence-of-the-sanguar');
  });

  it('keeps the name of one that is not an "Essence of" anything', () => {
    expect(essenceId('Bloodbound Essence', 'PERFECT')).toBe('bloodbound-essence');
  });
});
