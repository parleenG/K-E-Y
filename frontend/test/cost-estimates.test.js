import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateEstimatedCost, sumEstimatedCosts } from '../src/lib/cost-estimates.js';

test('unknown model pricing remains unknown instead of being reported as free', () => {
  assert.equal(calculateEstimatedCost({ inputCostPer1M: null, outputCostPer1M: null }, 1000, 500), null);
  assert.equal(calculateEstimatedCost(undefined, 1000, 500), null);
});

test('explicit zero pricing is distinguishable from missing pricing', () => {
  assert.equal(calculateEstimatedCost({ inputCostPer1M: 0, outputCostPer1M: 0 }, 1000, 500), 0);
});

test('estimated cost uses the supplied per-million token rates', () => {
  assert.equal(
    calculateEstimatedCost({ inputCostPer1M: 2, outputCostPer1M: 8 }, 500_000, 250_000),
    3
  );
});

test('aggregate cost is unknown if any task lacks usable pricing', () => {
  assert.equal(sumEstimatedCosts([{ estimatedCost: 0.2 }, { estimatedCost: null }]), null);
  assert.equal(sumEstimatedCosts([{ estimatedCost: 0.2 }, { estimatedCost: 0.3 }]), 0.5);
});
