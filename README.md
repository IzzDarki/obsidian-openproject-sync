# OpenProject Sync

OpenProject Sync brings selected OpenProject work packages into your Obsidian vault as notes. Each time you sync, the plugin reads the latest information from OpenProject and creates or updates the matching notes in Obsidian.

> [!WARNING]
> **Sync goes in one direction only: OpenProject → Obsidian.** OpenProject remains unchanged: editing a note in Obsidian will not update its work package and any local edits will be silently overwritten.

> [!WARNING]
> **Remote content is synced into your vault** Work-package subjects and descriptions are written into notes as Markdown, and each sync decides which synced notes move to Trash. The plugin implements basic sanitation of remote content, but cannot protect against a malicious actor with access to your OpenProject instance. Connect only to an HTTPS instance you trust, and keep *Allow insecure HTTP* off.

This plugin is not officially associated with OpenProject.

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

To try a local build, run `npm ci` and `npm run build` from the repository root. Copy `main.js`, `manifest.json` and `styles.css` into `<Vault>/.obsidian/plugins/openproject-sync/`. Then reload Obsidian and enable the plugin in **Settings → Community plugins**.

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
| Responsible Person | Select “Me” or named users when exactly one project is selected. |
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

Mapping rules decide which OpenProject details appear as Obsidian note properties. The rules are global, so they apply to notes from every filter. The work-package description appears in the note body.

By default the following mapping is used.

| OpenProject Detail | Default Note Property | What Is Saved |
|---|---|---|
| Subject | `Title` | The work-package title |
| Status | `Status` | The status name |
| Project, type, priority, category, assignee | Corresponding properties | The selected value’s name |
| Responsible person | `Responsible` | The responsible person’s name |
| Start date | `Start` | A date |
| Due date | `Due` | A date |
| Work-package URL | `OpenProject URL` | A link to the work package |
| Status changes | `Closed` / `Rejected` | A timestamp when the status matches a configured value |

Use the “NoteTasks compatible” preset to use a mapping made for the (yet unpublished) NoteTasks plugin. Or modify the mapping yourself using the following mapping rules.

| Mapping Rule | What It Does |
|---|---|
| As-Is | Copies the OpenProject value without transformation. |
| Custom Value Map | Replaces configured source values with your chosen values. An optional fallback is used for values without a match; otherwise the original value is kept. |
| Is Closed (Boolean) | Writes `true` when the work package’s status is closed and `false` otherwise. |
| Duration in Hours | Converts an ISO 8601 duration, such as `PT2H30M`, into a number of hours (`2.5`). Useful for `Estimated time` and `Spent time`. |
| Date (YYYY-MM-DD) | Writes a date without a time component. |
| Date & Time (ISO) | Writes a normalized ISO date and time. Date-only values become midnight. |
| Transition Date & Time | Writes a timestamp when the selected attribute matches one of the configured trigger values. Existing timestamps are preserved; otherwise, the work package’s update time is used. |

## What Happens During a Sync

- The plugin reads from OpenProject and updates notes in your vault. It never sends note edits back.
- It identifies a note by its OpenProject ID property, not by its filename. This lets you rename a note without breaking the link.
- New notes are named `{{id}} - {{subject}}` by default. If that name is already in use, the plugin chooses another name and leaves the existing file unchanged.
- If a work package is deleted or no longer matches the respective filter, its linked note is moved to Obsidian Trash. Files without the OpenProject ID property are not removed.


## Privacy

The plugin contacts only the OpenProject instance you configure. It checks the connection, loads project information for the filter controls, and reads work packages when you sync. It does not send note contents or other vault data, and it does not include any form of telemetry.

The plugin saves its settings locally in Obsidian's plugin data file (`.obsidian/plugins/openproject-sync/data.json`), but does not save OpenProject metadata there. **Test & Refresh** and **Test OpenProject connection** keep the current user's ID and name, project and assignee details, types, statuses, priorities, categories, project/type relationships, refresh time, and any loading warnings in memory only. After restarting Obsidian, select **Test & Refresh** to repopulate filter choices. If a sync uses the “Is Closed” mapping, it fetches statuses once for that sync. The API token itself is stored by Obsidian's Secret Storage; the settings file contains only the selected secret's ID.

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

## AI Disclosure

AI tools, including GitHub Copilot, have assisted with writing and revising code and documentation for this project. 

## Troubleshooting

- **The connection fails:** check the instance URL, selected API token, and your OpenProject permissions. Then select **Test & refresh** again.
- **Projects or filter choices are missing:** select **Test & refresh** to load them again, and check that your OpenProject account can view them.
- **To inspect API calls:** open **Settings → Community plugins → OpenProject Sync → Advanced** and enable **Log API Requests**. Each request method and URL is printed to Obsidian’s developer console; credentials are not logged.
- **A group’s folder is rejected:** choose a different folder that does not overlap another enabled group’s folder. 
- **Notes do not seem up to date:** run a manual sync and check the status bar or notice for errors. If one alternative fails, the plugin skips updates and cleanup for that group.
