export interface NotableChange {
	version: string;
	title: string;
	description: string;
	anchor: string;
}

export const NOTABLE_CHANGES: NotableChange[] = [
	{
		version: '1.0.36',
		title: "Introduced AND/OR limiting rules for tag + project combinations",
		description: "Tasks tagged `#ticktick` always upload to TickTick\nLimiting project and/or tag control which tasks sync from TickTick to Obsidian",
		anchor: '1.0.36',
	},
	{
		version: '1.0.40',
		title: "Start/Scheduled date, Due date, Creation date, Completed date, and Cancelled date are all treated as distinct fields",
		description: "Date times are now preserved across syncs\nOld date formats are converted automatically on next sync\nTime representation uses `[hh:mm]` syntax in task lines",
		anchor: '1.0.40',
	},
	{
		version: '1.1.1',
		title: "Notes are now synchronized between TickTick and Obsidian",
		description: "Markdown formatting is preserved",
		anchor: '1.1.1',
	},
	{
		version: '1.1.7',
		title: "Note synchronization is now optional (toggle in settings)",
		description: "Default project settings fixed: updates from TickTick no longer misplace tasks in files without project associations",
		anchor: '1.1.7',
	},
	{
		version: '1.1.8',
		title: "Links between Obsidian and TickTick can now be configured: **No Link**, **Link in Task**, or **Link in Description**",
		description: "",
		anchor: '1.1.8',
	},
	{
		version: '1.1.10',
		title: "Tasks created in a file stay in that file when updated from TickTick (fixes duplicate task issues)",
		description: "Backup settings moved to Manual Operations section\nNote separator is now configurable (custom delimiter or none)\nNew note separator option for DataView compatibility",
		anchor: '1.1.10',
	},
	{
		version: '1.1.14',
		title: "Desktop users with SSO or 2FA can now log in via a web browser",
		description: "Mobile still requires regular login, but can use the session authenticated from desktop",
		anchor: '1.1.14',
	},
	{
		version: '1.1.16',
		title: "Notes can now contain checklist items and TickTick task links",
		description: "To start a new note, just indent the line after the task by two spaces — no need to type delimiters",
		anchor: '1.1.16',
	},
	{
		version: '2.0.1',
		title: "Complete re-architecture for better cross-device handling",
		description: "General performance improvements\n**Recurrence processing**\n**Task display visibility controls** — custom rendering for TickTick tasks in reading & edit mode\n**Granular link hiding** for TickTick tasks in reading & edit mode\n**Sync journal persisted to Dexie**, with modal viewer\n**Device identity & tracking** — mobile device ID capture, device naming in settings\n**Project preservation** — follow TickTick project folder structure\n**Orphan task detection** modal, **found duplicate tasks** modal\n**Conflict resolution** logging\n**Access control / SSO 2FA login** improvements\n**Soft-delete task lifecycle** — auto-cleanup of deleted tasks after configurable retention period (default 7 days), manual permanent deletion, recovery,\n**Tag handling overhaul** — case-sensitivity respected, sub-tags handled correctly.\n**Case-insensitive project matching** (via normalized dashes)\n**Task file stickiness on sync** — tasks stay associated with their source file across syncs",
		anchor: '2.0.1',
	},
	{
		version: '2.0.5',
		title: "**Fresh installs now sync correctly** — tasks pulled from TickTick appear in your vault from the very first sync (project-to-file mapping is created automatically)",
		description: "**All-day task dates no longer drift** — due dates on all-day tasks could shift by a day on each sync in some timezones; now stable\n**TickTick tag handling is now configurable** — new settings under **Task Display** let you stop injecting the `ticktick` tag onto TickTick tasks, and strip the legacy tag when you reset your tasks\n**Better documentation** — sync timing, conflict handling, and known TickTick quirks are now covered in the docs\n**Make settings 1.13.x compatible**\nGeneral stability and performance improvements",
		anchor: '2.0.5',
	},
	{
		version: '2.0.8',
		title: "**Misplaced project files are now resolved instead of duplicated** — when a new vault file matches a project by name but is located outside the expected folder, you're asked how to proceed: move it to the correct location (merging the two files if one already exists), delete the misplaced file, delete the file at the correct location, or skip (leaves the file unassociated)",
		description: "**Reminders** — set TickTick reminders from Obsidian with the `⏰` emoji plus a relative duration (`⏰ 30m`, `⏰ 1d`, `⏰ 0m` for on time, `⏰ off` to clear). Multiple `⏰` tokens add multiple reminders. Editing a task without `⏰` no longer wipes reminders set in the TickTick app. See [Task Format](task-format.md#reminders).\n**Aggregated deletions** — tasks missing from TickTick are now grouped into a single confirmation dialog\n**Project rename safety** — guard added so a renamed project can't be mistaken for a moved project\nGeneral stability and performance improvements",
		anchor: '2.0.8',
	},
	{
		version: '2.0.10',
		title: "**Create tasks with reminders** — writing `⏰ 30m` on a new Obsidian task now creates it in TickTick with the reminder set (previously reminders were only pulled from TickTick, not pushed on create). See [Task Format](task-format.md#reminders).",
		description: "**Multiple reminders round-trip correctly** — reminders synced from TickTick are fully preserved when editing the task in Obsidian, including their IDs and trigger values.",
		anchor: '2.0.10',
	},
	{
		version: '2.0.15',
		title: "**Missing project files are re-created on sync** instead of their tasks being deleted (#386)",
		description: "**Sync checkpoints persist after errors**, and files no longer gain stray blank lines when a sync has nothing to add (#383)\n**Android reminders fixed** — reminder IDs are now generated so reminders sync correctly on mobile\n**Hyphens in tags are handled correctly**\n**Task link setting is honored** when setting the task title during sync\n**Runs alongside other Dexie-based plugins** (e.g. Omnisearch) — no more \"Two different versions of Dexie loaded\" plugin failure\nGeneral stability and performance improvements",
		anchor: '2.0.15',
	},
	{
		version: '2.1.0',
		title: "**Chinese localization**, quieter backups, and a lighter startup",
		description: "**Full Chinese UI** — every dialog, notice, command and setting follows your Obsidian language\n**Startup backups are opt-in** — the extra CSV dump no longer appears in your vault on every launch, and existing backups are pruned to a configurable count\n**Fewer `data.json` rewrites** — settings are only written when they actually change, which stops constant uploads in OneDrive/Dropbox-synced vaults\n**Startup sync is incremental** after the first run instead of re-downloading every task\n**Fixed crashes** in the folder-reorganization path and in the folder picker\n**Backups are written by one implementation** — the duplicated copy was removed",
		anchor: '2.1.0',
	},
	{
		version: '2.1.1',
		title: "**Renamed to AllinDida** so it can coexist with the official plugin",
		description: "**New plugin ID** — `allindida` instead of `tickticksync`, so this build installs side by side with the official TickTickSync instead of clashing with it\n**Plugin identity** — shows up as AllinDida in the plugin list, status bar and ribbon\nNote: settings and sync cache are not shared with the official plugin. After switching, log in again and let the first full sync complete.",
		anchor: '2.1.1',
	},
	{
		version: '2.2.0',
		title: "**New tasks stay in the file where they were created** — creating a task in a project note no longer duplicates it into the default `Inbox.md` when a secondary TickTick call fails or the file mapping is missing. Task IDs are written back and their file association saved first, and sync fallbacks look for the task in the vault or its source-file link before using the project default file",
		description: "**Safer sync and conflict handling** — remote API failures no longer change local completion, deletion, or update state early; conflicts won by local edits are pushed back reliably; moving or deleting tasks keeps both vault files and TickTick consistent\n**Project, parser, and UI fixes** — project renames and group migrations preserve task associations, folder synchronization and metadata updates are more resilient, and date/DST handling, reminders, database initialization, settings UI, modals, and backup cleanup received edge-case fixes\n**Safer duplicate-task cleanup** — the duplicate task dialog keeps the every-task-has-an-instance guard, blocks double execution, handles failures, and settles correctly when dismissed",
		anchor: '2.2.0',
	}
];
