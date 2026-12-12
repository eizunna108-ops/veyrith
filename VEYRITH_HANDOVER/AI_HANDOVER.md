# Veyrith — AI Agent Handover Guide

**Last Verified State:** December 12, 2026
**Repository Root:** `~/veyrith` (Branch: `main`, latest handover baseline: `7a38d63`)
**Latest Verified Work:** Phase 2, Milestone 2.4 (complete & committed at `2b4b413`)

## 1. Quick Orientation for the Incoming AI Agent

Veyrith is **The Universal Onchain Reputation Passport** — an API-first Web3 reputation engine and verifiable evidence platform (Stellar-first).

Recommended reading order before writing any code:
1. `AI_HANDOVER.md` (this file)
2. `ARCHITECTURE.md` and `DATABASE.md`
3. `DEVELOPMENT_PROGRESS.md` and `NEXT_STEPS.md`
4. `KNOWN_ISSUES.md` and `API_DOCUMENTATION.md`

## 2. Hard Architectural & Security Rules (Do Not Violate)

- **Engine Isolation:** `packages/reputation-engine` must stay 100% pure TypeScript. Never import Prisma, NestJS, HTTP clients, or blockchain SDKs (enforced by `eslint.config.mjs`).
- **Three-Layer Evidence Separation:** Activity, Verification (provenance), and Scoring Eligibility are strictly separate. Newly collected evidence must default to `isEligibleForScoring = false` (`UNASSESSED` or `INELIGIBLE`).
- **API-First Boundary:** `apps/web` must consume `apps/api` exclusively via `/api/v1` and never access PostgreSQL directly.
- **No Premature Features:** Do NOT implement Base, Celo, transferable NFTs, Redis/BullMQ, AI-decided numeric scores, or premature Soroban mainnet contracts.
- **Token & Key Security:** Never log or return OAuth tokens, authorization codes, passwords, session tokens, or encryption keys. Always use `apps/api/src/common/token-crypto.util.ts` (AES-256-GCM with AAD bound to `userId`, `provider`, `keyVersion`).
- **Option B Schema Discipline:** Add database tables incrementally per milestone. Every partial unique index, `CHECK`, composite FK `(id, user_id)`, and trigger must be added cleanly to Prisma SQL migrations and verified against `veyrith_test`.
- **Linux Terminal Paste Limit:** Commands run on Linux Mint (`xfce4-terminal`); keep single-line commands under ~3.4 KB.

## 3. Exact Stopping Point & Immediate Next Task

- **Committed through:** `2b4b413` (Milestone 2.4 — GitHub Sync Worker & Evidence Ingestion). All 11 test files (28/28 tests), build, typecheck, lint, and Prettier checks pass.
- **Handover documentation:** All 12 Markdown files are committed in `7a38d63`.
- **Working tree:** Clean at the time of this verification.
- **Immediate Next Step:**
  1. Begin **Milestone 2.5 — DevProof Frontend** (`/integrations` and `/devproof` pages in `apps/web`).
