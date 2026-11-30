[English](README.md) | [Français](README.fr.md)

# CAIO Release Gate — Quality Gate MCP App & Zero-Credit Repo Auditor

> **Executive MBA / CAIO Quality Standard (RNCP Level 7)**  
> **MCP App (`ui://`)** transforming release verification into an industrial, auditable quality gate: 8 standardized CAIO checkpoints across 4 pillars, real-time Kanban/List UI, and a 100% deterministic, read-only local repository auditor (`audit_local_repo`, 0 credits).

---

## 1. Architecture & Governance Model

CAIO Release Gate runs as a zero-dependency **Model Context Protocol (MCP)** stdio server (`mcp/server.cjs`) paired with a self-contained **SEP-1865 `ui://` application** (`ui/app.html`, CSP `default-src 'none'`):

```mermaid
flowchart LR
    UI["CAIO Release Gate UI<br/>(ui://release-checklist/app.html)"]
    Srv["release-checklist<br/>(Local Node.js MCP Server)"]
    Store["Local JSON Store<br/>(${PLUGIN_DATA}/checklists.json)"]
    Repo["Target Local Git Repo<br/>(Strict Read-Only)"]

    UI <-->|"app_mutate_checklist (app-only)"| Srv
    UI -->|"audit_local_repo (0 cr.)"| Srv
    Srv <-->|"Isolated persistence"| Store
    Srv -->|"fs + execFileSync (array args)"| Repo
```

### Surfaces & Capabilities
- **Inline Chat (`show_release_checklist`, `add_checklist_item`, `update_checklist_item`)** — interactive checklist embedded directly in conversation turns.
- **Side Pane & Full Page (`open_release_checklist`)** — `aux_pane` and `global` sidebar entrypoints with 4-column Kanban board and List view toggle.
- **Zero-Credit Local Auditor (`audit_local_repo`)** — deterministic, strictly read-only inspection of any local repository (Windows paths with spaces supported via `execFileSync` argument arrays, `shell: false`), with optional `sync_release_id` card synchronization.
- **Graceful Degradation** — on CLI or headless MCP hosts without `ui://`, every tool returns clean structured Markdown or JSON.

---

## 2. Standard Template: Sas Qualité CAIO (8 Cards / 4 Categories)

Every default release and every newly created release (`+ Release`) initializes with **8 standardized checkpoints** (2 per category):

| ID | Category | Checkpoint | Priority | Owner | Auto-Sync |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rc-1` | Code & Tests | Suite de tests 100 % hors ligne au vert (pytest / node --test, sockets coupées) | High | `@QA` | Human / CI |
| `rc-2` | Code & Tests | Normalisation multi-OS stricte en LF (.gitattributes et 0 CRLF vérifié) | High | `@Core` | `lf_normalization` |
| `rc-3` | Sécurité | Scan anti-secrets et anti-chemins personnels (0 .env, clé API ou répertoire utilisateur suivi) | High | `@SecOps` | `secrets_and_paths` |
| `rc-4` | Sécurité | Verrous déterministes et FinOps actifs (Decimal, RBAC SQL, extra=forbid, human_go / C2PA) | High | `@CAIO` | Human Gate |
| `rc-5` | Docs | Parité bilingue README.md / README.fr.md (sélecteur EN/FR ligne 1 et métriques alignées) | High | `@Docs` | `bilingual_docs` |
| `rc-6` | Docs | Gouvernance AGENTS.md et synthèse COMEX docs/EXECUTIVE_BRIEF_EN.md présentes | Medium | `@CAIO` | `governance_brief` |
| `rc-7` | Déploiement | Traçabilité Git des preuves mesurées (!benchmarks/*.md suivis, aucun lien 404) | High | `@Release` | `benchmarks_traceability` |
| `rc-8` | Déploiement | Nettoyage des caches, revue humaine git status / diff et push sur dépôt privé | High | `@CAIO` | Human Gate |

---

## 3. Deterministic Read-Only Audit (`audit_local_repo`, 0 Credits)

Invokable by the agent or directly from the UI header button **« Scanner un dépôt local (0 cr.) »** (with offline simulation in standalone browser preview):

1. **`lf_normalization` (`rc-2`)** — Verifies `.gitattributes` contains `eol=lf` and scans tracked text files for `0` CRLF (`\r\n`).
2. **`secrets_and_paths` (`rc-3`)** — Verifies zero tracked sensitive files (`.env`, `*.pem`, `*.key`, `mcp_config.json`) and scans content for personal path leaks or API token patterns.
3. **`bilingual_docs` (`rc-5`)** — Verifies `README.md` and `README.fr.md` exist and start on line 1 with `[English](README.md) | [Français](README.fr.md)`.
4. **`governance_brief` (`rc-6`)** — Verifies `AGENTS.md` and `docs/EXECUTIVE_BRIEF_EN.md` are present and non-empty.
5. **`benchmarks_traceability` (`rc-7`)** — Ensures any `benchmarks/*.md` files on disk are not git-ignored (`PASS` / `WARN` / `FAIL`).

When `sync_release_id` is supplied, technical cards (`rc-2`, `rc-3`, `rc-5`, `rc-6`, `rc-7`) update automatically (`PASS` → `done`, `FAIL` → `blocked`), while human-judgment gates (`rc-1`, `rc-4`, `rc-8`) are never overwritten.

---

## 4. Quickstart & Offline Verification

### Installation
1. Copy anonymized templates if customizing locally:
   ```bash
   cp .env.example .env
   cp mcp.example.json mcp_config.json
   ```
2. Configure local overrides if needed (`.env` and `mcp_config.json` are excluded by `.gitignore`).
3. Launch the interactive panel via `open_release_checklist` or embed in chat via `show_release_checklist`.

### Offline Automated Tests (Zero Network / Zero Credits)
```bash
node --test tests/test_mcp_server.mjs
```
*(On environments where `node` is not on `PATH`, run via Antigravity's bundled runtime with `ELECTRON_RUN_AS_NODE=1`.)*

---

## 5. Governance & Documentation
- [AGENTS.md](AGENTS.md) — Zero Secret doctrine, read-only audit rules, Windows path safety, and mandatory checks.
- [docs/EXECUTIVE_BRIEF_EN.md](docs/EXECUTIVE_BRIEF_EN.md) — One-page COMEX / Executive MBA brief (AI Act & GDPR readiness).
- [README.fr.md](README.fr.md) — Documentation complète en français.
