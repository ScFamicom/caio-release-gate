#!/usr/bin/env agy-node
/**
 * CAIO Release Gate (Release Checklist) MCP App Server
 * Serves interactive ui:// HTML views for inline chat, side pane (aux_pane),
 * and full-page sidebar (global), with persistent JSON storage, graceful
 * Markdown fallback for non-UI clients, and a 0-credit deterministic read-only
 * repository audit tool (audit_local_repo).
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const readline = require('node:readline');
const { execFileSync } = require('node:child_process');

const APP_URI = 'ui://release-checklist/app.html';
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const DEFAULT_HTML_PATH = path.join(PLUGIN_ROOT, 'ui', 'app.html');

function parseArgs(argv) {
  let dataDir =
    process.env.RELEASE_CHECKLIST_DATA_DIR ||
    path.join(os.homedir(), '.gemini', 'config', 'release-checklist-data');
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--data-dir=')) {
      dataDir = arg.slice('--data-dir='.length);
    } else if (arg === '--data-dir' && argv[i + 1]) {
      dataDir = argv[++i];
    }
  }
  return { dataDir };
}

const { dataDir: DATA_DIR } = parseArgs(process.argv.slice(2));
const STORE_PATH = path.join(DATA_DIR, 'checklists.json');

const CATEGORIES = ['Code & Tests', 'Sécurité', 'Docs', 'Déploiement'];
const STATUSES = ['todo', 'in_progress', 'done', 'blocked'];
const PRIORITIES = ['high', 'medium', 'low'];

function defaultCaioItems(now) {
  return [
    {
      id: 'rc-1',
      title: 'Suite de tests 100 % hors ligne au vert (pytest / node --test, sockets coupées)',
      category: 'Code & Tests',
      status: 'todo',
      priority: 'high',
      owner: '@QA',
      notes: 'Validation humaine/CI requise : aucune dépendance réseau ni crédit consommé.',
      updatedAt: now,
    },
    {
      id: 'rc-2',
      title: 'Normalisation multi-OS stricte en LF (.gitattributes et 0 CRLF vérifié)',
      category: 'Code & Tests',
      status: 'todo',
      priority: 'high',
      owner: '@Core',
      notes: 'Vérifiable automatiquement via audit_local_repo (critère lf_normalization).',
      updatedAt: now,
    },
    {
      id: 'rc-3',
      title: 'Scan anti-secrets et anti-chemins personnels (0 .env, clé API ou répertoire utilisateur suivi)',
      category: 'Sécurité',
      status: 'todo',
      priority: 'high',
      owner: '@SecOps',
      notes: 'Vérifiable automatiquement via audit_local_repo (critère secrets_and_paths).',
      updatedAt: now,
    },
    {
      id: 'rc-4',
      title: 'Verrous déterministes et FinOps actifs (Decimal, RBAC SQL, extra=forbid, human_go / C2PA)',
      category: 'Sécurité',
      status: 'todo',
      priority: 'high',
      owner: '@CAIO',
      notes: 'Contrôle d’architecture et de conformité humaine obligatoire avant GO.',
      updatedAt: now,
    },
    {
      id: 'rc-5',
      title: 'Parité bilingue README.md / README.fr.md (sélecteur EN/FR ligne 1 et métriques alignées)',
      category: 'Docs',
      status: 'todo',
      priority: 'high',
      owner: '@Docs',
      notes: 'Vérifiable automatiquement via audit_local_repo (critère bilingual_docs).',
      updatedAt: now,
    },
    {
      id: 'rc-6',
      title: 'Gouvernance AGENTS.md et synthèse COMEX docs/EXECUTIVE_BRIEF_EN.md présentes',
      category: 'Docs',
      status: 'todo',
      priority: 'medium',
      owner: '@CAIO',
      notes: 'Vérifiable automatiquement via audit_local_repo (critère governance_brief).',
      updatedAt: now,
    },
    {
      id: 'rc-7',
      title: 'Traçabilité Git des preuves mesurées (!benchmarks/*.md suivis, aucun lien 404)',
      category: 'Déploiement',
      status: 'todo',
      priority: 'high',
      owner: '@Release',
      notes: 'Vérifiable automatiquement via audit_local_repo (critère benchmarks_traceability).',
      updatedAt: now,
    },
    {
      id: 'rc-8',
      title: 'Nettoyage des caches, revue humaine git status / diff et push sur dépôt privé',
      category: 'Déploiement',
      status: 'todo',
      priority: 'high',
      owner: '@CAIO',
      notes: 'Jugement humain final requis — jamais écrasé par la synchronisation automatique.',
      updatedAt: now,
    },
  ];
}

function defaultStore() {
  const now = new Date().toISOString();
  return {
    activeReleaseId: 'v1.0.0',
    releases: [
      {
        id: 'v1.0.0',
        name: 'v1.0.0 — Sas Qualité CAIO (Standard RNCP 7)',
        targetDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
        updatedAt: now,
        items: defaultCaioItems(now),
      },
    ],
  };
}

function loadStore() {
  try {
    if (fs.existsSync(STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
      if (parsed && Array.isArray(parsed.releases) && parsed.releases.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.error('[release-checklist] Failed to load store:', err.message);
  }
  const initial = defaultStore();
  saveStore(initial);
  return initial;
}

function saveStore(store) {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.error('[release-checklist] Failed to save store:', err.message);
  }
}

function getRelease(store, releaseId) {
  const id = releaseId || store.activeReleaseId;
  let rel = store.releases.find((r) => r.id === id || r.name === id);
  if (!rel) {
    rel = store.releases[0];
  }
  return rel;
}

function computeStats(items) {
  const total = items.length;
  const done = items.filter((i) => i.status === 'done').length;
  const inProgress = items.filter((i) => i.status === 'in_progress').length;
  const blocked = items.filter((i) => i.status === 'blocked').length;
  const todo = items.filter((i) => i.status === 'todo').length;
  const percent = total === 0 ? 100 : Math.round((done / total) * 100);
  const readiness = blocked > 0 ? 'blocked' : percent === 100 ? 'ready' : 'in_progress';
  return { total, done, inProgress, blocked, todo, percent, readiness };
}

function buildPayload(store, opts = {}) {
  const release = getRelease(store, opts.release);
  const filterCategory = opts.category || 'all';
  const filterStatus = opts.status || 'all';
  const stats = computeStats(release.items);
  return {
    view: opts.view || 'board',
    activeReleaseId: release.id,
    release,
    releases: store.releases.map((r) => ({
      id: r.id,
      name: r.name,
      targetDate: r.targetDate,
      stats: computeStats(r.items),
    })),
    stats,
    filters: { category: filterCategory, status: filterStatus },
    categories: CATEGORIES,
    lastAction: opts.lastAction || null,
  };
}

function formatMarkdown(payload) {
  const { release, stats } = payload;
  const statusIcon = { done: '[x]', in_progress: '[~]', blocked: '[!]', todo: '[ ]' };
  const readinessLabel =
    stats.readiness === 'ready'
      ? 'GO (Prêt pour publication)'
      : stats.readiness === 'blocked'
        ? 'NO-GO (Éléments bloqués)'
        : 'EN COURS';
  const lines = [
    `## CAIO Release Gate — ${release.name}`,
    `Statut : **${readinessLabel}** | Progression : **${stats.done}/${stats.total} (${stats.percent}%)** (En cours : ${stats.inProgress}, Bloqués : ${stats.blocked}, À faire : ${stats.todo})`,
    '',
  ];
  for (const item of release.items) {
    const icon = statusIcon[item.status] || '[ ]';
    const meta = [item.category, item.priority, item.owner].filter(Boolean).join(' · ');
    lines.push(`- ${icon} **${item.title}** (\`${item.id}\` — ${meta})`);
  }
  return lines.join('\n');
}

function makeId(prefix = 'rc') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

// ---------------------------------------------------------------------------
// Deterministic Read-Only Local Repository Auditor (0 credits, no shell: true)
// ---------------------------------------------------------------------------

const BINARY_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.ico', '.bmp', '.tiff',
  '.pdf', '.zip', '.gz', '.tar', '.7z', '.rar',
  '.mp3', '.wav', '.ogg', '.flac', '.aac', '.m4a', '.mp4', '.mov', '.webm',
  '.woff', '.woff2', '.ttf', '.otf', '.eot',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.pyc', '.pyo',
]);

const BILINGUAL_SELECTOR = '[English](README.md) | [Français](README.fr.md)';

// Human-judgment gates (rc-1 tests, rc-4 FinOps/architecture, rc-8 human review & push)
// are intentionally excluded from automated status synchronization.
const AUDIT_TO_CARD_ID = {
  lf_normalization: 'rc-2',
  secrets_and_paths: 'rc-3',
  bilingual_docs: 'rc-5',
  governance_brief: 'rc-6',
  benchmarks_traceability: 'rc-7',
};

function runGit(repoPath, gitArgs) {
  return execFileSync('git', ['-C', repoPath, ...gitArgs], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
}

function parseNullDelimited(output) {
  if (!output) return [];
  return output.split('\0').filter((entry) => entry.length > 0);
}

function walkFilesFallback(rootDir, relBase = '') {
  const results = [];
  const entries = fs.readdirSync(path.join(rootDir, relBase), { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === '.git' || entry.name === 'node_modules' || entry.name === '__pycache__' || entry.name === '.venv') {
      continue;
    }
    const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      results.push(...walkFilesFallback(rootDir, rel));
    } else if (entry.isFile()) {
      results.push(rel);
    }
  }
  return results;
}

function isBinaryBuffer(buf) {
  const sampleLen = Math.min(buf.length, 8192);
  for (let i = 0; i < sampleLen; i++) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function readTextSafe(absPath) {
  const ext = path.extname(absPath).toLowerCase();
  if (BINARY_EXTENSIONS.has(ext)) return null;
  let stat;
  try {
    stat = fs.statSync(absPath);
  } catch {
    return null;
  }
  if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
  const buf = fs.readFileSync(absPath);
  if (isBinaryBuffer(buf)) return null;
  return buf.toString('utf8');
}

function buildSecretDetectors() {
  // Patterns constructed dynamically so this file never embeds literal triggers.
  return [
    {
      label: 'personal_windows_path',
      regex: new RegExp(['Users', '[^\\s"\'`\\\\/]+'].join('\\\\+'), 'i'),
    },
    {
      label: 'personal_windows_slash_path',
      regex: new RegExp(['[A-Za-z]:', 'Users', '[^\\s"\'`\\\\/]+'].join('/'), 'i'),
    },
    {
      label: 'personal_unix_home_path',
      regex: new RegExp('/home/[A-Za-z0-9._-]+'),
    },
    {
      label: 'github_token',
      regex: new RegExp(['ghp', '[A-Za-z0-9]{10,}'].join('_')),
    },
    {
      label: 'github_pat',
      regex: new RegExp(['github', 'pat', '[A-Za-z0-9_]{20,}'].join('_')),
    },
    {
      label: 'api_sk_token',
      regex: new RegExp(['sk', '[A-Za-z0-9]{16,}'].join('-')),
    },
    {
      label: 'google_api_key',
      regex: new RegExp('AIza' + '[0-9A-Za-z\\-_]{30,}'),
    },
    {
      label: 'slack_token',
      regex: new RegExp('xox[baprs]' + '-[0-9A-Za-z\\-]{10,}'),
    },
    {
      label: 'private_key_block',
      regex: new RegExp('-----' + 'BEGIN [A-Z ]*PRIVATE KEY-----'),
    },
    {
      label: 'bearer_token',
      regex: new RegExp('Bearer\\s+' + '[A-Za-z0-9._\\-]{20,}'),
    },
  ];
}

function isSensitiveTrackedPath(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  const base = path.posix.basename(norm);
  const lower = base.toLowerCase();

  if (lower === '.env' || lower.startsWith('.env.')) {
    const allowed = new Set(['.env.example', '.env.template', '.env.sample']);
    return !allowed.has(lower);
  }
  if (lower.endsWith('.pem') || lower.endsWith('.key')) {
    return true;
  }
  if (lower === 'mcp_config.json') {
    return true;
  }
  return false;
}

function auditLocalRepo(repoPathInput) {
  const rawInput = String(repoPathInput || '').trim();
  if (!rawInput) {
    throw new Error('Le paramètre repo_path est requis.');
  }
  const repoPath = path.resolve(rawInput);
  if (!fs.existsSync(repoPath) || !fs.statSync(repoPath).isDirectory()) {
    throw new Error(`Dépôt local introuvable ou non valide : ${repoPath}`);
  }

  let isGitRepo = false;
  let trackedFiles = [];
  let untrackedFiles = [];

  try {
    const inside = runGit(repoPath, ['rev-parse', '--is-inside-work-tree']).trim();
    isGitRepo = inside === 'true';
  } catch {
    isGitRepo = false;
  }

  if (isGitRepo) {
    try {
      trackedFiles = parseNullDelimited(runGit(repoPath, ['ls-files', '-z']));
    } catch {
      trackedFiles = [];
    }
    try {
      untrackedFiles = parseNullDelimited(runGit(repoPath, ['ls-files', '--others', '--exclude-standard', '-z']));
    } catch {
      untrackedFiles = [];
    }
  }

  const filesToScan = trackedFiles.length > 0
    ? trackedFiles
    : (isGitRepo ? untrackedFiles : walkFilesFallback(repoPath));

  // --- Check (a): .gitattributes with eol=lf and 0 CRLF on tracked text files ---
  const gitattributesPath = path.join(repoPath, '.gitattributes');
  const hasGitattributes = fs.existsSync(gitattributesPath) && fs.statSync(gitattributesPath).isFile();
  let hasEolLf = false;
  if (hasGitattributes) {
    const gaText = fs.readFileSync(gitattributesPath, 'utf8');
    hasEolLf = /\beol=lf\b/i.test(gaText);
  }

  const crlfFiles = [];
  let textFilesScanned = 0;
  for (const rel of filesToScan) {
    const abs = path.join(repoPath, rel);
    const content = readTextSafe(abs);
    if (content === null) continue;
    textFilesScanned++;
    if (content.includes('\r\n')) {
      crlfFiles.push(rel);
    }
  }

  const lfPass = hasGitattributes && hasEolLf && crlfFiles.length === 0;
  const lfStatus = lfPass ? 'PASS' : 'FAIL';
  const lfReasons = [];
  if (!hasGitattributes) lfReasons.push('.gitattributes manquant');
  else if (!hasEolLf) lfReasons.push('règle eol=lf absente dans .gitattributes');
  if (crlfFiles.length > 0) lfReasons.push(`${crlfFiles.length} fichier(s) avec CRLF`);

  // --- Check (b): No tracked sensitive files + regex leak scan ---
  const sensitiveCandidates = trackedFiles.length > 0 ? trackedFiles : filesToScan;
  const sensitiveFiles = sensitiveCandidates.filter(isSensitiveTrackedPath);
  const detectors = buildSecretDetectors();
  const leakFindings = [];

  for (const rel of filesToScan) {
    const abs = path.join(repoPath, rel);
    const content = readTextSafe(abs);
    if (content === null) continue;
    for (const { label, regex } of detectors) {
      if (regex.test(content)) {
        leakFindings.push({ file: rel, rule: label });
      }
    }
  }

  const secPass = sensitiveFiles.length === 0 && leakFindings.length === 0;
  const secStatus = secPass ? 'PASS' : 'FAIL';
  const secReasons = [];
  if (sensitiveFiles.length > 0) secReasons.push(`fichier(s) sensible(s) : ${sensitiveFiles.join(', ')}`);
  if (leakFindings.length > 0) secReasons.push(`${leakFindings.length} fuite(s) potentielle(s) détectée(s)`);

  // --- Check (c): README.md + README.fr.md with bilingual selector on line 1 ---
  const readmeEnPath = path.join(repoPath, 'README.md');
  const readmeFrPath = path.join(repoPath, 'README.fr.md');
  const hasReadmeEn = fs.existsSync(readmeEnPath) && fs.statSync(readmeEnPath).isFile();
  const hasReadmeFr = fs.existsSync(readmeFrPath) && fs.statSync(readmeFrPath).isFile();

  const firstLine = (p) => {
    const txt = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
    return (txt.split(/\r?\n/)[0] || '').trim();
  };

  const enSelectorOk = hasReadmeEn && firstLine(readmeEnPath) === BILINGUAL_SELECTOR;
  const frSelectorOk = hasReadmeFr && firstLine(readmeFrPath) === BILINGUAL_SELECTOR;
  const docsPass = hasReadmeEn && hasReadmeFr && enSelectorOk && frSelectorOk;
  const docsStatus = docsPass ? 'PASS' : 'FAIL';
  const docsReasons = [];
  if (!hasReadmeEn) docsReasons.push('README.md manquant');
  else if (!enSelectorOk) docsReasons.push('sélecteur EN/FR manquant en ligne 1 de README.md');
  if (!hasReadmeFr) docsReasons.push('README.fr.md manquant');
  else if (!frSelectorOk) docsReasons.push('sélecteur EN/FR manquant en ligne 1 de README.fr.md');

  // --- Check (d): AGENTS.md + docs/EXECUTIVE_BRIEF_EN.md ---
  const agentsPath = path.join(repoPath, 'AGENTS.md');
  const briefPath = path.join(repoPath, 'docs', 'EXECUTIVE_BRIEF_EN.md');
  const hasAgents = fs.existsSync(agentsPath) && fs.statSync(agentsPath).isFile() && fs.statSync(agentsPath).size > 0;
  const hasBrief = fs.existsSync(briefPath) && fs.statSync(briefPath).isFile() && fs.statSync(briefPath).size > 0;
  const govPass = hasAgents && hasBrief;
  const govStatus = govPass ? 'PASS' : 'FAIL';
  const govReasons = [];
  if (!hasAgents) govReasons.push('AGENTS.md manquant ou vide');
  if (!hasBrief) govReasons.push('docs/EXECUTIVE_BRIEF_EN.md manquant ou vide');

  // --- Check (e): benchmarks/*.md on disk not git-ignored ---
  const benchmarksDir = path.join(repoPath, 'benchmarks');
  const benchmarkFilesOnDisk = [];
  const ignoredBenchmarks = [];
  const untrackedBenchmarks = [];

  if (fs.existsSync(benchmarksDir) && fs.statSync(benchmarksDir).isDirectory()) {
    for (const entry of fs.readdirSync(benchmarksDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) {
        const rel = `benchmarks/${entry.name}`;
        benchmarkFilesOnDisk.push(rel);
        if (isGitRepo) {
          let isIgnored = false;
          try {
            runGit(repoPath, ['check-ignore', '--', rel]);
            isIgnored = true;
          } catch {
            isIgnored = false;
          }
          if (isIgnored) {
            ignoredBenchmarks.push(rel);
          } else if (!trackedFiles.includes(rel)) {
            untrackedBenchmarks.push(rel);
          }
        }
      }
    }
  }

  let benchStatus = 'PASS';
  let benchSummary = 'Aucun fichier benchmarks/*.md ignoré par Git.';
  if (benchmarkFilesOnDisk.length === 0) {
    benchStatus = 'PASS';
    benchSummary = 'Aucun rapport benchmarks/*.md sur disque (rien d’ignoré).';
  } else if (ignoredBenchmarks.length > 0) {
    benchStatus = 'FAIL';
    benchSummary = `Rapport(s) benchmarks/*.md ignoré(s) par Git : ${ignoredBenchmarks.join(', ')}`;
  } else if (untrackedBenchmarks.length > 0) {
    benchStatus = 'WARN';
    benchSummary = `Rapport(s) benchmarks/*.md non ignoré(s) mais pas encore suivis : ${untrackedBenchmarks.join(', ')}`;
  } else {
    benchStatus = 'PASS';
    benchSummary = `${benchmarkFilesOnDisk.length} rapport(s) benchmarks/*.md suivis dans Git.`;
  }

  const checks = [
    {
      key: 'lf_normalization',
      cardId: AUDIT_TO_CARD_ID.lf_normalization,
      label: 'Normalisation LF & .gitattributes',
      status: lfStatus,
      summary: lfPass
        ? `.gitattributes (eol=lf) présent et 0 CRLF sur ${textFilesScanned} fichier(s) texte.`
        : lfReasons.join(' ; '),
      details: { hasGitattributes, hasEolLf, textFilesScanned, crlfFiles },
    },
    {
      key: 'secrets_and_paths',
      cardId: AUDIT_TO_CARD_ID.secrets_and_paths,
      label: 'Scan anti-secrets & anti-chemins personnels',
      status: secStatus,
      summary: secPass
        ? `0 fichier sensible et 0 fuite de secret/chemin sur ${textFilesScanned} fichier(s).`
        : secReasons.join(' ; '),
      details: { sensitiveFiles, leakFindings },
    },
    {
      key: 'bilingual_docs',
      cardId: AUDIT_TO_CARD_ID.bilingual_docs,
      label: 'Parité bilingue README.md / README.fr.md',
      status: docsStatus,
      summary: docsPass
        ? 'README.md et README.fr.md présents avec sélecteur EN/FR en ligne 1.'
        : docsReasons.join(' ; '),
      details: { hasReadmeEn, hasReadmeFr, enSelectorOk, frSelectorOk },
    },
    {
      key: 'governance_brief',
      cardId: AUDIT_TO_CARD_ID.governance_brief,
      label: 'Gouvernance AGENTS.md & Brief COMEX',
      status: govStatus,
      summary: govPass
        ? 'AGENTS.md et docs/EXECUTIVE_BRIEF_EN.md présents.'
        : govReasons.join(' ; '),
      details: { hasAgents, hasBrief },
    },
    {
      key: 'benchmarks_traceability',
      cardId: AUDIT_TO_CARD_ID.benchmarks_traceability,
      label: 'Traçabilité Git benchmarks/*.md',
      status: benchStatus,
      summary: benchSummary,
      details: { benchmarkFilesOnDisk, ignoredBenchmarks, untrackedBenchmarks },
    },
  ];

  const pass = checks.filter((c) => c.status === 'PASS').length;
  const warn = checks.filter((c) => c.status === 'WARN').length;
  const fail = checks.filter((c) => c.status === 'FAIL').length;
  const overall = fail > 0 ? 'FAIL' : warn > 0 ? 'WARN' : 'PASS';

  return {
    tool: 'audit_local_repo',
    readOnly: true,
    creditsUsed: 0,
    repoPath,
    isGitRepo,
    auditedAt: new Date().toISOString(),
    overall,
    summary: { total: checks.length, pass, warn, fail },
    checks,
  };
}

function syncAuditToRelease(store, releaseId, report) {
  const rel = getRelease(store, releaseId);
  const now = new Date().toISOString();
  const updatedCards = [];

  for (const check of report.checks) {
    const cardId = check.cardId;
    if (!cardId) continue;
    const item = rel.items.find((i) => i.id === cardId);
    if (!item) continue;

    let nextStatus = null;
    if (check.status === 'PASS') nextStatus = 'done';
    else if (check.status === 'FAIL') nextStatus = 'blocked';

    if (nextStatus && item.status !== nextStatus) {
      item.status = nextStatus;
      item.notes = `[Audit ${report.auditedAt.slice(0, 10)}] ${check.status} — ${check.summary}`;
      item.updatedAt = now;
      updatedCards.push({ id: item.id, status: item.status });
    } else if (nextStatus) {
      updatedCards.push({ id: item.id, status: item.status });
    }
  }

  rel.updatedAt = now;
  saveStore(store);
  return { release: rel, updatedCards };
}

// ---------------------------------------------------------------------------
// MCP Tool Definitions
// ---------------------------------------------------------------------------

const INLINE_META = {
  ui: { resourceUri: APP_URI },
};

const PANE_META = {
  ui: { resourceUri: APP_URI },
  'com.google.antigravity/ui': {
    entrypoints: [
      { type: 'aux_pane', title: 'CAIO Release Gate' },
      { type: 'global', title: 'CAIO Release Gate' },
    ],
  },
};

const APP_ONLY_META = {
  ui: { visibility: ['app'] },
};

const TOOLS = [
  {
    name: 'open_release_checklist',
    title: 'CAIO Release Gate',
    description:
      'Ouvre le tableau interactif CAIO Release Gate (Sas Qualité CAIO) dans le panneau latéral (aux_pane) ou en pleine page. Tous les arguments sont optionnels.',
    inputSchema: {
      type: 'object',
      properties: {
        release: {
          type: 'string',
          description: 'Identifiant ou nom de la release à afficher (optionnel).',
        },
      },
    },
    _meta: PANE_META,
  },
  {
    name: 'show_release_checklist',
    title: 'Afficher CAIO Release Gate dans le chat',
    description:
      'Affiche la liste de contrôle de publication CAIO interactive directement inline dans la conversation.',
    inputSchema: {
      type: 'object',
      properties: {
        release: { type: 'string', description: 'Release cible (optionnel).' },
        category: {
          type: 'string',
          enum: ['all', ...CATEGORIES],
          description: 'Filtrer par catégorie (optionnel).',
        },
        status: {
          type: 'string',
          enum: ['all', ...STATUSES],
          description: 'Filtrer par statut (optionnel).',
        },
      },
    },
    _meta: INLINE_META,
  },
  {
    name: 'add_checklist_item',
    title: 'Ajouter un élément à la Release Checklist',
    description: 'Ajoute un nouvel élément à la liste de contrôle de publication et affiche la liste mise à jour.',
    inputSchema: {
      type: 'object',
      required: ['title'],
      properties: {
        title: { type: 'string', description: 'Intitulé de l’élément à vérifier.' },
        category: {
          type: 'string',
          enum: CATEGORIES,
          description: 'Catégorie (défaut: Code & Tests).',
        },
        priority: {
          type: 'string',
          enum: PRIORITIES,
          description: 'Priorité (défaut: medium).',
        },
        owner: { type: 'string', description: 'Responsable ou équipe (optionnel).' },
        notes: { type: 'string', description: 'Notes ou critères d’acceptation (optionnel).' },
        release: { type: 'string', description: 'Release cible (optionnel).' },
      },
    },
    _meta: INLINE_META,
  },
  {
    name: 'update_checklist_item',
    title: 'Mettre à jour un élément de la Release Checklist',
    description:
      'Modifie le statut, la priorité, le responsable ou le titre d’un élément existant de la liste de contrôle.',
    inputSchema: {
      type: 'object',
      required: ['itemId'],
      properties: {
        itemId: { type: 'string', description: 'Identifiant de l’élément (ex: rc-4).' },
        status: { type: 'string', enum: STATUSES, description: 'Nouveau statut.' },
        priority: { type: 'string', enum: PRIORITIES, description: 'Nouvelle priorité.' },
        owner: { type: 'string', description: 'Nouveau responsable.' },
        title: { type: 'string', description: 'Nouveau titre.' },
        notes: { type: 'string', description: 'Nouvelles notes.' },
        release: { type: 'string', description: 'Release cible (optionnel).' },
      },
    },
    _meta: INLINE_META,
  },
  {
    name: 'audit_local_repo',
    title: 'Auditer un dépôt local (0 crédit, lecture seule)',
    description:
      'Outil déterministe et strictement en lecture seule (0 crédit) qui audite un dépôt local (LF/.gitattributes, secrets/chemins personnels, README EN/FR, AGENTS.md + Executive Brief, benchmarks/*.md). Peut synchroniser les cartes techniques d’une release via sync_release_id sans toucher aux contrôles humains finaux.',
    inputSchema: {
      type: 'object',
      required: ['repo_path'],
      properties: {
        repo_path: {
          type: 'string',
          description: 'Chemin absolu ou relatif du dépôt local à auditer (supporte les espaces Windows).',
        },
        sync_release_id: {
          type: 'string',
          description: 'Identifiant ou nom optionnel de la release à synchroniser automatiquement avec les résultats.',
        },
      },
    },
  },
  {
    name: 'app_mutate_checklist',
    title: 'Mutation interne UI',
    description: 'Outil réservé à l’interface UI pour persister les modifications en temps réel.',
    inputSchema: {
      type: 'object',
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['get', 'toggle', 'set_status', 'add', 'delete', 'switch_release', 'create_release', 'reset'],
        },
        release: { type: 'string' },
        itemId: { type: 'string' },
        status: { type: 'string' },
        title: { type: 'string' },
        category: { type: 'string' },
        priority: { type: 'string' },
        owner: { type: 'string' },
        notes: { type: 'string' },
        releaseName: { type: 'string' },
        targetDate: { type: 'string' },
      },
    },
    _meta: APP_ONLY_META,
  },
];

function handleToolCall(name, args = {}) {
  const store = loadStore();
  const now = new Date().toISOString();

  if (name === 'open_release_checklist') {
    if (args.release) {
      const target = getRelease(store, args.release);
      store.activeReleaseId = target.id;
      saveStore(store);
    }
    const payload = buildPayload(store, { release: args.release, view: 'board' });
    return {
      content: [{ type: 'text', text: formatMarkdown(payload) }],
      structuredContent: payload,
    };
  }

  if (name === 'show_release_checklist') {
    const payload = buildPayload(store, {
      release: args.release,
      category: args.category || 'all',
      status: args.status || 'all',
      view: 'inline',
    });
    return {
      content: [{ type: 'text', text: formatMarkdown(payload) }],
      structuredContent: payload,
    };
  }

  if (name === 'add_checklist_item') {
    const rel = getRelease(store, args.release);
    const title = String(args.title || '').trim();
    if (!title) {
      return { isError: true, content: [{ type: 'text', text: 'Le titre est requis.' }] };
    }
    const item = {
      id: makeId('rc'),
      title,
      category: CATEGORIES.includes(args.category) ? args.category : 'Code & Tests',
      status: 'todo',
      priority: PRIORITIES.includes(args.priority) ? args.priority : 'medium',
      owner: String(args.owner || '').trim(),
      notes: String(args.notes || '').trim(),
      updatedAt: now,
    };
    rel.items.unshift(item);
    rel.updatedAt = now;
    saveStore(store);
    const payload = buildPayload(store, {
      release: rel.id,
      view: 'inline',
      lastAction: `Ajouté : ${item.title}`,
    });
    return {
      content: [{ type: 'text', text: `Élément ajouté (\`${item.id}\`).\n\n${formatMarkdown(payload)}` }],
      structuredContent: payload,
    };
  }

  if (name === 'update_checklist_item') {
    const rel = getRelease(store, args.release);
    const item = rel.items.find((i) => i.id === args.itemId);
    if (!item) {
      return { isError: true, content: [{ type: 'text', text: `Élément introuvable : ${args.itemId}` }] };
    }
    if (args.status && STATUSES.includes(args.status)) item.status = args.status;
    if (args.priority && PRIORITIES.includes(args.priority)) item.priority = args.priority;
    if (typeof args.owner === 'string') item.owner = args.owner.trim();
    if (typeof args.title === 'string' && args.title.trim()) item.title = args.title.trim();
    if (typeof args.notes === 'string') item.notes = args.notes.trim();
    item.updatedAt = now;
    rel.updatedAt = now;
    saveStore(store);
    const payload = buildPayload(store, {
      release: rel.id,
      view: 'inline',
      lastAction: `Mis à jour : ${item.title}`,
    });
    return {
      content: [{ type: 'text', text: `Élément \`${item.id}\` mis à jour.\n\n${formatMarkdown(payload)}` }],
      structuredContent: payload,
    };
  }

  if (name === 'audit_local_repo') {
    try {
      const report = auditLocalRepo(args.repo_path);
      if (args.sync_release_id) {
        const { release, updatedCards } = syncAuditToRelease(store, args.sync_release_id, report);
        report.syncedReleaseId = release.id;
        report.updatedCards = updatedCards;
        report.checklistPayload = buildPayload(store, {
          release: release.id,
          lastAction: `Audit ${report.overall} synchronisé sur ${release.name}`,
        });
      }
      return {
        content: [{ type: 'text', text: JSON.stringify(report, null, 2) }],
        structuredContent: report,
      };
    } catch (err) {
      return {
        isError: true,
        content: [{ type: 'text', text: `Erreur d'audit local : ${err?.message || String(err)}` }],
      };
    }
  }

  if (name === 'app_mutate_checklist') {
    const action = args.action || 'get';
    let rel = getRelease(store, args.release);
    let lastAction = null;

    if (action === 'toggle') {
      const item = rel.items.find((i) => i.id === args.itemId);
      if (item) {
        item.status = item.status === 'done' ? 'todo' : 'done';
        item.updatedAt = now;
        rel.updatedAt = now;
        saveStore(store);
        lastAction = item.status === 'done' ? `Validé : ${item.title}` : `Rouvert : ${item.title}`;
      }
    } else if (action === 'set_status') {
      const item = rel.items.find((i) => i.id === args.itemId);
      if (item && STATUSES.includes(args.status)) {
        item.status = args.status;
        item.updatedAt = now;
        rel.updatedAt = now;
        saveStore(store);
        lastAction = `Statut mis à jour : ${item.title}`;
      }
    } else if (action === 'add') {
      const title = String(args.title || '').trim();
      if (title) {
        const item = {
          id: makeId('rc'),
          title,
          category: CATEGORIES.includes(args.category) ? args.category : 'Code & Tests',
          status: 'todo',
          priority: PRIORITIES.includes(args.priority) ? args.priority : 'medium',
          owner: String(args.owner || '').trim(),
          notes: String(args.notes || '').trim(),
          updatedAt: now,
        };
        rel.items.unshift(item);
        rel.updatedAt = now;
        saveStore(store);
        lastAction = `Ajouté : ${item.title}`;
      }
    } else if (action === 'delete') {
      const idx = rel.items.findIndex((i) => i.id === args.itemId);
      if (idx !== -1) {
        const [removed] = rel.items.splice(idx, 1);
        rel.updatedAt = now;
        saveStore(store);
        lastAction = `Supprimé : ${removed.title}`;
      }
    } else if (action === 'switch_release') {
      rel = getRelease(store, args.release);
      store.activeReleaseId = rel.id;
      saveStore(store);
      lastAction = `Release active : ${rel.name}`;
    } else if (action === 'create_release') {
      const releaseName = String(args.releaseName || '').trim();
      if (releaseName) {
        const id = releaseName.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '') || makeId('rel');
        const newRel = {
          id,
          name: releaseName,
          targetDate: args.targetDate || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10),
          updatedAt: now,
          items: defaultCaioItems(now),
        };
        store.releases.unshift(newRel);
        store.activeReleaseId = newRel.id;
        rel = newRel;
        saveStore(store);
        lastAction = `Release créée : ${newRel.name}`;
      }
    } else if (action === 'reset') {
      const fresh = defaultStore();
      saveStore(fresh);
      const payload = buildPayload(fresh, { lastAction: 'Checklist CAIO réinitialisée' });
      return {
        content: [{ type: 'text', text: formatMarkdown(payload) }],
        structuredContent: payload,
      };
    }

    const payload = buildPayload(store, { release: rel.id, lastAction });
    return {
      content: [{ type: 'text', text: formatMarkdown(payload) }],
      structuredContent: payload,
    };
  }

  return {
    isError: true,
    content: [{ type: 'text', text: `Outil inconnu : ${name}` }],
  };
}

function readAppHtml() {
  const htmlPath = process.env.RELEASE_CHECKLIST_APP_HTML || DEFAULT_HTML_PATH;
  return fs.readFileSync(htmlPath, 'utf8');
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + '\n');
}

function handleMessage(msg) {
  const { id, method, params } = msg;

  // Notifications have no id
  if (id === undefined || id === null) {
    return;
  }

  try {
    if (method === 'initialize') {
      const clientVersion = params && params.protocolVersion ? params.protocolVersion : '2025-03-26';
      send({
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: clientVersion,
          capabilities: {
            tools: {},
            resources: {},
          },
          serverInfo: {
            name: 'release-checklist',
            version: '2.0.0',
          },
        },
      });
      return;
    }

    if (method === 'ping') {
      send({ jsonrpc: '2.0', id, result: {} });
      return;
    }

    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const result = handleToolCall(params?.name, params?.arguments || {});
      send({ jsonrpc: '2.0', id, result });
      return;
    }

    if (method === 'resources/list') {
      send({
        jsonrpc: '2.0',
        id,
        result: {
          resources: [
            {
              uri: APP_URI,
              name: 'CAIO Release Gate App',
              description: 'Interface interactive HTML pour le Sas Qualité CAIO (Release Checklist).',
              mimeType: 'text/html;profile=mcp-app',
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      });
      return;
    }

    if (method === 'resources/read') {
      const uri = params?.uri;
      if (uri !== APP_URI) {
        send({
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        });
        return;
      }
      const html = readAppHtml();
      send({
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri: APP_URI,
              mimeType: 'text/html;profile=mcp-app',
              text: html,
              _meta: { ui: { prefersBorder: false } },
            },
          ],
        },
      });
      return;
    }

    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    });
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: err?.message || String(err) },
    });
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    handleMessage(JSON.parse(trimmed));
  } catch (err) {
    send({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32700, message: `Parse error: ${err.message}` },
    });
  }
});
