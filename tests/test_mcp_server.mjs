import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const REPO_ROOT = path.resolve(__dirname, '..');
const SERVER_PATH = path.join(REPO_ROOT, 'mcp', 'server.cjs');
const UI_HTML_PATH = path.join(REPO_ROOT, 'ui', 'app.html');
const PLUGIN_JSON_PATH = path.join(REPO_ROOT, 'plugin.json');
const MCP_EXAMPLE_PATH = path.join(REPO_ROOT, 'mcp.example.json');
const ENV_EXAMPLE_PATH = path.join(REPO_ROOT, '.env.example');
const AGENTS_MD_PATH = path.join(REPO_ROOT, 'AGENTS.md');
const README_EN_PATH = path.join(REPO_ROOT, 'README.md');
const README_FR_PATH = path.join(REPO_ROOT, 'README.fr.md');
const EXEC_BRIEF_PATH = path.join(REPO_ROOT, 'docs', 'EXECUTIVE_BRIEF_EN.md');

const BILINGUAL_SELECTOR = '[English](README.md) | [Français](README.fr.md)';

function startServer(dataDir) {
  const child = spawn(process.execPath, [SERVER_PATH, `--data-dir=${dataDir}`], {
    cwd: REPO_ROOT,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      RELEASE_CHECKLIST_DATA_DIR: dataDir,
      RELEASE_CHECKLIST_APP_HTML: '',
    },
  });

  const pending = new Map();
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });

  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    const msg = JSON.parse(trimmed);
    if (msg.id !== undefined && msg.id !== null && pending.has(msg.id)) {
      const { resolve, timer } = pending.get(msg.id);
      clearTimeout(timer);
      pending.delete(msg.id);
      resolve(msg);
    }
  });

  let nextId = 1;
  function send(method, params = {}) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Timeout waiting for ${method} (id=${id}). stderr=${stderr}`));
      }, 10000);
      pending.set(id, { resolve, reject, timer });
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    });
  }

  function close() {
    return new Promise((resolve) => {
      const killTimer = setTimeout(() => {
        child.kill('SIGTERM');
      }, 3000);
      child.once('exit', (code, signal) => {
        clearTimeout(killTimer);
        rl.close();
        resolve({ code, signal, stderr });
      });
      child.stdin.end();
    });
  }

  return { child, send, close };
}

function runGit(repoDir, args) {
  return execFileSync('git', ['-C', repoDir, ...args], {
    encoding: 'utf8',
    windowsHide: true,
  });
}

function initGitRepo(repoDir) {
  runGit(repoDir, ['init']);
  runGit(repoDir, ['config', 'user.email', 'qa@example.invalid']);
  runGit(repoDir, ['config', 'user.name', 'CAIO QA Runner']);
  runGit(repoDir, ['config', 'core.autocrlf', 'false']);
}

function rmDirRobust(dirPath) {
  if (!fs.existsSync(dirPath)) return;
  const walkChmod = (p) => {
    for (const entry of fs.readdirSync(p, { withFileTypes: true })) {
      const full = path.join(p, entry.name);
      try {
        fs.chmodSync(full, 0o777);
      } catch {}
      if (entry.isDirectory()) walkChmod(full);
    }
  };
  walkChmod(dirPath);
  fs.rmSync(dirPath, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

describe('CAIO Release Gate MCP Server — 100% Offline Verification', () => {
  const tempDirs = [];

  after(() => {
    for (const dir of tempDirs) {
      rmDirRobust(dir);
    }
  });

  it('completes MCP handshake, lists 6 tools including audit_local_repo, and serves ui:// resource', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caio-gate-handshake-'));
    tempDirs.push(tmpDir);
    const srv = startServer(tmpDir);

    try {
      const initRes = await srv.send('initialize', {
        protocolVersion: '2025-03-26',
        capabilities: {},
        clientInfo: { name: 'caio-offline-test', version: '1.0.0' },
      });
      assert.equal(initRes.result.serverInfo.name, 'release-checklist');
      assert.equal(initRes.result.serverInfo.version, '2.0.0');
      assert.ok(initRes.result.capabilities.tools);
      assert.ok(initRes.result.capabilities.resources);

      const pingRes = await srv.send('ping');
      assert.deepEqual(pingRes.result, {});

      const toolsRes = await srv.send('tools/list');
      const toolNames = toolsRes.result.tools.map((t) => t.name);
      assert.deepEqual(toolNames, [
        'open_release_checklist',
        'show_release_checklist',
        'add_checklist_item',
        'update_checklist_item',
        'audit_local_repo',
        'app_mutate_checklist',
      ]);

      const appMutate = toolsRes.result.tools.find((t) => t.name === 'app_mutate_checklist');
      assert.deepEqual(appMutate._meta.ui.visibility, ['app']);

      const resList = await srv.send('resources/list');
      assert.equal(resList.result.resources.length, 1);
      assert.equal(resList.result.resources[0].uri, 'ui://release-checklist/app.html');
      assert.equal(resList.result.resources[0].mimeType, 'text/html;profile=mcp-app');

      const resRead = await srv.send('resources/read', { uri: 'ui://release-checklist/app.html' });
      assert.equal(resRead.result.contents.length, 1);
      assert.equal(resRead.result.contents[0].text, fs.readFileSync(UI_HTML_PATH, 'utf8'));

      const badRes = await srv.send('resources/read', { uri: 'ui://unknown/app.html' });
      assert.equal(badRes.error.code, -32602);
    } finally {
      const exitInfo = await srv.close();
      assert.equal(exitInfo.code, 0, `Unexpected exit stderr=${exitInfo.stderr}`);
    }
  });

  it('initializes 8 CAIO Sas Qualité cards (2 per category) and runs full CRUD + release creation + reset', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'caio-gate-crud-'));
    tempDirs.push(tmpDir);
    const srv = startServer(tmpDir);

    try {
      const openRes = await srv.send('tools/call', { name: 'open_release_checklist', arguments: {} });
      const initial = openRes.result.structuredContent;

      assert.ok(initial.release.name.includes('CAIO'), 'Release name should reference CAIO');
      assert.equal(initial.release.items.length, 8, 'Expected exactly 8 CAIO cards');
      assert.ok(fs.existsSync(path.join(tmpDir, 'checklists.json')));

      for (const cat of ['Code & Tests', 'Sécurité', 'Docs', 'Déploiement']) {
        const count = initial.release.items.filter((i) => i.category === cat).length;
        assert.equal(count, 2, `Expected 2 cards in category ${cat}, got ${count}`);
      }
      for (const item of initial.release.items) {
        assert.equal(item.status, 'todo', `Expected initial status todo for ${item.id}`);
      }

      // Filtering via show_release_checklist
      const filteredRes = await srv.send('tools/call', {
        name: 'show_release_checklist',
        arguments: { category: 'Sécurité', status: 'todo' },
      });
      assert.deepEqual(filteredRes.result.structuredContent.filters, {
        category: 'Sécurité',
        status: 'todo',
      });

      // Add item
      const addRes = await srv.send('tools/call', {
        name: 'add_checklist_item',
        arguments: {
          title: 'Vérifier les migrations DB',
          category: 'Déploiement',
          priority: 'high',
          owner: '@SRE',
        },
      });
      const addedItem = addRes.result.structuredContent.release.items[0];
      assert.equal(addedItem.title, 'Vérifier les migrations DB');
      assert.equal(addRes.result.structuredContent.release.items.length, 9);

      // Update item status
      const updRes = await srv.send('tools/call', {
        name: 'update_checklist_item',
        arguments: { itemId: addedItem.id, status: 'in_progress' },
      });
      assert.equal(
        updRes.result.structuredContent.release.items.find((i) => i.id === addedItem.id).status,
        'in_progress'
      );

      // Toggle item (in_progress -> done -> todo)
      const tog1 = await srv.send('tools/call', {
        name: 'app_mutate_checklist',
        arguments: { action: 'toggle', itemId: addedItem.id },
      });
      assert.equal(
        tog1.result.structuredContent.release.items.find((i) => i.id === addedItem.id).status,
        'done'
      );
      const tog2 = await srv.send('tools/call', {
        name: 'app_mutate_checklist',
        arguments: { action: 'toggle', itemId: addedItem.id },
      });
      assert.equal(
        tog2.result.structuredContent.release.items.find((i) => i.id === addedItem.id).status,
        'todo'
      );

      // Delete item
      const delRes = await srv.send('tools/call', {
        name: 'app_mutate_checklist',
        arguments: { action: 'delete', itemId: addedItem.id },
      });
      assert.equal(delRes.result.structuredContent.release.items.length, 8);

      // Create new release and verify 8 CAIO cards are pre-populated
      const newRelRes = await srv.send('tools/call', {
        name: 'app_mutate_checklist',
        arguments: { action: 'create_release', releaseName: 'v1.1.0 — CAIO Extension' },
      });
      const newRelPayload = newRelRes.result.structuredContent;
      assert.equal(newRelPayload.releases.length, 2);
      assert.equal(newRelPayload.release.name, 'v1.1.0 — CAIO Extension');
      assert.equal(newRelPayload.release.items.length, 8);

      // Reset to default store
      const resetRes = await srv.send('tools/call', {
        name: 'app_mutate_checklist',
        arguments: { action: 'reset' },
      });
      assert.equal(resetRes.result.structuredContent.releases.length, 1);
      assert.equal(resetRes.result.structuredContent.release.items.length, 8);
    } finally {
      const exitInfo = await srv.close();
      assert.equal(exitInfo.code, 0, `Unexpected exit stderr=${exitInfo.stderr}`);
    }
  });

  it('audits compliant and flawed temporary repos (including Windows paths with spaces) without modifying them, and selectively syncs release cards', async () => {
    const baseTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'caio audit space test '));
    tempDirs.push(baseTmp);

    const dataDir = path.join(baseTmp, 'plugin data');
    const goodRepo = path.join(baseTmp, 'compliant repo with spaces');
    const badRepo = path.join(baseTmp, 'flawed repo with spaces');

    fs.mkdirSync(path.join(goodRepo, 'docs'), { recursive: true });
    fs.mkdirSync(path.join(goodRepo, 'benchmarks'), { recursive: true });
    fs.mkdirSync(badRepo, { recursive: true });

    // Build compliant repo (pure LF)
    initGitRepo(goodRepo);
    fs.writeFileSync(path.join(goodRepo, '.gitattributes'), '* text=auto eol=lf\n', 'utf8');
    fs.writeFileSync(path.join(goodRepo, '.gitignore'), '.env\n*.pem\n!benchmarks/*.md\n', 'utf8');
    fs.writeFileSync(path.join(goodRepo, 'README.md'), `${BILINGUAL_SELECTOR}\n\n# Good Repo\n`, 'utf8');
    fs.writeFileSync(path.join(goodRepo, 'README.fr.md'), `${BILINGUAL_SELECTOR}\n\n# Bon Dépôt\n`, 'utf8');
    fs.writeFileSync(path.join(goodRepo, 'AGENTS.md'), '# Agents Governance\n', 'utf8');
    fs.writeFileSync(path.join(goodRepo, 'docs', 'EXECUTIVE_BRIEF_EN.md'), '# Executive Brief\n', 'utf8');
    fs.writeFileSync(path.join(goodRepo, 'benchmarks', 'perf.md'), '# Latency 12ms\n', 'utf8');
    runGit(goodRepo, ['add', '.']);
    runGit(goodRepo, ['commit', '-m', 'Initial compliant commit']);

    // Build flawed repo (CRLF + personal path + missing README.fr.md + missing governance)
    initGitRepo(badRepo);
    fs.writeFileSync(path.join(badRepo, 'README.md'), '# Missing selector\r\n', 'utf8');
    const fakeLeakPath = ['C:', 'Users', 'devuser', 'secret_notes.txt'].join('\\');
    fs.writeFileSync(path.join(badRepo, 'notes.txt'), `path=${fakeLeakPath}\r\n`, 'utf8');
    runGit(badRepo, ['add', '.']);
    runGit(badRepo, ['commit', '-m', 'Initial flawed commit']);

    const srv = startServer(dataDir);
    try {
      // 1. Audit compliant repo
      const goodRes = await srv.send('tools/call', {
        name: 'audit_local_repo',
        arguments: { repo_path: goodRepo, sync_release_id: 'v1.0.0' },
      });
      const goodReport = goodRes.result.structuredContent;
      assert.equal(goodReport.readOnly, true);
      assert.equal(goodReport.creditsUsed, 0);
      assert.equal(goodReport.overall, 'PASS', `Expected PASS, got ${JSON.stringify(goodReport)}`);
      for (const chk of goodReport.checks) {
        assert.equal(chk.status, 'PASS', `Check ${chk.key} failed: ${chk.summary}`);
      }

      // Verify selective sync: rc-2,3,5,6,7 become done; rc-1,4,8 remain todo
      const syncedItems = goodReport.checklistPayload.release.items;
      for (const id of ['rc-2', 'rc-3', 'rc-5', 'rc-6', 'rc-7']) {
        assert.equal(syncedItems.find((i) => i.id === id).status, 'done', `${id} should sync to done`);
      }
      for (const id of ['rc-1', 'rc-4', 'rc-8']) {
        assert.equal(syncedItems.find((i) => i.id === id).status, 'todo', `Human gate ${id} must stay todo`);
      }

      // Verify goodRepo git working tree remained strictly untouched
      assert.equal(runGit(goodRepo, ['status', '--porcelain']).trim(), '');

      // 2. Audit flawed repo
      const badRes = await srv.send('tools/call', {
        name: 'audit_local_repo',
        arguments: { repo_path: badRepo },
      });
      const badReport = badRes.result.structuredContent;
      assert.equal(badReport.overall, 'FAIL');
      const byKey = Object.fromEntries(badReport.checks.map((c) => [c.key, c]));
      assert.equal(byKey.lf_normalization.status, 'FAIL');
      assert.equal(byKey.secrets_and_paths.status, 'FAIL');
      assert.equal(byKey.bilingual_docs.status, 'FAIL');
      assert.equal(byKey.governance_brief.status, 'FAIL');
      assert.equal(runGit(badRepo, ['status', '--porcelain']).trim(), '');
    } finally {
      const exitInfo = await srv.close();
      assert.equal(exitInfo.code, 0, `Unexpected exit stderr=${exitInfo.stderr}`);
    }
  });
});

describe('Static Security, Bilingual Parity & UI Integrity', () => {
  it('validates plugin.json, mcp.example.json, .env.example, bilingual READMEs, and docs/EXECUTIVE_BRIEF_EN.md', () => {
    const pluginJson = JSON.parse(fs.readFileSync(PLUGIN_JSON_PATH, 'utf8'));
    assert.equal(pluginJson.name, 'release-checklist');
    assert.equal(pluginJson.displayName, 'CAIO Release Gate');
    assert.equal(pluginJson.version, '2.0.0');

    const mcpExampleRaw = fs.readFileSync(MCP_EXAMPLE_PATH, 'utf8');
    assert.ok(mcpExampleRaw.includes('${PLUGIN_ROOT}'));
    assert.ok(mcpExampleRaw.includes('${PLUGIN_DATA}'));

    const envExampleRaw = fs.readFileSync(ENV_EXAMPLE_PATH, 'utf8');
    assert.ok(envExampleRaw.includes('RELEASE_CHECKLIST_DATA_DIR='));

    const enFirstLine = fs.readFileSync(README_EN_PATH, 'utf8').split('\n')[0].trim();
    const frFirstLine = fs.readFileSync(README_FR_PATH, 'utf8').split('\n')[0].trim();
    assert.equal(enFirstLine, BILINGUAL_SELECTOR);
    assert.equal(frFirstLine, BILINGUAL_SELECTOR);

    assert.ok(fs.existsSync(AGENTS_MD_PATH));
    const brief = fs.readFileSync(EXEC_BRIEF_PATH, 'utf8');
    for (const section of [
      '## Business Problem',
      '## Architectural Trade-Off',
      '## Verified Governance & Zero-Token Audit Controls',
      '## Risk & Compliance Controls',
      '## Business Transferability',
    ]) {
      assert.ok(brief.includes(section), `Missing section in EXECUTIVE_BRIEF_EN.md: ${section}`);
    }
  });

  it('verifies ui/app.html integrity, audit button, and zero personal paths/secrets or CRLF', () => {
    const html = fs.readFileSync(UI_HTML_PATH, 'utf8');
    assert.ok(html.includes('Scanner un dépôt local (0 cr.)'), 'Missing local scan header button');
    assert.ok(html.includes('audit_local_repo'), 'Missing audit_local_repo call in ui/app.html');
    assert.ok(html.includes('Vue Tableau') && html.includes('Vue Liste'), 'Missing Kanban/List toggle');
    assert.equal(html.includes('\r\n'), false, 'ui/app.html must use LF line endings only');

    const forbiddenPatterns = [
      new RegExp(['C:', 'Users'].join('\\\\'), 'i'),
      new RegExp(['C:', 'Users'].join('/'), 'i'),
      new RegExp(['ghp', '[A-Za-z0-9]{10,}'].join('_')),
      new RegExp(['sk', '[A-Za-z0-9]{16,}'].join('-')),
      new RegExp('Bearer\\s+[A-Za-z0-9._-]{20,}', 'i'),
      new RegExp('-----' + 'BEGIN\\s+[A-Z ]*PRIVATE KEY-----'),
    ];
    for (const rx of forbiddenPatterns) {
      assert.equal(rx.test(html), false, `Forbidden pattern matched in ui/app.html: ${rx}`);
    }
  });
});
