# OpenProject Sync

OpenProject Sync pulls work packages from an OpenProject instance into an Obsidian vault. Configure filter groups to choose which work packages to sync and global mappings to choose how their attributes appear in note frontmatter.

**Synchronization is one-way: OpenProject → Obsidian.** The plugin does not create or update work packages in OpenProject.

## Features

- Sync multiple named filter groups into separate vault folders, with OR alternatives in each group.
- Map work-package attributes into YAML frontmatter.
- Use OpenProject's Markdown description as the note body, with HTML conversion as a fallback.
- Keep notes linked to work packages with an `openproject_id` frontmatter property by default.
- Run a manual sync, sync a selected filter group, or configure startup and periodic sync.
- Move anchored notes to Obsidian Trash when they no longer match any alternative in their group. Unanchored notes are not pruned.

## Requirements

- Obsidian 1.13.4 or newer.
- An OpenProject account with permission to view the projects and work packages you want to sync.
- An OpenProject API token.

## Install

Once published to the community plugin catalog, install **OpenProject Sync** from **Settings → Community plugins**.

To install a local build, run `npm ci` and `npm run build` from the repository root, then copy `main.js` and `manifest.json` (and `styles.css`, if present) into:

```text
<Vault>/.obsidian/plugins/openproject-sync/
```

Reload Obsidian and enable the plugin in **Settings → Community plugins**.

## Configure the connection

1. In OpenProject, open your user menu and select **My account → Access tokens**.
2. Select **+ API token**, create a personal token, and copy its value.
3. In Obsidian, open **Settings → Community plugins → OpenProject Sync**.
4. Enter your OpenProject instance URL.
5. Select or create a secret for the API token using the **API token** control, and store the copied value there. The token is stored through Obsidian's SecretStorage; the plugin settings keep only the secret reference.
6. Select **Test & refresh** to verify the connection and load metadata for filter options.

The plugin authenticates with OpenProject API v3 using HTTP Basic authentication (`apikey:<token>`). Keep the token private and revoke it in OpenProject if it is exposed.

## Configure filters

Add a filter group under **Sync filters** and configure its name and target folder. Each group contains one or more alternative filters:

- Criteria within an alternative (assigned-to-me, status, project, type, category, or custom API v3 filter JSON) are combined with **AND**.
- Work packages matching **any** alternative are synced into the group's one target folder (**OR**).
- Add alternatives to combine different queries without creating separate folder owners.

Each enabled group needs a distinct, non-overlapping target folder so that note ownership and pruning remain unambiguous. Alternatives inside the same group intentionally share that folder. Category filters require exactly one selected project because OpenProject evaluates categories in project context.

The **Sync specific filter group** command lets you choose one enabled group and runs all its alternatives. **Sync all filters now** and the ribbon button run all enabled groups.

## Configure mappings

Mapping rules are global and apply to all filters. Each rule selects an OpenProject attribute, a frontmatter property name, and a transformation. Defaults include:

| OpenProject value | Frontmatter property | Behavior |
|---|---|---|
| Subject | `Title` | Copied as text |
| Status | `Status` | Copied as text |
| Project, type, priority, category, assignee | Corresponding properties | Copied as text |
| Start date | `Planned` | Normalized date |
| Due date | `Due` | Date and time |
| Work-package URL | `OpenProject URL` | Copied as text |
| Status transition | `Done` / `Cancelled` | Writes a timestamp for configured trigger values |

Available transformations include as-is, custom value map, boolean status, duration in hours, date, date and time, and transition timestamp. Existing transition timestamps are preserved during later syncs.

## Sync behavior

- Sync is pull-only. Note edits are not sent to OpenProject.
- Existing notes are matched by the configured anchor property, not by filename.
- New filenames use `{{id}} - {{subject}}` by default. Invalid filename characters are sanitized, and unrelated notes are not overwritten.
- When a work package no longer matches any alternative in its group or has been deleted, its anchored note in that group's folder is moved to Obsidian Trash. If any alternative query fails, the group is not reconciled or pruned in that run. This behavior applies only to notes carrying the configured anchor property.
- Set the periodic sync interval to `0` to disable it. Startup sync is optional.
- Sync status and manual results appear in Obsidian.

## Privacy

The plugin sends requests to the OpenProject instance you configure to test the connection, refresh metadata, and fetch work packages for your filters. It does not send note contents, does not upload vault data, and does not include telemetry.

## Development

Use Node.js 18 or newer and npm:

```bash
npm ci
npm run dev
npm test
npm run lint
npm run build
```

`npm run dev` watches TypeScript sources and rebuilds `main.js`. Tests use Node's built-in test runner with an Obsidian API stub. The production build type-checks and bundles the plugin. Generated `main.js` and test output are ignored by Git.

## Troubleshooting

- **Connection fails:** check the instance URL, API token secret selection, and OpenProject permissions; then select **Test & refresh**.
- **Projects or filter choices are missing:** refresh metadata and confirm the token can view those resources.
- **A category filter is rejected:** select exactly one project or remove the category condition.
- **A sync folder is rejected:** give each enabled group its own non-overlapping target folder; alternatives within one group share its folder.
- **Changes do not appear in Obsidian:** run a manual sync and check the status bar or notice for group-specific errors.

## Releasing

Update the plugin version in `manifest.json` and add its minimum Obsidian version to `versions.json` when preparing a release. Create a Git tag exactly matching that version, without a leading `v`. The GitHub release workflow builds the plugin and creates a draft release; attach or verify `main.js`, `manifest.json`, and `styles.css` if present before publishing.
