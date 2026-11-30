[English](README.md) | [Français](README.fr.md)

# CAIO Release Gate — Sas Qualité MCP App & Auditeur Local 0 Crédit

> **Dossier RNCP Niveau 7 / Executive MBA Chief AI Officer (CAIO)**  
> Application **MCP App (`ui://`)** transformant la vérification de mise en production en un sas qualité industriel et auditable : 8 points de contrôle CAIO normalisés sur 4 piliers, tableau Kanban/Liste interactif et auditeur local déterministe en lecture seule (`audit_local_repo`, 0 crédit).

---

## 1. Architecture & Modèle de Gouvernance

CAIO Release Gate repose sur un serveur stdio **Model Context Protocol (MCP)** sans aucune dépendance externe (`mcp/server.cjs`) couplé à une application autonome **SEP-1865 `ui://`** (`ui/app.html`, CSP `default-src 'none'`) :

```mermaid
flowchart LR
    UI["UI CAIO Release Gate<br/>(ui://release-checklist/app.html)"]
    Srv["release-checklist<br/>(Serveur MCP local Node.js)"]
    Store["Stockage JSON local<br/>(${PLUGIN_DATA}/checklists.json)"]
    Repo["Dépôt Git local cible<br/>(Lecture seule stricte)"]

    UI <-->|"app_mutate_checklist (réservé UI)"| Srv
    UI -->|"audit_local_repo (0 cr.)"| Srv
    Srv <-->|"Persistance isolée"| Store
    Srv -->|"fs + execFileSync (tableau d'arguments)"| Repo
```

### Surfaces & Capacités
- **Inline dans le chat (`show_release_checklist`, `add_checklist_item`, `update_checklist_item`)** — liste de contrôle interactive intégrée directement dans la conversation.
- **Panneau latéral & Vue pleine page (`open_release_checklist`)** — points d'entrée `aux_pane` et `global` avec bascule Vue Kanban 4 colonnes / Vue Liste.
- **Auditeur local 0 crédit (`audit_local_repo`)** — inspection déterministe et strictement en lecture seule de tout dépôt local (chemins Windows avec espaces supportés via `execFileSync` sans `shell: true`), avec synchronisation optionnelle via `sync_release_id`.
- **Dégradation gracieuse** — sur CLI ou clients sans surface `ui://`, chaque outil retourne un résumé Markdown ou JSON structuré.

---

## 2. Gabarit Standard : Sas Qualité CAIO (8 Cartes / 4 Catégories)

La release par défaut et toute nouvelle release créée via « `+ Release` » sont initialisées avec **8 points de contrôle standardisés** (2 par catégorie) :

| ID | Catégorie | Point de contrôle | Priorité | Owner | Synchro auto |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `rc-1` | Code & Tests | Suite de tests 100 % hors ligne au vert (pytest / node --test, sockets coupées) | Haute | `@QA` | Humain / CI |
| `rc-2` | Code & Tests | Normalisation multi-OS stricte en LF (.gitattributes et 0 CRLF vérifié) | Haute | `@Core` | `lf_normalization` |
| `rc-3` | Sécurité | Scan anti-secrets et anti-chemins personnels (0 .env, clé API ou répertoire utilisateur suivi) | Haute | `@SecOps` | `secrets_and_paths` |
| `rc-4` | Sécurité | Verrous déterministes et FinOps actifs (Decimal, RBAC SQL, extra=forbid, human_go / C2PA) | Haute | `@CAIO` | Validation humaine |
| `rc-5` | Docs | Parité bilingue README.md / README.fr.md (sélecteur EN/FR ligne 1 et métriques alignées) | Haute | `@Docs` | `bilingual_docs` |
| `rc-6` | Docs | Gouvernance AGENTS.md et synthèse COMEX docs/EXECUTIVE_BRIEF_EN.md présentes | Moyenne | `@CAIO` | `governance_brief` |
| `rc-7` | Déploiement | Traçabilité Git des preuves mesurées (!benchmarks/*.md suivis, aucun lien 404) | Haute | `@Release` | `benchmarks_traceability` |
| `rc-8` | Déploiement | Nettoyage des caches, revue humaine git status / diff et push sur dépôt privé | Haute | `@CAIO` | Validation humaine |

---

## 3. Audit Déterministe en Lecture Seule (`audit_local_repo`, 0 Crédit)

Déclenchable par l'agent ou depuis le bouton d'en-tête **« Scanner un dépôt local (0 cr.) »** (avec simulation propre en mode aperçu hors ligne) :

1. **`lf_normalization` (`rc-2`)** — Vérifie la présence de `.gitattributes` contenant `eol=lf` et scanne les fichiers texte suivis pour confirmer `0` CRLF (`\r\n`).
2. **`secrets_and_paths` (`rc-3`)** — Vérifie l'absence de fichiers sensibles suivis (`.env`, `*.pem`, `*.key`, `mcp_config.json`) et scanne le contenu contre les chemins personnels ou jetons API.
3. **`bilingual_docs` (`rc-5`)** — Vérifie la présence de `README.md` et `README.fr.md` avec `[English](README.md) | [Français](README.fr.md)` en ligne 1.
4. **`governance_brief` (`rc-6`)** — Vérifie la présence non vide de `AGENTS.md` et `docs/EXECUTIVE_BRIEF_EN.md`.
5. **`benchmarks_traceability` (`rc-7`)** — Vérifie que les éventuels rapports `benchmarks/*.md` sur disque ne sont pas ignorés par Git (`PASS` / `WARN` / `FAIL`).

Lorsque `sync_release_id` est fourni, les cartes techniques (`rc-2`, `rc-3`, `rc-5`, `rc-6`, `rc-7`) sont mises à jour automatiquement (`PASS` → `done`, `FAIL` → `blocked`), tandis que les contrôles nécessitant un jugement humain (`rc-1`, `rc-4`, `rc-8`) ne sont jamais écrasés.

---

## 4. Installation & Vérification hors ligne

### Démarrage rapide
1. Copier les modèles anonymisés en cas de personnalisation locale :
   ```bash
   cp .env.example .env
   cp mcp.example.json mcp_config.json
   ```
2. Renseigner vos paramètres locaux si besoin (`.env` et `mcp_config.json` sont exclus par `.gitignore`).
3. Ouvrir le tableau interactif via `open_release_checklist` ou l'afficher dans le chat via `show_release_checklist`.

### Tests automatisés 100 % hors ligne (zéro réseau / zéro crédit)
```bash
node --test tests/test_mcp_server.mjs
```
*(Si `node` n'est pas dans le `PATH`, exécuter via le runtime Electron embarqué d'Antigravity avec `ELECTRON_RUN_AS_NODE=1`.)*

---

## 5. Gouvernance & Documentation
- [AGENTS.md](AGENTS.md) — Doctrine Zero Secret, audit en lecture seule, compatibilité chemins Windows et commandes obligatoires.
- [docs/EXECUTIVE_BRIEF_EN.md](docs/EXECUTIVE_BRIEF_EN.md) — Note de synthèse COMEX / Executive MBA (conformité AI Act & RGPD).
- [README.md](README.md) — Executive English documentation.
