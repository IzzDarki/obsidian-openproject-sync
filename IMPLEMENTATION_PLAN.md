# OpenProject Sync — Implementation Plan & Roadmap

## Current Milestone: v0.4.0 — Quality, Documentation & Community Release Prep

**Status:** Milestones 1–3 are implemented. The README and CI test workflow are updated, and local tests, lint, and build pass. Sync settings, filter UI, and project-scoped multi-assignee selection are implemented. Manual desktop/mobile vault verification and release preparation remain.

> [!IMPORTANT]
> OpenProject is the source of truth. This project does not implement two-way synchronization, push endpoints, or plans to add them.

## Completed Milestones

### Milestone 1 — Foundation, Authentication & Filters
- Obsidian plugin metadata and lifecycle scaffolding.
- OpenProject API v3 client using `requestUrl` and Basic authentication (`apikey:<token>`).
- API token selected through Obsidian `SecretComponent` / `SecretStorage`.
- Metadata refresh and filter groups containing project, type, status, category, date-phase, multi-assignee (including **Me**), and custom-query criteria.
- Assignee choices are fetched per project using OpenProject's `available_assignees` route; named users can be selected when exactly one project is selected. If access is denied, **Me** remains available and a warning is shown.

### Milestone 2 — Mapping
- Global mappings from OpenProject attributes to note frontmatter.
- Transformations for dates, durations, mapped values, status booleans, and status transition timestamps.
- Sensible default mappings and reusable mapping building blocks.

### Milestone 3 — Idempotent Pull Sync
- Notes are identified by the configured anchor frontmatter property (`openproject_id` by default).
- Each filter group unions its alternative query results (OR) and reconciles its folder once; criteria within each query are combined with AND.
- Only anchored notes missing from the complete group result are moved to Obsidian Trash. If one alternative fails, that group is not reconciled or pruned.
- Work-package descriptions use Markdown when available and HTML-to-Markdown conversion as a fallback.
- Manual, startup, and periodic sync entry points include overlap protection and status feedback.
- Category-filtered requests use project/workspace context required by the OpenProject API.
- Periodic sync and sync on startup are opt-in and disabled by default; manual sync remains available. There is no separate pull-enable setting.
- Filter and OR-rule deletion, whether initiated by a bottom-of-page button or native list keyboard deletion, uses the same confirmation flow.

## Settled Architecture

| File | Purpose |
|---|---|
| `src/types.ts` | API resources, filter groups and alternatives, mapping rules, and sync result types. |
| `src/settings.ts` | Settings defaults, normalization/migration, mapping defaults, and group-folder validation. |
| `src/api/openproject-client.ts` | Read-only OpenProject API v3 client, metadata discovery, filtering, and pagination. |
| `src/mapping/transformers.ts` | Pure date, date-time, and ISO duration conversion helpers. |
| `src/mapping/mapper.ts` | Work-package attribute extraction and frontmatter mapping. |
| `src/sync/note-store.ts` | Anchor-based note indexing, creation/update, filename handling, and safe pruning. |
| `src/sync/sync-engine.ts` | Sequential pull sync, folder validation, overlap protection, and result aggregation. |
| `src/ui/settings-tab.ts` | Connection, sync, mapping, and filter settings. |
| `src/commands/index.ts` | Manual sync and connection-test commands. |
| `src/main.ts` | Plugin lifecycle, API wiring, scheduler, ribbon action, and status bar. |

### Mapping behavior

- Mappings are pull-only: OpenProject values populate configured note frontmatter properties.
- Default properties include `Title`, `Status`, `Type`, `Priority`, `Project`, `Category`, `Assignee`, `Planned`, `Due`, and `OpenProject URL`.
- `transition_datetime` writes a timestamp when the configured source value matches a trigger value. Existing timestamps are preserved; the current value falls back to the work package's `updatedAt`.
- Note descriptions use OpenProject's Markdown `raw` value when present; HTML is converted only when raw Markdown is unavailable.

### Sync behavior

- Each filter group owns one vault folder; enabled group folders must not overlap. Alternatives inside a group intentionally share that folder.
- Criteria in each alternative query are combined with AND; separate alternatives in a group are combined with OR.
- Notes are matched by the configured anchor property, not by their filename.
- Filenames default to `{{id}} - {{subject}}`; invalid path characters are sanitized and unrelated notes are not overwritten.
- A sync prunes anchored notes in the group folder only when their IDs are absent from the complete union result. If any alternative fails, the group is left untouched for that run.
- Pull sync is the plugin's core behavior and has no separate enable/disable switch. Periodic sync and sync on startup have explicit toggles and both default to disabled; the periodic interval is shown only when periodic sync is enabled.
- Settings normalization supplies defaults for missing fields but does not migrate legacy filter or assignee settings. Existing saved values are retained where the current schema matches.
- Network calls occur for explicit connection/refresh actions or manual sync, and for startup/scheduled sync only when explicitly enabled. No vault contents are uploaded.

## Milestone 4 — Quality & Release Readiness

1. **Automated checks**
   - Use the existing Node.js test runner and `npm test`; do not add a second test framework without a concrete need.
   - Cover API filters and request behavior, mappings/transforms, note reconciliation and pruning, and sync orchestration.
   - Run tests, lint, and production build in GitHub Actions.

2. **User documentation**
   - Document installation and development, OpenProject API token setup, filters, mappings, sync behavior, privacy, and troubleshooting in `README.md`.
   - Keep all user-facing documentation explicit that sync is pull-only.

3. **Release review**
   - Verify `manifest.json`, `versions.json`, release workflow, and community-plugin requirements.
   - Manually test on desktop and mobile Obsidian vaults.
   - After manual verification, bump the version and prepare release assets (`main.js`, `manifest.json`, and optional `styles.css`) for a draft GitHub release.

4. **In-app verification**
   - Verify project-scoped assignees load from `available_assignees` for a project where the authenticated account has permission; confirm **Me** remains selectable when that endpoint returns 403.
   - Verify selecting a different project removes named assignees that are not available in the new project.
   - Confirm periodic sync and startup sync are off on a fresh install and manual sync still works.
   - Confirm both native list deletion and bottom-of-page deletion buttons show the same confirmation dialog.

### Release boundary

Do not create a release or bump the plugin version as part of routine milestone work. Release versioning and publication happen only after the manual vault checks are complete.

## Future Work

- Work-package relationships as frontmatter wikilinks.
- OpenProject custom-field discovery and mapping.
- Optional read-only comments/activity rendering.
- Per-filter mapping overrides.

These are pull-side extensions only. Creating or updating OpenProject work packages from Obsidian is not on the roadmap.

## Constraints

- OpenProject remains read-only; do not add push requests or bidirectional controls.
- Keep requests limited to OpenProject metadata and work packages needed by configured filters.
- Never transmit vault contents or add telemetry.
- Register listeners and intervals through Obsidian lifecycle helpers.
- Run `npm test`, `npm run lint`, and `npm run build` successfully before release.
