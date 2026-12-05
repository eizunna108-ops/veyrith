import { describe, expect, it } from 'vitest';
import { SCORING_MODEL_VERSION, evaluateEngineSmokeCheck } from '../src/index.js';

describe('reputation-engine phase 0 smoke check', () => {
  it('returns deterministic output for identical inputs', () => {
    const first = evaluateEngineSmokeCheck({ verifiedEvidenceCount: 3 });
    const second = evaluateEngineSmokeCheck({ verifiedEvidenceCount: 3 });

    expect(first).toEqual(second);
    expect(first.modelVersion).toBe(SCORING_MODEL_VERSION);
    expect(first.deterministic).toBe(true);
  });
});
