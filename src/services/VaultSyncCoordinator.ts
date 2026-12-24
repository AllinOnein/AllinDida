/**
 * VaultSyncCoordinator - Coordinates syncing between database and vault files
 * Extracts vault sync logic from SyncModule
 */

import { App, Notice, TFile, TFolder } from 'obsidian';
import type TickTickSync from '@/main';
import type { ITask } from '@/api/types/Task';
import type { LocalTask } from '@/db/schema';
import { db } from "@/db/dexie";
import { getSettings } from '@/settings';
import { TaskDeletionModal } from '@/modals/TaskDeletionModal';
import { FolderSyncService } from '@/services/FolderSyncService';
import log from '@/utils/logger';
import { t } from '@/i18n';

export class VaultSyncCoordinator {
	private app: App;
	private plugin: TickTickSync;
	private folderSyncService?: FolderSyncService;
	/**
	 * Lazy per-sync map of TickTick taskId -> vault file containing that id.
	 * Rebuilt on each sync so it never goes stale between cycles.
	 */
	private vaultTaskFileCache: Map<string, string> | null = null;

	constructor(app: App, plugin: TickTickSync, folderSyncService?: FolderSyncService) {
		this.app = app;
		this.plugin = plugin;
		this.folderSyncService = folderSyncService;
	}

	/**
	 * Sync the vault with the database state
	 * Groups tasks by file and performs additions, updates, and deletions
	 */
	async syncVaultWithDatabase(): Promise<void> {
		this.vaultTaskFileCache = null;
		const tasks = await db.tasks.toArray();
		let syncTag = getSettings().SyncTag?.toLowerCase();
		if (syncTag && syncTag.includes('/')) {
			syncTag = syncTag.replace(/\//g, '-');
		}
		const syncProject = getSettings().SyncProject;
		const andOr = getSettings().tagAndOr;

		// Group tasks by file
		type FileGroup = { toAdd: ITask[], toUpdate: ITask[], toDelete: ITask[], toRemoveForMove: ITask[] };
		const fileGroups: Map<string, FileGroup> = new Map();
		const dbUpdates: { localId: string, changes: Partial<LocalTask> }[] = [];
		const projectIdToFilepathCache: Map<string, string> = new Map();
		const movedTaskIds: Set<string> = new Set();

		// Categorize tasks by their target file and action needed
		for (const lt of tasks) {
			const task = lt.task;
			const matchesFilter = this.matchesFilter(task, syncTag, syncProject, andOr);

			let targetFile: string | undefined;

			if (matchesFilter && !lt.deleted) {
				// If the task already lives in a vault file, keep it there.
				// This preserves user-intended placement (e.g. via project-override tags)
				// even when the task's ticktick projectId maps to a different file.
				if (lt.file) {
					const existingFile = this.app.vault.getAbstractFileByPath(lt.file);
					if (existingFile instanceof TFile) {
						targetFile = lt.file;
					}
				}
				if (!targetFile) {
					targetFile = await this.determineTargetFile(task, projectIdToFilepathCache);
				}
			} else {
				targetFile = lt.file;
			}

			if (!targetFile) continue;

			// Normalize targetFile to existing mapping if it only differs by case
			if (lt.file && lt.file.toLowerCase() === targetFile.toLowerCase()) {
				targetFile = lt.file;
			}

			if (!fileGroups.has(targetFile)) {
				fileGroups.set(targetFile, { toAdd: [], toUpdate: [], toDelete: [], toRemoveForMove: [] });
			}
			const group = fileGroups.get(targetFile)!;

			if (lt.deleted) {
				if (lt.file) {
					group.toDelete.push(task);
				}
			} else if (matchesFilter) {
				const actionNeeded = this.determineActionNeeded(lt, targetFile);
				if (actionNeeded.action === 'add') {
					group.toAdd.push(task);
					dbUpdates.push({ localId: lt.localId, changes: { file: targetFile, lastVaultSync: Date.now() } });
				} else if (actionNeeded.action === 'move') {
					// Task moved to a different file (project change). Remove its
					// old line unconditionally; keep it out of the deletion-confirm
					// list and out of the `{file: ""}` tombstone updates.
					const oldFile = lt.file;
					const taskId = (task.id || (task as { taskId?: string }).taskId) ?? '';
					movedTaskIds.add(taskId);
					if (!fileGroups.has(oldFile)) {
						fileGroups.set(oldFile, { toAdd: [], toUpdate: [], toDelete: [], toRemoveForMove: [] });
					}
					fileGroups.get(oldFile)!.toRemoveForMove.push(task);
					group.toAdd.push(task);
					dbUpdates.push({ localId: lt.localId, changes: { file: targetFile, lastVaultSync: Date.now() } });
				} else if (actionNeeded.action === 'update') {
					group.toUpdate.push(task);
					dbUpdates.push({ localId: lt.localId, changes: { lastVaultSync: Date.now() } });
				}
			} else if (lt.file) {
				// Task doesn't match current filter but already exists in vault.
				// Leave it alone -- do not delete user's existing tasks.
				continue;
			}
		}

		// Handle deletions with user confirmation
		const proceedWithDeletions = await this.confirmDeletions(fileGroups, movedTaskIds);

		// Process each file group
		await this.processFileGroups(fileGroups, proceedWithDeletions, tasks, dbUpdates);

		// Bulk update DB at the end
		if (dbUpdates.length > 0) {
			await db.transaction("rw", db.tasks, async () => {
				for (const update of dbUpdates) {
					await db.tasks.update(update.localId, update.changes);
				}
			});
			log.debug(`VaultSync: Updated ${dbUpdates.length} task records in DB`);
		}

		// Ensure all projects with DB file mappings have their vault files
		await this.ensureProjectFilesExist();
	}

	/**
	 * Determine the target file for a task based on its project
	 *
	 * Priority:
	 * 1. If the task id already appears in a vault file, keep it in that file
	 *    (covers interrupted local creation, DB resets and multi-device races)
	 * 2. If the task carries an Obsidian link to an existing vault file, use it
	 *    (covers the window where the file exists but hasn't received the id yet)
	 * 3. File associated with the task's specific project (with folder structure if enabled)
	 * 4. File associated with the default project
	 */
	private async determineTargetFile(
		task: ITask,
		cache: Map<string, string>
	): Promise<string | undefined> {
		const defaultProjectId = getSettings().defaultProjectId;

		// First check whether the task id already lives somewhere in the vault.
		// This is the strongest signal of the task's real placement and avoids
		// writing a duplicate into the project's default file (e.g. Inbox.md).
		if (task.id) {
			const fileWithTask = await this.findTaskInVaultFiles(task.id);
			if (fileWithTask) {
				log.debug(`Found task ${task.id} in existing vault file: ${fileWithTask}`);
				return fileWithTask;
			}
		}

		// Second fallback: tasks created by this plugin carry an Obsidian link to
		// their source file in the title or notes. If that file exists, prefer it
		// over the project default file even if its id hasn't reached disk yet.
		const linkedFile = this.findSourceFileFromTaskLinks(task);
		if (linkedFile) {
			log.debug(`Using linked source file for task ${task.id}: ${linkedFile}`);
			return linkedFile;
		}

		if (cache.has(task.projectId)) {
			return cache.get(task.projectId)!;
		}

		// Use FolderSyncService if available (handles folder structure)
		let targetFile: string | undefined;
		if (this.folderSyncService && getSettings().keepProjectFolders) {
			const projectRecord = await db.projects.get(task.projectId);
			const projectName = projectRecord?.project?.name;
			if (projectName) {
				targetFile = await this.folderSyncService.getFilePathForTask(task, projectName);
				log.debug(`Determined target file for task ${task.id}: ${targetFile}`);
				// Ensure the folder exists
				const folderPath = await this.folderSyncService.getFolderPathForTask(task);
				if (folderPath) {
					log.debug(`Ensuring folder exists: ${folderPath}`);
					await this.folderSyncService.ensureFolderExists(folderPath);
				}
			}
		}

		// Fallback to legacy behavior
		if (!targetFile) {
			targetFile = await this.plugin.fileMetadataService.getFilepathForProjectId(task.projectId);
			if (!targetFile) {
				targetFile = await this.plugin.fileMetadataService.getFilepathForProjectId(defaultProjectId);
			}
		}

		if (targetFile) {
			cache.set(task.projectId, targetFile);
		}

		return targetFile;
	}

	/**
	 * Scan all markdown files once per sync and map TickTick task ids to the
	 * file that contains them. Includes files regardless of whether they have a
	 * project association or even a DB file record.
	 */
	private async buildVaultTaskFileCache(): Promise<Map<string, string>> {
		if (this.vaultTaskFileCache) {
			return this.vaultTaskFileCache;
		}
		const map = new Map<string, string>();
		const vault = this.app?.vault;
		if (!vault) {
			this.vaultTaskFileCache = map;
			return map;
		}
		const markdownFiles = vault.getMarkdownFiles?.() ?? [];
		const idPattern = /%%\[ticktick_id::\s*([^\]]+?)\s*\]%%/gi;
		for (const file of markdownFiles) {
			try {
				const content = await vault.cachedRead(file);
				for (const match of content.matchAll(idPattern)) {
					const id = match[1].trim().toLowerCase();
					if (id && !map.has(id)) {
						map.set(id, file.path);
					}
				}
			} catch (error) {
				log.warn(`Error reading file ${file.path} while locating task:`, error);
			}
		}
		this.vaultTaskFileCache = map;
		return map;
	}

	/**
	 * Find the vault file that already contains the given TickTick task id.
	 */
	private async findTaskInVaultFiles(taskId: string): Promise<string | undefined> {
		if (!taskId) return undefined;
		const map = await this.buildVaultTaskFileCache();
		return map.get(taskId.trim().toLowerCase());
	}

	/**
	 * Extract the source vault file from the Obsidian URL the plugin adds to a
	 * task title/notes when linking is enabled. Only returns an existing file.
	 */
	private findSourceFileFromTaskLinks(task: ITask): string | undefined {
		const vault = this.app?.vault;
		if (!vault) return undefined;
		const vaultName = vault.getName?.();
		const candidates = [task.title, task.content, task.desc];
		const urlPattern = /obsidian:\/\/open\?[^)\s]*/gi;

		for (const text of candidates) {
			if (!text) continue;
			urlPattern.lastIndex = 0;
			let match: RegExpExecArray | null;
			// If a task has moved between files its title can accumulate links;
			// the last one appended is the most recent source file.
			let found: string | undefined;
			while ((match = urlPattern.exec(text)) !== null) {
				const url = match[0];
				const fileParam = /[?&]file=([^&)]+)/i.exec(url);
				if (!fileParam) continue;
				const vaultParam = /[?&]vault=([^&)]+)/i.exec(url);
				let filePath: string;
				try {
					filePath = decodeURIComponent(fileParam[1]).replace(/^\/+/, '');
					if (vaultParam) {
						const linkVaultName = decodeURIComponent(vaultParam[1]);
						if (vaultName && linkVaultName !== vaultName) continue;
					}
				} catch {
					continue;
				}
				const file = vault.getAbstractFileByPath(filePath);
				if (file instanceof TFile) {
					found = filePath;
				}
			}
			if (found) return found;
		}
		return undefined;
	}

	/**
	 * Determine what action is needed for a task
	 */
	private determineActionNeeded(
		lt: LocalTask,
		targetFile: string
	): { action: 'add' | 'move' | 'update' | 'none' } {
		const isNew = !lt.file;
		const hasChanged = lt.updatedAt > (lt.lastVaultSync || 0);
		const fileMoved = lt.file && lt.file !== targetFile;

		if (isNew) {
			return { action: 'add' };
		} else if (fileMoved) {
			return { action: 'move' };
		} else if (hasChanged) {
			return { action: 'update' };
		}

		return { action: 'none' };
	}

	/**
	 * Check if a task matches the sync filter (tag/project)
	 */
	private matchesFilter(task: ITask, syncTag?: string, syncProject?: string, andOr?: number): boolean {
		if (!syncTag && !syncProject) return true;

		const hasTag = syncTag ? (task.tags?.some(t => t.toLowerCase() === syncTag) ?? false) : false;
		const hasProject = syncProject ? task.projectId === syncProject : false;

		if (syncTag && syncProject) {
			return andOr === 1 ? (hasTag && hasProject) : (hasTag || hasProject);
		}
		return hasTag || hasProject;
	}

	/**
	 * Confirm deletions with the user
	 */
	private async confirmDeletions(
		fileGroups: Map<string, { toAdd: ITask[], toUpdate: ITask[], toDelete: ITask[], toRemoveForMove?: ITask[] }>,
		movedTaskIds: Set<string> = new Set()
	): Promise<boolean> {
		const tasksToConfirmDeletionIds: string[] = [];
		for (const group of fileGroups.values()) {
			for (const task of group.toDelete) {
				const id = (task.id || (task as { taskId?: string }).taskId) ?? '';
				if (!movedTaskIds.has(id)) {
					tasksToConfirmDeletionIds.push(id);
				}
			}
		}

		if (tasksToConfirmDeletionIds.length === 0) {
			return true;
		}

		const items = await this.plugin.fileMetadataService.getDeletionItems(tasksToConfirmDeletionIds);
		const modal = new TaskDeletionModal(
			this.app,
			items,
			t('modal.taskDeletion.reasonDeletedFromTickTick'),
			() => {}
		);
		const confirmed = await modal.showModal();

		if (!confirmed) {
			new Notice(t('task.removedFromVault'), 5000);
		}

		return confirmed;
	}

	/**
	 * Process file groups - handle deletions, updates, and additions
	 */
	private async processFileGroups(
		fileGroups: Map<string, { toAdd: ITask[], toUpdate: ITask[], toDelete: ITask[], toRemoveForMove?: ITask[] }>,
		proceedWithDeletions: boolean,
		allTasks: LocalTask[],
		dbUpdates: { localId: string, changes: Partial<LocalTask> }[]
	): Promise<void> {
		for (const [filePath, group] of fileGroups) {
			const file = this.app.vault.getAbstractFileByPath(filePath);

			// 0. Remove moved tasks' old lines regardless of deletion confirmation.
			if (group.toRemoveForMove && group.toRemoveForMove.length > 0 && file instanceof TFile) {
				await this.plugin.fileOperation?.deleteTasksFromSpecificFile(file, group.toRemoveForMove, false);
			}

			// 1. Handle Deletions
			if (proceedWithDeletions && group.toDelete.length > 0) {
				if (file instanceof TFile) {
					await this.plugin.fileOperation?.deleteTasksFromSpecificFile(file, group.toDelete, false);
				}
				for (const task of group.toDelete) {
					const lt = allTasks.find(t => t.taskId === (task.id || (task as { taskId?: string }).taskId));
					if (lt) {
						// Clear the file field (tombstone pattern)
						dbUpdates.push({ localId: lt.localId, changes: { file: "" } });
					}
				}
			}

			// 2. Handle Updates
			if (group.toUpdate.length > 0) {
				await this.plugin.fileOperation?.synchronizeToVault(filePath, group.toUpdate, true);
			}

			// 3. Handle Additions
			if (group.toAdd.length > 0) {
				await this.plugin.fileOperation?.synchronizeToVault(filePath, group.toAdd, false);
			}
		}
	}

	/**
	 * Ensure all projects with DB file mappings have their vault files.
	 * This covers projects that have no tasks yet but still need a file created.
	 */
	private async ensureProjectFilesExist(): Promise<void> {
		const allFileRecords = await db.files.toArray();
		const managedFiles = allFileRecords.filter(f => f.defaultProjectId);

		for (const fileRecord of managedFiles) {
			const file = this.app.vault.getAbstractFileByPath(fileRecord.path);
			if (file instanceof TFile) {
				continue;
			}

			log.debug(`Ensuring project file exists: ${fileRecord.path}`);
			try {
				let normalizedPath = fileRecord.path;
				if (normalizedPath.startsWith('/')) {
					normalizedPath = normalizedPath.substring(1);
				}

				const parentPath = normalizedPath.includes('/') ? normalizedPath.substring(0, normalizedPath.lastIndexOf('/')) : '';
				if (parentPath) {
					const parts = parentPath.split('/').filter(Boolean);
					let current = '';
					for (const part of parts) {
						current = current ? `${current}/${part}` : part;
						const folder = this.app.vault.getAbstractFileByPath(current);
						if (!folder) {
							await this.app.vault.createFolder(current);
						} else if (!(folder instanceof TFolder)) {
							log.error(`Path conflict: ${current} exists and is not a folder`);
							return;
						}
					}
				}

				const whoAdded = `${this.plugin.manifest.name} -- ${this.plugin.manifest.version}`;
				await this.app.vault.create(normalizedPath, `== Added by ${whoAdded} == `);
			} catch (error) {
				if ((error as Error).message?.includes('File already exists')) {
					log.debug(`File already exists: ${fileRecord.path}`);
				} else {
					log.error(`Error creating project file ${fileRecord.path}:`, error);
				}
			}
		}
	}
}
