# OpenProject Sync Plugin — Implementation Plan & Roadmap

## Current Milestone: v0.3.0 (Idempotent one-way sync)

**Status:** Milestone 3 from `Roadmap.md` is implemented: note reconciliation, filter orchestration, periodic/startup sync, commands, status feedback, and focused tests.

> [!IMPORTANT]
> **OpenProject remains read-only.** Push-sync UI and write endpoints are intentionally absent; reverse sync is planned for a future milestone.

---

## Settled Architecture

### Source files (all under `src/`)
| File | Purpose |
|------|---------|
| `types.ts` | All TypeScript interfaces: `OpenProjectWorkPackage`, `SyncFilterRule`, `AttributeMappingRule`, `ValueTransformType`, `OpenProjectMetadataCache`, etc. |
| `settings.ts` | `OpenProjectSyncSettings`, `DEFAULT_SETTINGS`, `DEFAULT_MAPPINGS`, filter helpers |
| `api/openproject-client.ts` | HTTP client using Obsidian `requestUrl` + Basic Auth (`apikey:<token>`). Paginates work packages, fetches metadata. |
| `mapping/transformers.ts` | Pure transform functions: date, datetime, ISO duration ↔ hours |
| `mapping/mapper.ts` | `extractOpAttribute`, `transformToObsidian`, `workPackageToFrontmatter` |
| `sync/note-store.ts` | Indexes notes by `openproject_id`, creates/updates via `processFrontMatter`, prunes via `trashFile` |
| `sync/sync-engine.ts` | Runs pull filters sequentially with overlap protection and folder validation |
| `ui/settings-tab.ts` | Full settings UI (connection, filters, mappings, sync controls) |
| `main.ts` | Minimal lifecycle: `onload`, `onunload`, `addCommand`, `registerInterval` |

### Key design decisions
- **Anchor property**: `openproject_id` in frontmatter — used to identify and idempotently update notes.
- **Pruning**: Notes in a filter's folder with `openproject_id` that no longer match the filter or are deleted in OP → moved to Obsidian Trash (`app.fileManager.trashFile`).
- **Descriptions**: Written as Markdown note body from `description.raw` (fallback: `htmlToMarkdown`).
- **Periodic sync**: `this.registerInterval` + optional startup sync + manual command.
- **Metadata cache**: Statuses, projects, types, categories fetched once and cached in `settings.cachedMetadata` to populate filter dropdowns offline.

---

## Mapping System (fully implemented)

### Transform types (`ValueTransformType`)
| Value | Label in UI | Description |
|-------|-------------|-------------|
| `passthrough` | As-is | Raw string value |
| `date` | Date (YYYY-MM-DD) | Strips time component |
| `datetime` | Date & Time (ISO) | Full ISO timestamp |
| `transition_datetime` | Transition Date & Time | Writes timestamp when attribute transitions to a trigger value |
| `duration_hours` | Duration in hours | ISO 8601 duration ↔ decimal hours |
| `boolean_status` | Is closed (boolean) | True if status is closed |
| `map` | Custom value map | JSON `{"OP value": "note value"}` |

### `transition_datetime` logic
- `rule.triggerValues: string[]` — list of values (OR logic, case-insensitive) that trigger writing the timestamp.
- **No trigger values → never writes** (no implicit fallback).
- **Preservation rule**: if the frontmatter key already has a value → keep it (idempotent). Otherwise use `wp.updatedAt`.
- Configured in UI as a comma-separated text field (split on save).

### Default mappings (`DEFAULT_MAPPINGS` in `settings.ts`)
All rules are `pull_only` (read-only milestone).

| OpenProject attribute | Frontmatter key | Transform |
|---|---|---|
| `subject` | `Title` | As-is |
| `status` | `Status` | As-is |
| `type` | `Type` | As-is |
| `priority` | `Priority` | As-is |
| `project` | `Project` | As-is |
| `category` | `Category` | As-is |
| `assignee` | `Assignee` | As-is |
| `startDate` | `Planned` | Date |
| `dueDate` | `Due` | Date & Time |
| `url` | `OpenProject URL` | As-is |
| `status` → `Closed` | `Done` | Transition Date & Time |
| `status` → `Rejected` | `Cancelled` | Transition Date & Time |

> [!NOTE]
> Property names use **Title Case with spaces** — no underscores. This matches the user's Obsidian task system conventions.

---

## UI System (fully implemented)

### Settings tab sections
1. **Connection** — base URL, API key (`SecretComponent`), test & refresh metadata button.
2. **Sync behaviour** — interval, startup sync toggle.
3. **Attribute mapping** — list of `AttributeMappingRule` rows. Each row has: OP attribute dropdown, frontmatter key text input, transform dropdown, delete button. `transition_datetime` rules expand a "Trigger values" sub-row (comma-separated). "Custom map" rules expand a JSON textarea.
4. **Sync filters** — list of filter cards. Each card: name, target folder, enabled toggle, assigned-to-me toggle, status scope, project/type/category multi-selects (pill UI), custom filter JSON.

### UI conventions
- Native Obsidian `Setting` components throughout.
- Responsive CSS — flex-wrap on mobile, no overflow.
- **Add rule** button inserts a rule with empty `frontmatterKey` so it's visually obvious what was just added.
- Direction: all rules are `pull_only` — no push-sync options shown in the UI.

---

## Completed sync implementation

> [!IMPORTANT]
> Note reconciliation, the pull-only sync engine, lifecycle controls, and focused tests are complete. See `Roadmap.md` for current milestone definitions.

## Remaining pre-publish checklist

- [ ] Bump `version` in `manifest.json` and `versions.json`.
- [ ] Update LICENSE copyright holder (pre-existing lint warning).
- [ ] Write `README.md` — setup instructions, mapping system explanation, `transition_datetime` usage example (Done/Cancelled pattern).
- [ ] Manual install test in a real vault.
- [ ] `npm run build` → attach `main.js`, `manifest.json`, `styles.css` to GitHub release.

---

## Future feature notes

> The milestone ordering below predates `Roadmap.md`; use that file as the source of truth for release milestone sequencing.

### Milestone 2 — Push sync (Obsidian → OpenProject)
- Re-enable `both` direction in mapping rules.
- Show push-sync UI (currently hidden).
- Implement `transformToOpenProject` path in mapper (already stubbed).
- Conflict detection: compare `updatedAt` timestamps before pushing.

### Milestone 3 — Relationship wikilinks
- Map `parent`, `children`, `blocks`, `relates_to` links to `[[note title]]` wikilinks in frontmatter.
- Requires resolving work package IDs to note filenames within the vault.

### Milestone 4 — Activity history queries
- For `transition_datetime`: optionally query OpenProject activity history to find the exact timestamp when a status transition occurred (more accurate than `updatedAt`).
- Currently deferred — `updatedAt` is sufficient for v0.1.

---

## Constraints & Non-negotiables
- **No push-sync UI or logic in the current pull-only milestone** — keep it in mind architecturally but don't expose it.
- **No network calls without explicit user action or configured sync interval**.
- **No telemetry, no remote code execution**.
- All listeners/intervals registered via `this.register*` helpers for clean unload.
- `npm test`, `npm run lint`, `npm run build` must all pass (0 errors) before any commit.
