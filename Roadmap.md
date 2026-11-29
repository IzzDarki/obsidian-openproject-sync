# OpenProject Sync — Project Roadmap

This roadmap outlines the architecture, design principles, and phased milestones for the **OpenProject Sync** Obsidian community plugin.

## High-Level Architecture & Core Principles

1. **Deterministic, Idempotent Sync (OpenProject → Obsidian first)**
   - In OpenProject → Obsidian mode, a sync's output depends solely on the current OpenProject server state and plugin settings — independent of prior vault state.
   - Every synced work package is identified by an anchor frontmatter property (default: `openproject_id`), rather than by filename alone.
   - When a work package is deleted in OpenProject or no longer matches a filter, its corresponding note in that filter's folder is removed from Obsidian (using `app.fileManager.trashFile` by default so deletions are recoverable via Obsidian Trash).

2. **Multi-Filter → Per-Folder Sync with Global Mapping**
   - Users configure **one or more named sync filters** (e.g., *My Tasks*, *Project Alpha Bugs*, *Frontend Category*).
   - **Each filter targets one dedicated vault folder** (folders must be distinct per filter so reconciliation stays unambiguous).
   - **Attribute & value mappings are defined globally** and applied uniformly across all filters, with sensible defaults and reusable mapping building blocks.

3. **Full Note Representation (Frontmatter + Markdown Description)**
   - Structured OpenProject attributes (`status`, `type`, `priority`, `category`, `project`, `assignee`, `startDate`, `dueDate`, `estimatedTime`, `percentageDone`, `url`, etc.) map to **YAML frontmatter properties**.
   - The work package **`description`** is rendered into the **note body as Markdown** (using OpenProject's Markdown `raw` field when available, with an HTML-to-Markdown fallback for non-Markdown descriptions).

4. **Secure Credential Storage & Cross-Platform Networking**
   - Uses a personal **OpenProject API Token** (**My account → Access tokens → + API Token**) authenticated via HTTP Basic Auth (`apikey:<token>`).
   - Stored using Obsidian's native **`SecretStorage` / `SecretComponent`** (available since `1.11.4`; this plugin now requires `1.13.4` for declarative settings), so `data.json` only stores the secret reference ID and never the plaintext token.
   - Uses Obsidian's `requestUrl` API (`isDesktopOnly: false`) for desktop and mobile compatibility without CORS issues.

5. **Periodic & Manual Sync + Direction Controls**
   - Supports **periodic background syncing** on a configurable interval (`this.registerInterval`), optional sync on startup, and manual commands (**Sync now**, **Sync filter…**).
   - Designed from day one with explicit **direction controls** so OpenProject → Obsidian and Obsidian → OpenProject can each be independently enabled or disabled.

---

## Milestones

### Milestone 1 — Foundation, Auth & Filter Scoping (`v0.1.0`)
**Goal:** Establish plugin scaffolding, secure OpenProject connection, and metadata discovery.

- [x] Update `manifest.json` (`id: "openproject-sync"`, `minAppVersion: "1.13.4"`, `isDesktopOnly: false`) and clean up starter template code in `src/main.ts`.
- [x] Implement `OpenProjectClient` (`src/api/openproject-client.ts`) using `requestUrl` and `app.secretStorage.getSecret(...)`:
  - `GET /api/v3/users/me` for connection testing.
  - Paginated `GET /api/v3/work_packages` (`pageSize=100`, `offset=1..N`) with URL-encoded JSON `filters`.
  - Metadata discovery endpoints (`/projects`, `/types`, `/statuses`, `/priorities`, `/projects/{id}/categories`) to power settings UI dropdowns.
- [x] Build Settings UI connection section with `SecretComponent` for the API token and a **Test connection & refresh metadata** button.
- [x] Define multi-filter configuration model:
  - Per-filter target vault folder (with validation against duplicate/overlapping folders).
  - Filter criteria: assigned to me (`assignee = me`), status scope (`open`, `closed`, `all`, or specific statuses), projects, types, categories, and optional raw API v3 JSON filter override.

---

### Milestone 2 — Global Attribute & Value Mapping (`v0.2.0`)
**Goal:** Provide a flexible, user-friendly global mapping engine with strong defaults and building blocks.

- [x] Define global mapping rule schema (`src/types.ts`, `src/settings.ts`):
  - OpenProject source attribute (`id`, `subject`, `status`, `type`, `priority`, `category`, `project`, `assignee`, `author`, `version`, `startDate`, `dueDate`, `estimatedTime`, `percentageDone`, `createdAt`, `updatedAt`, `url`).
  - Target Obsidian frontmatter property name.
  - Per-field direction permission (`both`, `pull_only`, `push_only`, clamped by global direction settings).
- [x] Implement value transformers (`src/mapping/transformers.ts`):
  - `passthrough` (direct string/number/date)
  - `map` (custom value lookup table, e.g., `"In progress"` → `"doing"`, `"Closed"` → `"done"`, with configurable unmapped fallback)
  - `boolean_status` (maps OpenProject `status.isClosed` → `completed: true/false`)
  - `duration_hours` (converts ISO 8601 duration like `PT2H30M` ↔ numeric hours `2.5`)
  - `date` (`YYYY-MM-DD` normalization)
  - `wikilink` (optional `[[Value]]` formatting)
- [x] Ship out-of-the-box default mappings and one-click **building-block presets** (e.g., *Standard Task Frontmatter*, *Obsidian Tasks `completed` boolean*, *Time Estimate in Hours*) in the settings tab.

---

### Milestone 3 — Idempotent One-Way Sync (OpenProject → Obsidian) (`v0.3.0`)
**Goal:** Complete end-to-end deterministic pull sync including Markdown descriptions, pruning, and periodic execution.

- [x] Implement deterministic note reconciliation per filter folder (`src/sync/note-store.ts`, `src/sync/sync-engine.ts`):
  - Index existing notes in the filter's target folder by the `openproject_id` frontmatter anchor (via `MetadataCache`).
  - Create missing notes using a sanitized filename template (e.g., `{{id}} - {{subject}}`) and keep filenames synchronized if configured.
  - Update frontmatter atomically via `app.fileManager.processFrontMatter` (preserving the anchor ID and all mapped properties so output is independent of prior note state).
  - Convert OpenProject `description` (`description.raw` Markdown, with HTML-to-Markdown fallback via Obsidian's `htmlToMarkdown` when `raw` is unavailable) into the note body.
  - Trash/delete synced notes in the filter's folder whose `openproject_id` no longer exists in the filter's OpenProject result set (only deleting notes carrying the OpenProject anchor property so unrelated user files are untouched).
- [x] Add **periodic sync scheduler** (`autoSyncIntervalMinutes` via `this.registerInterval`), optional sync on Obsidian startup (`onLayoutReady`), and overlap/mutex protection so concurrent syncs cannot race.
- [x] Add commands (**Sync all filters now**, **Sync specific filter**) and a ribbon icon + status bar indicator showing last sync time/status.

---

### Milestone 4 — Reverse Direction (Obsidian → OpenProject) & Bidirectional Controls (`v0.4.0`)
**Goal:** Enable controlled pushing from Obsidian back to OpenProject with independent direction switches.

- [ ] Add independent direction toggles in settings:
  - Toggle **Sync from OpenProject → Obsidian** (on/off).
  - Toggle **Sync from Obsidian → OpenProject** (on/off).
- [ ] Track last-synced snapshots/baselines (`lockVersion`, `updatedAt`, mapped field hashes) in plugin data to detect local vs. remote changes accurately.
- [ ] Implement `PATCH /api/v3/work_packages/{id}` (`src/sync/push-sync.ts`):
  - Resolve human-readable mapped values back to OpenProject `_links.<resource>.href` IDs using cached metadata and reverse value maps.
  - Push scalar properties (`subject`, `startDate`, `dueDate`, `estimatedTime`, `percentageDone`) and Markdown `description.raw`.
  - Respect read-only fields (`id`, `url`, `createdAt`, `updatedAt`, `author`) and workflow/schema writability.
- [ ] Handle `lockVersion` optimistic locking conflicts (`409 Conflict`) with a configurable conflict policy (`Skip & notify`, `OpenProject wins`, `Obsidian wins`).
- [ ] Add **Push active note to OpenProject** command and dry-run/sync summary notices.

---

### Milestone 5 — Quality, Testing & Community Release Prep (`v0.5.0`)
**Goal:** Harden reliability, test coverage, and compliance with Obsidian Community Plugin guidelines.

- [ ] Automated unit test suite (`vitest`) covering filter serialization, value transformers, mapper round-trips, HTML-to-Markdown description fallback, and idempotent folder reconciliation (including pruning/deletion).
- [ ] Pass `npm run lint` (`eslint-plugin-obsidianmd`) and `npm run build` (`tsc -noEmit` + `esbuild` production bundle) cleanly.
- [ ] Write user documentation (`README.md`) covering OpenProject API token setup, `SecretStorage` configuration, filter setup, and mapping examples.
- [ ] Manual verification across Desktop and Mobile vaults, then prepare GitHub release artifacts (`main.js`, `manifest.json`, `styles.css`).

---

## Future Roadmap (`v0.6.0+`)

- **Work Package Relationships as Frontmatter Wikilinks**:
  - Fetch work package relations (`GET /api/v3/work_packages/{id}/relations` and `_links.parent` / `_links.children`) and reconstruct relationships (`parent`, `children`, `relates_to`, `blocks`, `blocked_by`, `precedes`, `follows`, `duplicates`) as Obsidian `[[Note Title]]` wikilinks in frontmatter across synced notes.
- **Creating New Work Packages from Obsidian**:
  - Optional creation of new OpenProject work packages (`POST /api/v3/work_packages`) from notes created locally without an `openproject_id`.
- **OpenProject Custom Fields**:
  - Schema-driven discovery and mapping for custom work package fields (`customField*`).
- **Comments / Activity Sync**:
  - Optional read-only rendering of OpenProject work package comments/activities in a dedicated note section.
- **Per-Filter Mapping Overrides**:
  - Optional filter-level overrides on top of the global attribute/value mapping.
