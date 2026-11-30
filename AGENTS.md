# AGENTS.md — Normative Governance & Engineering Rules

This file defines mandatory engineering, security, FinOps, and quality-gate rules for **CAIO Release Gate** (`release-checklist`). All human contributors and AI agents operating in this repository must strictly enforce these rules.

## 1. Zero Secret & Zero Personal Path Doctrine
- **Never commit secrets or local paths**: OAuth tokens, session cookies, API keys, private certificates/keys (`*.pem`, `*.key`), `.env` files, active `mcp_config.json`, local state files (`checklists.json`, `data/`), or hardcoded personal filesystem paths (e.g., Windows user profile directories or `/home/<user>/`) must NEVER appear in any tracked file, test fixture, or documentation file.
- **Templates only**: Only anonymized templates (`.env.example`, `mcp.example.json`) using empty values or `${PLUGIN_ROOT}` / `${PLUGIN_DATA}` placeholders are allowed in Git.
- **Gitignore enforcement**: `.env`, `.env.*` (except `!.env.example`), `mcp_config.json` (except `!mcp.example.json`), `*.local.json`, `checklists.json`, `data/`, `drafts/`, `*.pem`, `*.key`, `node_modules/`, `__pycache__/`, and `.pytest_cache/` must stay excluded from tracking.

## 2. Strict Read-Only Audit (`audit_local_repo`)
- The `audit_local_repo` MCP tool is **100% deterministic, 0-credit, and strictly read-only** on the inspected `repo_path`.
- It must **never** modify, create, stage, commit, or delete any file inside the target repository being audited.
- Synchronization via `sync_release_id` updates only automated technical gate cards (`rc-2`, `rc-3`, `rc-5`, `rc-6`, `rc-7`) inside this plugin's own data store and **never** overrides human-judgment gates (`rc-1` test validation, `rc-4` deterministic/FinOps verifications, `rc-8` human diff review & private push).

## 3. Windows Paths & Subprocess Safety
- All filesystem and Git subprocess calls in `mcp/server.cjs` and `tests/test_mcp_server.mjs` must use Node native APIs (`node:fs`, `node:path`, `node:child_process.execFileSync`) with **argument arrays** and **`shell: false`**.
- Never interpolate user-supplied `repo_path` strings into shell commands; always support Windows paths containing spaces and Unicode characters safely.

## 4. Line Endings & UI Hygiene
- `.gitattributes` enforces `* text=auto eol=lf`. All text files in the repository must use **LF (`\n`)** line endings with **0 CRLF (`\r\n`)** remaining.
- Keep `ui/app.html` self-contained (CSP `default-src 'none'`, zero external runtime CDN requests) while preserving the Kanban/List toggle, progress metrics, release switcher, filters, and the `Scanner un dépôt local (0 cr.)` header action.

## 5. Scope Lock & Git Safety
- Modifications are strictly locked to this plugin repository directory. Do not modify external repositories or unrelated system files.
- Never run `git commit` or `git push` without explicit human validation.

## 6. Mandatory Pre-Commit Verification Commands
Before committing or releasing any change, run **100% offline** verification and confirm all checks pass:

```bash
# 1. Offline Node MCP App & audit test suite (zero network / zero credits)
node --test tests/test_mcp_server.mjs
# Or via Antigravity bundled Electron Node runtime:
# ELECTRON_RUN_AS_NODE=1 "<antigravity-exe>" --test tests/test_mcp_server.mjs

# 2. Verify 0 CRLF line endings across repository text files
git ls-files --eol

# 3. Inspect working tree & diff
git status
git diff --stat
```

If any test fails, any CRLF line ending persists, or any secret/personal path pattern matches, **stop immediately** and fix before committing.
