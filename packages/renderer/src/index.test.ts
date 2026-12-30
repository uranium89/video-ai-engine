import { describe, expect, it } from 'vitest';
import { evaluateSpikeCard } from './index.js';

describe('renderer/evaluateSpikeCard', () => {
  it('returns identical state for repeated and out-of-order frame sampling', () => {
    const first = evaluateSpikeCard(45, 90, 1280);
    const other = evaluateSpikeCard(0, 90, 1280);
    const repeat = evaluateSpikeCard(45, 90, 1280);
    expect(other.frame).toBe(0);
    expect(repeat).toEqual(first);
  });
});
