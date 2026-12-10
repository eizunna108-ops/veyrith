# Veyrith — Project Overview

**Product Name:** Veyrith
**Tagline:** *Your work speaks. Your reputation proves it.*
**Category:** Web3 Reputation Infrastructure / Digital Identity / Developer Reputation
**Initial Blockchain:** Stellar (Soroban snapshot anchoring planned in Phase 7; Base & Celo post-MVP)

## 1. The Problem

Professional and technical achievements are fragmented across GitHub repositories, certifications, hackathons, bounties, and blockchain wallets. Traditional CVs rely on unverified claims, GitHub commit counts lack quality context, and Web3 reputation is neither verifiable nor portable across applications.

## 2. The Solution

Veyrith provides a unified, evidence-backed digital reputation passport and public API built around five core responsibilities:
1. Collect evidence from supported external sources and credentials.
2. Verify authenticity, ownership, and provenance.
3. Evaluate eligible evidence with deterministic, transparent, versioned rules.
4. Produce a 0–100 reputation score, separate verification confidence, and full category breakdown.
5. Expose portable reputation profiles through public web passports (`/@username`) and a versioned REST API (`/api/v1`).

## 3. Core Product Modules

| Module | Responsibility | Current Status |
|---|---|---|
| **Veyrith ID** | Immutable `vey_<ULID>` identity, email/Argon2id auth, profiles, `@username` lifecycle | **Implemented (Phase 1)** |
| **Veyrith DevProof** | GitHub OAuth, rate-limit-aware REST sync, anti-gaming normalization, evidence API | **Backend Complete (2.1–2.4); UI Next (2.5)** |
| **Veyrith ProofPass** | Professional credentials, W3C VC-compatible verification & history | Planned (Phase 5) |
| **Veyrith ChainProof** | Stellar wallet verification (Freighter) & onchain ecosystem evidence | Planned (Phase 5) |
| **Reputation Engine** | Pure deterministic scoring, confidence calculation, versioned rules & history | Boundary Ready (Phase 0); Logic Planned (Phase 3) |
| **Veyrith Passport** | Public shareable `/@username` passport & snapshot generation | Basic `/@username` Live (Phase 1); Full Passport Planned (Phase 4) |
| **Veyrith API** | `/api/v1` REST endpoints, OpenAPI/Swagger, scoped third-party API keys | Core Endpoints Live; Developer Keys Planned (Phase 6) |

## 4. Target Users & Business Model

- **Users:** Software developers, Web3 contributors, employers/recruiters, DAOs/protocols, bounty platforms, and third-party API integrators.
- **Model:** Freemium reputation infrastructure — free individual basic passports; paid tiers planned post-MVP for Individual Pro analytics, Organization discovery/evaluation dashboards, and Developer API usage.

## 5. What Veyrith Must Never Become

- A wallet transaction counter or commit-count vanity metric.
- A transferable reputation NFT.
- An AI black-box deciding numerical scores.
- A platform giving verified reputation credit to unverified self-submitted claims.
