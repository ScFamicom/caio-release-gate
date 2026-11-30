# Executive Brief — CAIO Release Gate (CAIO / EMBA — RNCP 37720)

## Business Problem
Organizations deploying AI-enabled software and agentic pipelines face recurring release failures across three operational fronts: **unverified pre-production hygiene** (leaked `.env` secrets, hardcoded developer paths, broken line endings), **non-reproducible quality reviews** relying on ad-hoc manual checklists, and **uncontrolled LLM token/credit spend** when teams invoke generative models to inspect repositories that deterministic rules could verify locally at zero cost. Without a standardized, auditable pre-release gate, engineering teams risk compliance breaches and costly production rollbacks.

## Architectural Trade-Off
Instead of a SaaS compliance dashboard or an LLM-based code reviewer that burns tokens on every check, **CAIO Release Gate** decouples release governance into a local, zero-dependency **Model Context Protocol (MCP)** server (`mcp/server.cjs`) paired with an isolated **SEP-1865 `ui://` control plane** (`ui/app.html`):
- **Deterministic Local Audit vs. Probabilistic LLM Review:** Routine repository hygiene (LF normalization, secret/path scanning, bilingual documentation parity, governance artifacts, benchmark tracking) is executed via native Node.js filesystem and Git inspections (`audit_local_repo`) in milliseconds at **0 credits**, reserving LLM reasoning and human judgment strictly for architectural and final-go decisions.
- **Zero-Dependency Runtime vs. Heavy Toolchain:** Built strictly on standard Node.js APIs (`node:fs`, `node:path`, `node:child_process`) and a self-contained single-file HTML interface (CSP `default-src 'none'`), eliminating supply-chain exposure and enabling 100% air-gapped verification.

## Verified Governance & Zero-Token Audit Controls
- **Standardized 8-Gate CAIO Template (`v1.0.0 — Sas Qualité CAIO`):** Every default and newly created release enforces 8 structured checkpoints across 4 pillars (`Code & Tests`, `Sécurité`, `Docs`, `Déploiement`), balancing 5 automatable technical gates (`rc-2`, `rc-3`, `rc-5`, `rc-6`, `rc-7`) with 3 mandatory human/CI gates (`rc-1`, `rc-4`, `rc-8`).
- **Read-Only Repository Auditor (`audit_local_repo`):** Uses `execFileSync` with argument arrays (`shell: false`) to safely handle Windows paths containing spaces and produces a structured `PASS` / `WARN` / `FAIL` JSON report across 5 deterministic controls without ever modifying the target repository.
- **Selective Release Synchronization (`sync_release_id`):** Automatically transitions verifiable cards (`done` on `PASS`, `blocked` on `FAIL`) while explicitly protecting human-judgment gates (`rc-1` offline test validation, `rc-4` deterministic/FinOps locks, `rc-8` final `git diff` review and private push) from automated overwrite.
- **Interactive Multi-Surface UX:** Accessible directly inline in chat, in the side pane (`aux_pane`), in full-page sidebar mode (`global`), and via clean Markdown fallback on headless CLI clients, including a one-click **« Scanner un dépôt local (0 cr.) »** header action.

## Risk & Compliance Controls
- **EU AI Act & GDPR Pre-Production Readiness:** Enforces human-in-the-loop accountability (`@QA`, `@SecOps`, `@CAIO`, `@Docs`, `@Release` ownership), traceable audit timestamps in isolated `${PLUGIN_DATA}` storage, and explicit verification of deterministic FinOps/C2PA/RBAC locks (`rc-4`) before any production deployment.
- **Zero Secret & Zero Personal Path Policy:** `.gitignore` and `.gitattributes` (`* text=auto eol=lf`) block `.env*`, `*.pem`, `*.key`, `mcp_config.json`, and local state files while guaranteeing `0` CRLF across tracked text assets; anonymized `.env.example` and `mcp.example.json` templates preserve portability.
- **100% Offline Automated QA:** Validated end-to-end via `tests/test_mcp_server.mjs` (`node --test`), covering MCP JSON-RPC handshake, CAIO 8-card lifecycle, Windows space-path audit scenarios (compliant vs. intentionally flawed repositories), and HTML/JS security integrity with zero network access.

## Business Transferability
This dual-plane pattern (**standardized multi-pillar release gate + 0-credit deterministic local auditor**) transfers directly to any enterprise software factory, regulated AI deployment pipeline, or MLOps governance framework—plugging seamlessly into pre-commit hooks, CI/CD release trains, or multi-repo compliance audits without external SaaS lock-in or recurring inference costs.
