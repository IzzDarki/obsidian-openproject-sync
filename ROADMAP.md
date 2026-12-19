# OpenProject Sync Roadmap

OpenProject Sync brings selected OpenProject work packages into Obsidian as notes. This roadmap summarizes the plugin’s current capabilities and possible future enhancements. Future items are exploratory and are not release commitments.

## Current Capabilities

### Pull-Only Synchronization

- OpenProject is the source of truth. The plugin reads work packages and updates notes in Obsidian; it does not create or modify work packages in OpenProject.
- Sync can be started manually, when Obsidian starts, or on a schedule. Startup and scheduled sync are optional and disabled by default.
- Sync all enabled filters or a single filter on demand; sync status and results are shown in Obsidian.
- Notes are matched by an OpenProject ID property, not by filename. Filenames use a configurable template (`{{id}} - {{subject}}` by default); invalid path characters are sanitized and existing files are not overwritten on name collisions.
- Work-package descriptions are included in the note body as Markdown when available, with HTML-to-Markdown conversion as a fallback.

### Filters and Folders

- Create named filters, each with its own destination folder. Enabled filters must use non-overlapping folders.
- Each filter can contain multiple alternatives. Criteria within an alternative are combined with AND; alternatives are combined with OR.
- Filter criteria include projects, project-scoped assignees and responsible people (including **Me**), status, work-package type, category, and date phase. Named assignees and responsible people can be selected when exactly one project is selected; **Me** remains available if the project’s people cannot be loaded.
- Optional custom JSON criteria can add OpenProject API v3 filters.
- Deleting a filter or one of its alternatives requires confirmation.
- A filter’s notes are reconciled against the combined results of its alternatives. If a work package no longer matches, its linked note is moved to Obsidian’s trash according to the vault’s deleted-files setting. Notes without the OpenProject ID property are not removed.
- If an alternative fails, the plugin leaves that filter’s notes unchanged for the run, avoiding cleanup based on incomplete results.

### Frontmatter Mappings

- Configure global mapping rules from OpenProject attributes to Obsidian frontmatter properties.
- Available transformations include copying values as-is, custom value maps, closed-status booleans, duration-to-hours conversion, date and date-time normalization, and status-transition timestamps.
- The **Reset / Apply Preset** action offers **Defaults**, which uses OpenProject-style property names including date-only `Start` and `Due` values, and **NoteTasks Compatible**, which retains the `Planned`, `Due`, `Done`, and `Cancelled` property names and their existing date behavior.

### Credentials, Privacy, and Compatibility

- The API token is stored with Obsidian’s Secret Storage; plugin settings store only its reference.
- Network requests go to the configured OpenProject instance and retrieve metadata or work packages required for configured filters. The plugin does not send vault contents or collect telemetry.
- Uses Obsidian’s `requestUrl` API and supports desktop and mobile.

## Possible Future Enhancements

These ideas are under consideration:

- **Mapping to tags** Map categories, types, statuses, people, … to tags that are inserted at the start of the note's contents.
- **Priority and not filers** E.g. filter for priority being "high", or for tasks where I am not assigned
- **Work-Package Relationships:** Represent parent, child, and other work-package relations as Obsidian wikilinks.
- **Custom Fields:** Discover OpenProject custom work-package fields and make them available for mapping.
- **Comments and Activity:** Optionally include read-only comments or activity in notes.
- **Per-Filter Mappings:** Allow individual filters to override selected global mapping rules.
