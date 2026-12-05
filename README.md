# ReguLens AI

**AI-assisted Governance, Risk & Compliance (GRC) workspace for regulatory intelligence, control traceability, risk management, audit evidence, and remediation.**

ReguLens AI is a full-stack GRC application designed to help compliance, audit, risk, security, privacy, and business-continuity teams work from a connected compliance workspace. It brings regulatory documents, obligations, framework controls, risk records, audit activities, evidence, and governance workflows into one application.

> **Project status:** Active development. This repository contains a working application codebase and automated API tests. It should be treated as a development / evaluation project until deployment, security, operational, and compliance requirements have been independently reviewed for the intended environment.

## What ReguLens AI is designed to do

ReguLens AI aims to make compliance work more traceable and operational:

- Track regulatory sources and document versions.
- Compare regulatory versions and identify text-level changes.
- Extract candidate obligations and connect them to framework controls.
- Maintain risk records using a likelihood × impact model.
- Organize audit plans, observations, remediation, and closure workflows.
- Store regulatory source documents and evidence in private application storage.
- Record security- and governance-relevant actions in a hash-linked audit ledger.
- Provide an AI-assisted regulatory synthesis workflow with source-section references and human review.

## Core capabilities

| Area | What the application includes |
|---|---|
| Regulatory sources | Source registry, document upload, version records, parsing, and regulatory text comparison |
| Change intelligence | Line-level / section-aware comparison of regulatory document versions |
| Obligations & controls | Candidate obligation records and mappings to control frameworks |
| Framework library | ISO/IEC 27001:2022, AICPA SOC 2, and NIST SP 800-53 Rev. 5 references in the project model |
| Risk management | Risk register, risk bands, mitigation tracking, and risk visualizations |
| Audit & remediation | Audit planning, observations / findings, corrective actions, and remediation tracking |
| Evidence vault | Private file storage, SHA-256 content hashes, and integrity verification |
| Audit governance | Hash-linked audit events and ledger-integrity verification |
| Identity & access | Role-aware access, password policy checks, signed access tokens, and TOTP-based MFA |
| AI assistant | Gemini-backed regulatory synthesis when configured, plus a deterministic fallback mode |
| Governance modules | Policy governance, vendor / third-party risk, continuous control monitoring, privacy, and resilience views |

The application defines role profiles for administrators, compliance officers, lead auditors, risk managers, third-party risk analysts, security engineers, privacy counsel, and business-continuity leads.

## Technology stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite 8 |
| Styling & UI | Tailwind CSS 4, Lucide React, Motion |
| Data visualization | Recharts, D3 |
| Backend | Node.js, TypeScript, Express 4 |
| Database | SQLite with better-sqlite3 |
| AI integration | Google Gen AI SDK (`@google/genai`) |
| Document processing | PDF/text extraction and regulatory section parsing |
| Testing | TypeScript API/integration test runner using `tsx` |

The frontend and API are served by the same Node.js application. The API is mounted under `/api/v1`.

## Architecture

```text
ReguLens-AI/
├── public/
│   └── assets/                  # Static assets and project reports
├── src/
│   ├── components/              # React views and reusable UI components
│   ├── lib/                     # Frontend API client and shared utilities
│   ├── server/
│   │   ├── app.ts               # Versioned Express API routes
│   │   ├── auth.ts              # Authentication, token and role middleware
│   │   ├── db.ts                # SQLite initialization and schema
│   │   ├── diffEngine.ts        # Regulatory document parsing and comparison
│   │   ├── aiAssistant.ts       # Grounded AI synthesis and deterministic fallback
│   │   ├── auditLedger.ts       # Hash-linked audit events and verification
│   │   ├── totp.ts              # TOTP MFA utilities
│   │   ├── vault.ts             # Private source/evidence storage and hashing
│   │   └── seed.ts              # Framework catalog and sample GRC data
│   ├── types/                   # Shared GRC domain types
│   ├── App.tsx                  # Main application shell
│   └── main.tsx                 # Frontend entry point
├── tests/
│   └── api.test.ts              # Automated API and domain tests
├── .env.example                 # Environment variable template
├── package.json
├── server.ts                    # Application server entry point
└── vite.config.ts
```

## How the main workflow fits together

```mermaid
flowchart TD
    A[Regulatory source / document] --> B[Upload and fingerprint]
    B --> C[Parse document and sections]
    C --> D[Compare versions and identify changes]
    D --> E[Review candidate obligations]
    E --> F[Map obligations to framework controls]
    F --> G[Assess risk and assign mitigation]
    G --> H[Audit, test and collect evidence]
    H --> I[Track findings and remediation]
    I --> J[Verify closure and preserve audit trail]
    K[AI-assisted synthesis] -. advisory draft .-> E
    K -. source references .-> E
    L[Human review and approval] --> E
```

AI-generated analysis is intended to support, not replace, qualified compliance and legal review. The implementation includes a deterministic fallback when Gemini is unavailable or AI is disabled. AI output remains advisory and should be reviewed before it is treated as an authoritative compliance interpretation.

## Getting started

### Prerequisites

- Node.js compatible with Vite 8
- npm (or Bun, if you prefer the included Bun lockfile)
- Windows, macOS, or Linux

### 1. Clone the repository

```bash
git clone https://github.com/mukul22-commits/ReguLens-AI.git
cd ReguLens-AI
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Copy the example file:

**Windows PowerShell**
```powershell
Copy-Item .env.example .env
```

**macOS / Linux**
```bash
cp .env.example .env
```

Edit `.env` and configure the values:

| Variable | Purpose |
|---|---|
| `AI_ENABLED` | Set to `true` to allow Gemini synthesis, or `false` to disable AI and use deterministic analysis |
| `DATABASE_PATH` | SQLite database path; defaults to `./data/regulens.db` |
| `STORAGE_DIR` | Private storage root for regulatory sources and evidence; defaults to `./storage` |
| `GEMINI_API_KEY` | Google Gemini API key; required for Gemini-backed synthesis |
| `API_SECRET_KEY` | Secret used to sign authentication and MFA challenge tokens; configure a strong, private value |

Generate a strong secret for local development rather than reusing a password. Never commit your real `.env` file or API keys.

### 4. Start the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

On first launch, use the workspace bootstrap flow to create the initial administrator account. The application can optionally initialize sample GRC data during bootstrap.

### 5. Build and run the production application

```bash
npm run build
npm start
```

The production server serves the built frontend and the versioned API from the same application process.

## Useful commands

| Command | Purpose |
|---|---|
| `npm run dev` | Start the application in development mode |
| `npm run build` | Create the production frontend build |
| `npm start` | Start the application server |
| `npm run preview` | Preview the Vite production build |
| `npm run lint` | Run the TypeScript compiler check |
| `npm test` | Run the automated API test suite |

## API

The backend API is versioned under:

```text
/api/v1
```

The health endpoint is:

```text
GET http://localhost:3000/api/v1/health
```

The health response reports service status, whether the workspace needs initial setup, and AI configuration status. API route implementation is in `src/server/app.ts`.

## Security design notes

The codebase includes security-focused mechanisms such as:

- Password hashing using Node.js scrypt and timing-safe password verification.
- HS256-signed access and MFA challenge tokens.
- Role-aware authorization middleware and role-specific application views.
- TOTP-based multi-factor authentication support.
- Password-strength validation.
- Tenant-associated records and tenant-scoped private object access checks.
- Private evidence/source storage with SHA-256 fingerprints and integrity checks.
- Path confinement checks to help prevent storage path traversal.
- Hash-linked audit events with a ledger-integrity verification routine.
- Prompt-injection signal detection and explicit treatment of uploaded regulatory text as untrusted input in the AI synthesis prompt.

These are implementation features, not a claim of independent security certification. A production deployment still requires a threat-model review, secure secret management, HTTPS and proxy configuration, database and storage backup procedures, access-control testing, dependency review, monitoring, and an independent security assessment.

## Reports and project documentation

Project reports currently included in the repository:

- [Comprehensive Project Report](public/assets/aistudio/ReguLens_AI_Comprehensive_Project_Report_ea5294b1.pdf)
- [Short Project Report](public/assets/aistudio/ReguLens_AI_Short_Project_Report_554c240d.pdf)

## Current development focus

The repository history includes work on role-specific authentication portals, administrator account claim requests, password-strength validation, and TOTP-based MFA. The codebase also contains the core GRC views and supporting API/domain modules described above.

For the latest implementation details, review the source code and commit history rather than assuming every planned enterprise capability is complete.

## Roadmap

Potential next engineering milestones:

- Expand automated coverage for authorization boundaries, tenant isolation, uploads, MFA lifecycle, and audit-ledger tampering.
- Add repeatable database backup, restore, and migration procedures.
- Add structured API documentation and request/response examples.
- Add CI checks for type-checking, tests, dependency auditing, and production builds.
- Add deployment documentation, observability, and operational runbooks.
- Validate regulatory mappings and AI-generated interpretations with qualified human reviewers.
- Add reviewed screenshots and a short product walkthrough to the repository.

## Contributing

Contributions, bug reports, and improvement suggestions are welcome. Before submitting a change:

1. Explain the problem and expected behavior.
2. Keep security-sensitive changes small and reviewable.
3. Add or update tests for behavior changes.
4. Run `npm run lint`, `npm test`, and `npm run build`.
5. Never include secrets, real customer data, or sensitive evidence in commits or issues.

## Responsible use

ReguLens AI is a software engineering project and is not a substitute for legal advice, a certified audit, or a formal compliance determination. Framework mappings and AI-generated outputs must be validated against authoritative sources and reviewed by appropriately qualified personnel. Use only authorized documents and data.

## License

No license file is currently included in this repository. Unless a license is added, standard copyright restrictions apply and reuse should not be assumed to be permitted.

---

**Maintainer:** [Mukul Sharma](https://github.com/mukul22-commits)  
**Repository:** [mukul22-commits/ReguLens-AI](https://github.com/mukul22-commits/ReguLens-AI)
