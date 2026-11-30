# OpenProject Sync — Project Roadmap

This roadmap outlines the architecture, design principles, and phased milestones for the **OpenProject Sync** Obsidian community plugin.

## High-Level Architecture & Core Principles

1. **Idempotent Pull Sync (OpenProject → Obsidian)**
   - Repeated syncs update mapped content from current OpenProject state without unnecessary writes, while preserving unrelated note properties and configured transition timestamps.
   - Every synced work package is identified by an anchor frontmatter property (default: `openproject_id`), rather than by filename alone.
   - When a work package is deleted in OpenProject or no longer matches any alternative in its group, its corresponding note in that group's folder is moved to Obsidian Trash.
   - If any alternative query fails, do not reconcile or prune that group for the run.

2. **Filter Groups with Explicit OR → Per-Folder Sync**
   - Users configure **one or more named filter groups** (e.g., *My Tasks*, *Project Alpha Bugs*).
   - Each group contains one or more query alternatives. Criteria inside an alternative are combined with AND; alternatives are combined with OR by unioning their OpenProject results.
   - Each group owns one dedicated vault folder. Different enabled groups must use non-overlapping folders so reconciliation and pruning stay unambiguous; alternatives within a group intentionally share the folder.
   - **Attribute & value mappings are defined globally** and applied uniformly across all groups.

3. **Full Note Representation (Frontmatter + Markdown Description)**
   - Structured OpenProject attributes (`status`, `type`, `priority`, `category`, `project`, `assignee`, `startDate`, `dueDate`, `estimatedTime`, `percentageDone`, `url`, etc.) map to **YAML frontmatter properties**.
   - The work package **`description`** is rendered into the **note body as Markdown** (using OpenProject's Markdown `raw` field when available, with an HTML-to-Markdown fallback for non-Markdown descriptions).

4. **Secure Credential Storage & Cross-Platform Networking**
   - Uses a personal **OpenProject API Token** (**My account → Access tokens → + API Token**) authenticated via HTTP Basic Auth (`apikey:<token>`).
   - Stored using Obsidian's native **`SecretStorage` / `SecretComponent`** (available since `1.11.4`; this plugin now requires `1.13.4` for declarative settings), so `data.json` only stores the secret reference ID and never the plaintext token.
   - Uses Obsidian's `requestUrl` API (`isDesktopOnly: false`) for desktop and mobile compatibility without CORS issues.

5. **Pull-Only Sync**
   - OpenProject is the source of truth. The plugin reads work packages and reconciles notes in the vault.
   - Supports optional **periodic background syncing** on a configurable interval (`this.registerInterval`), optional sync on startup, and manual commands (**Sync all filters now**, **Sync specific filter group**). Periodic and startup sync both default to disabled; manual sync remains available.
   - No two-way synchronization, push endpoints, or direction controls are planned.

---

## Milestones

### Milestone 1 — Foundation, Auth & Filter Scoping (`v0.1.0`)
**Goal:** Establish plugin scaffolding, secure OpenProject connection, and metadata discovery.

- [x] Update `manifest.json` (`id: "openproject-sync"`, `minAppVersion: "1.13.4"`, `isDesktopOnly: false`) and clean up starter template code in `src/main.ts`.
- [x] Implement `OpenProjectClient` (`src/api/openproject-client.ts`) using `requestUrl` and `app.secretStorage.getSecret(...)`:
  - `GET /api/v3/users/me` for connection testing.
  - Paginated work-package requests with URL-encoded JSON `filters`; category-filtered requests use project/workspace context.
  - Metadata discovery endpoints (`/projects`, `/types`, `/statuses`, `/priorities`, workspace types and categories, and project/workspace `available_assignees`) to power settings UI selections. Assignees are loaded only in each selected project context, not from the global users endpoint.
- [x] Build Settings UI connection section with `SecretComponent` for the API token and a **Test connection & refresh metadata** button.
- [x] Define filter-group configuration model:
  - Each group owns a target vault folder, validated against duplicate/overlapping folders used by other enabled groups.
  - Each group's alternatives support multiple assignees (including the special **Me** option), status scope (`open`, `closed`, `all`, or specific statuses), projects, types, categories, date phases, and an optional raw API v3 JSON filter override. Named assignees are scoped to exactly one selected project; **Me** remains available without a project selection.
  - Criteria in an alternative are ANDed; results from alternatives in one group are ORed.

---

### Milestone 2 — Global Attribute & Value Mapping (`v0.2.0`)
**Goal:** Provide a flexible, user-friendly global mapping engine with strong defaults and building blocks.

- [x] Define global mapping rule schema (`src/types.ts`, `src/settings.ts`):
  - OpenProject source attribute (`id`, `subject`, `status`, `type`, `priority`, `category`, `project`, `assignee`, `author`, `version`, `startDate`, `dueDate`, `estimatedTime`, `percentageDone`, `createdAt`, `updatedAt`, `url`).
  - Target Obsidian frontmatter property name.
  - Pull mappings from OpenProject attributes to frontmatter properties. Mapping direction is currently OpenProject → Obsidian only.
- [x] Implement value transformers (`src/mapping/transformers.ts`):
  - `passthrough` (direct string/number/date)
  - `map` (custom value lookup table, e.g., `"In progress"` → `"doing"`, `"Closed"` → `"done"`, with configurable unmapped fallback)
  - `boolean_status` (maps OpenProject `status.isClosed` → `completed: true/false`)
  - `duration_hours` (converts ISO 8601 duration like `PT2H30M` to numeric hours `2.5`)
  - `date` (`YYYY-MM-DD` normalization)
- [x] Ship out-of-the-box default mappings and one-click **building-block presets** (e.g., *Standard Task Frontmatter*, *Obsidian Tasks `completed` boolean*, *Time Estimate in Hours*) in the settings tab.

---

### Milestone 3 — Idempotent One-Way Sync (OpenProject → Obsidian) (`v0.3.0`)
**Goal:** Complete end-to-end deterministic pull sync including Markdown descriptions, pruning, and periodic execution.

- [x] Implement deterministic note reconciliation per filter-group folder (`src/sync/note-store.ts`, `src/sync/sync-engine.ts`):
  - Fetch all alternatives in a group, union and deduplicate work packages by ID, then index notes in the group's target folder by the `openproject_id` anchor (via `MetadataCache`).
  - Create missing notes using a sanitized filename template (e.g., `{{id}} - {{subject}}`) and keep filenames synchronized if configured.
  - Update frontmatter atomically via `app.fileManager.processFrontMatter` (preserving the anchor ID and all mapped properties so output is independent of prior note state).
  - Convert OpenProject `description` (`description.raw` Markdown, with HTML-to-Markdown fallback via Obsidian's `htmlToMarkdown` when `raw` is unavailable) into the note body.
  - Trash synced notes in the group's folder whose `openproject_id` no longer exists in the group's union result (only notes carrying the OpenProject anchor are eligible).
  - Skip reconciliation and pruning for a group if any alternative query fails.
- [x] Add **periodic sync scheduler** (`autoSyncIntervalMinutes` via `this.registerInterval`), optional sync on Obsidian startup (`onLayoutReady`), and overlap/mutex protection so concurrent syncs cannot race.
- [x] Add commands (**Sync all filters now**, **Sync specific filter group**) and a ribbon icon + status bar indicator showing last sync time/status.

---

### Milestone 4 — Quality, Documentation & Community Release Prep (`v0.4.0`)
**Goal:** Harden the completed pull-only sync, document it for users, and prepare a compliant release.

- [x] Maintain focused automated tests for API filter serialization, mapping/transforms, note reconciliation and pruning, and sync orchestration using the existing Node.js test runner.
- [x] Configure CI to run `npm test`, `npm run lint`, and `npm run build` for every change.
- [x] Replace the starter-template `README.md` with setup, API token, filter, mapping, privacy, and troubleshooting documentation.
- [x] Check manifest/version compatibility, `versions.json`, release automation, and community-plugin metadata requirements.
- [x] Keep periodic and startup sync opt-in by default; remove the redundant pull-enable control because the plugin's purpose is pulling work packages into the vault.
- [x] Add project-scoped multi-assignee filtering, including **Me**, using OpenProject's available-assignees endpoint.
- [x] Use confirmation dialogs for deleting filters and OR rules, including native list deletion.
- [ ] Manually verify installation and behavior in desktop and mobile vaults.
- [ ] Prepare release artifacts (`main.js`, `manifest.json`, and optional `styles.css`) and a draft GitHub release after manual verification.

---

## Future Roadmap (`v0.5.0+`)

- **Work Package Relationships as Frontmatter Wikilinks**:
  - Fetch work package relations (`GET /api/v3/work_packages/{id}/relations` and `_links.parent` / `_links.children`) and reconstruct relationships (`parent`, `children`, `relates_to`, `blocks`, `blocked_by`, `precedes`, `follows`, `duplicates`) as Obsidian `[[Note Title]]` wikilinks in frontmatter across synced notes.
- **OpenProject Custom Fields**:
  - Schema-driven discovery and mapping for custom work package fields (`customField*`).
- **Comments / Activity Sync**:
  - Optional read-only rendering of OpenProject work package comments/activities in a dedicated note section.
- **Per-Filter Mapping Overrides**:
  - Optional filter-level overrides on top of the global attribute/value mapping.
