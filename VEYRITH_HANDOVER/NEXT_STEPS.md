# Veyrith — Precise Next Development Steps

## Step 1 (Immediate): Milestone 2.5 — DevProof Frontend (`apps/web`)
- Extend `apps/web/src/lib/api-client.ts` with typed methods for `/integrations/github`, `/integrations/github/connect`, `/integrations/github/sync`, `DELETE /integrations/github`, `/evidence`, and `/evidence/:id`.
- Build `/integrations` page: connect GitHub button, disconnect button (with CSRF), manual sync trigger, connection status vs. sync error display.
- Build `/devproof` page: paginated & filterable list of ingested GitHub repositories, merged PRs, and issues, clearly distinguishing `VERIFIED` provenance from `UNASSESSED`/`INELIGIBLE` scoring eligibility (no fake reputation scores).
- Update `/dashboard` and `Navbar.tsx` to link to `/integrations` and `/devproof`.

## Step 3: Milestone 2.6 — Phase 2 Final Verification & GitHub Smoke Test
- Configure a real local GitHub OAuth App (`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, callback `http://localhost:4000/api/v1/integrations/github/callback`) in `.env` and verify real OAuth connect -> sync -> evidence inspection -> disconnect.
- Create final Phase 2 Git checkpoint.

## Step 4: Phase 3 — Deterministic Reputation Engine
- Define and approve v1 scoring rules (category eligibility, quality/freshness/diminishing-returns/anti-gaming multipliers, confidence calculation).
- Implement Phase 3 Option B migration (`scoring_model_versions`, `reputation_scores`, `reputation_score_history`, `reputation_score_evidence` with composite ownership FKs).
- Implement pure scoring logic + comprehensive unit tests in `packages/reputation-engine` and orchestration + `/api/v1/reputation/*` endpoints in `apps/api`.

## Step 5: Phases 4–8
- **Phase 4:** Public Passport (`/api/v1/passports/:username`, `POST /passports/snapshot`, full `/@username` UI).
- **Phase 5:** ProofPass (credentials) & ChainProof (Stellar wallet connection/challenge/evidence via `adapter-stellar`).
- **Phase 6:** Developer API Keys (`api_keys`, scopes, rate limits, usage tracking).
- **Phase 7:** Soroban snapshot commitment anchoring (`contracts/attestation-registry`, testnet verification).
- **Phase 8:** Security review, performance testing, public documentation & MVP launch.
