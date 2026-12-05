export const SCORING_MODEL_VERSION = '0.1.0-phase0-placeholder' as const;

export interface EngineHealthCheckInput {
  verifiedEvidenceCount: number;
}

export interface EngineHealthCheckResult {
  modelVersion: string;
  deterministic: true;
  eligibleEvidenceCount: number;
}

/**
 * Phase 0 placeholder proving pure, deterministic engine boundary.
 * Full scoring specification will be implemented in Phase 3.
 */
export function evaluateEngineSmokeCheck(input: EngineHealthCheckInput): EngineHealthCheckResult {
  return {
    modelVersion: SCORING_MODEL_VERSION,
    deterministic: true,
    eligibleEvidenceCount: Math.max(0, Math.floor(input.verifiedEvidenceCount)),
  };
}
