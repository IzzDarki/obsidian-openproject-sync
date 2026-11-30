# OpenProject Sync

OpenProject Sync brings selected OpenProject work packages—such as tasks, bugs, and other project items—into your Obsidian vault as notes. Each time you sync, the plugin reads the latest information from OpenProject and creates or updates the matching notes in Obsidian.

**Sync goes in one direction only: OpenProject → Obsidian.** OpenProject remains unchanged: editing a note in Obsidian will not update its work package.

## What You Can Do

- Choose which work packages to bring into Obsidian using filters.
- Define the mapping of work-package details to Obsidian note properties as you need it.
- Sync on demand, when Obsidian starts, or on a schedule.

## Guarantees
- The plugin never writes to OpenProject. The sync is one-directional.
- The plugin never overwrites or deletes notes that are not synced from OpenProject.

## Requirements

- Obsidian 1.13.4 or newer.
- An OpenProject account that can view the projects and work packages you want to sync.
- A personal OpenProject API token.

## Install

Once published to the community plugin catalog, install **OpenProject Sync** from **Settings → Community plugins**.

To try a local build, run `npm ci` and `npm run build` from the repository root. Copy `main.js` and `manifest.json` (and `styles.css`, if present) into:

```text
<Vault>/.obsidian/plugins/openproject-sync/
```

Reload Obsidian and enable the plugin in **Settings → Community plugins**.

## Connect to OpenProject

1. In OpenProject, open your user menu and select **My account → Access tokens**.
2. Select **+ API token**, create a personal token, and copy it.
3. In Obsidian, open **Settings → Community plugins → OpenProject Sync**.
4. Enter your OpenProject instance URL.
5. In the **API token** control, select or create a secret and paste the token. Obsidian stores the token securely; the plugin’s settings save only which secret to use.
6. Select **Test & refresh**. This checks the connection and loads the projects and other choices used by the filters.

The token lets the plugin read information your OpenProject account can already see. Keep it private, and revoke it in OpenProject if it is exposed.

## Choose What to Sync

In **Sync filters**, create a **filter** and choose which folder it should sync to.
A filter can combine criteria into alternatives, for example:
> “work packages assigned to me or ‘Person X’ from project ‘Y’, or overdue open work packages of type ‘X’”

| Filter Feature | Available Options |
|---|---|
| Projects | Select one or more projects. |
| Assignees | Select “Me” or named users when exactly one project is selected. |
| Date phases | Scheduled today, scheduled in the future, overdue, or undated. |
| Status scope | Open only, closed only, all statuses, or a custom status selection. |
| Types | Select work-package types available in the selected projects. |
| Categories | Select categories when exactly one project is selected. |
| Custom JSON | Add raw OpenProject API v3 filter criteria to an alternative. |

Criteria within each alternative are combined with AND. Separate alternatives in the same filter are combined with OR, and their results are synced into the filter's folder.

Multiple filters can be used to sync different sets of work packages into different folders.

## Syncing

Enable **Periodic Sync** or **Sync on Startup** in the settings.
Alternatively, use the provided commands to sync all filters or just one filter,
or use the ribbon button to sync all filters.

## Choose What Appears in Each Note

Mapping rules decide which OpenProject details appear as Obsidian note properties. The rules are global, so they apply to notes from every filter group. The work-package description appears in the note body.

| OpenProject Detail | Default Note Property | What Is Saved |
|---|---|---|
| Subject | `Title` | The work-package title |
| Status | `Status` | The status name |
| Project, type, priority, category, assignee | Corresponding properties | The selected value’s name |
| Start date | `Planned` | A date |
| Due date | `Due` | A date and time |
| Work-package URL | `OpenProject URL` | A link to the work package |
| Status changes | `Done` / `Cancelled` | A timestamp when the status matches a configured value |

You can copy a value as-is, translate it with a custom value map, turn a status into a true/false property, convert a duration into hours, or format dates. Once written, a status-change timestamp is kept even if the work package later moves to another status.

## What Happens During a Sync

- The plugin reads from OpenProject and updates notes in your vault. It never sends note edits back.
- It identifies a note by its OpenProject ID property, not by its filename. This lets you rename a note without breaking the link.
- New notes are named `{{id}} - {{subject}}` by default. If that name is already in use, the plugin chooses another name and leaves the existing file unchanged.
- If a work package is deleted or no longer matches **any** alternative in its group, its linked note is moved to Obsidian Trash. Files without the OpenProject ID property are not removed.
- If any alternative in a group fails to load, the plugin leaves that group’s notes alone for that sync. This avoids treating a temporary connection problem as a reason to remove notes.
- Set the periodic sync interval to `0` to turn scheduled syncing off. Syncing when Obsidian starts is optional.
- Sync progress and results appear in Obsidian.

## Privacy

The plugin contacts only the OpenProject instance you configure. It checks the connection, loads project information for the filter controls, and reads work packages when you sync. It does not send note contents or other vault data, and it does not include telemetry.

## Development

Use Node.js 18 or newer and npm:

```bash
npm ci
npm run dev
npm test
npm run lint
npm run build
```

`npm run dev` watches TypeScript sources and rebuilds `main.js`. Tests use Node’s built-in test runner with an Obsidian API stub. The production build type-checks and bundles the plugin. Generated `main.js` and test output are ignored by Git.

## Troubleshooting

- **The connection fails:** check the instance URL, selected API token, and your OpenProject permissions. Then select **Test & refresh** again.
- **Projects or filter choices are missing:** select **Test & refresh** to load them again, and check that your OpenProject account can view them.
- **A category filter is rejected:** choose exactly one project for that alternative, or remove its category condition.
- **A group’s folder is rejected:** choose a different folder that does not overlap another enabled group’s folder. Alternatives in the same group use the same folder.
- **Notes do not seem up to date:** run a manual sync and check the status bar or notice for errors. If one alternative fails, the plugin skips updates and cleanup for that group.

## Releasing

When preparing a release, update the plugin version in `manifest.json` and add its minimum Obsidian version to `versions.json`. Create a Git tag that exactly matches the version, without a leading `v`. The GitHub release workflow builds the plugin and creates a draft release. Before publishing, attach or verify `main.js`, `manifest.json`, and `styles.css` if present.
