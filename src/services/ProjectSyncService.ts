import { App, Notice, TFile, TFolder } from 'obsidian';
import type TickTickSync from '@/main';
import type { IProject } from '@/api/types/Project';
import type { FolderSyncService } from '@/services/FolderSyncService';
import { FoundDuplicateListsModal } from '@/modals/FoundDuplicateListsModal';
import { getDefaultFolder, getSettings } from '@/settings';
import log from '@/utils/logger';
import { db } from '@/db/dexie';
import { getAllProjects } from '@/db/projects';
import { upsertFile, getAllFiles } from '@/db/files';
import { t } from '@/i18n';

export class ProjectSyncService {
	app: App;
	plugin: TickTickSync;
	folderSyncService?: FolderSyncService;

	constructor(app: App, plugin: TickTickSync) {
		this.app = app;
		this.plugin = plugin;
	}

	setFolderSyncService(service: FolderSyncService): void {
		this.folderSyncService = service;
	}

	async saveProjectsToCache(projects: IProject[]): Promise<boolean> {
		try {
			const inboxProject = {
				id: getSettings().inboxID,
				name: getSettings().inboxName
			} as IProject;
			const allProjects = [...projects, inboxProject];

			const duplicates = allProjects.reduce((acc, obj, index, arr) => {
				const duplicateIndex = arr.findIndex(item => item.name === obj.name && item.id !== obj.id);
				if (duplicateIndex !== -1 && !acc.includes(obj)) {
					acc.push(obj);
				}
				return acc;
			}, [] as IProject[]);
			const sortedDuplicates = duplicates.sort((a, b) => a.name.localeCompare(b.name));
			if (sortedDuplicates.length > 0) {
				const dupList = sortedDuplicates.map(thing => `${thing.id} ${thing.name}`);
				log.debug('Found duplicate lists: ', dupList);
				await this.showFoundDuplicatesModal(this.app, this.plugin, sortedDuplicates);
				return false;
			}

			for (const project of allProjects) {
				await this.checkProjectRename(project.id, project.name, project)
			}

			const localProjects = allProjects.map(p => ({ id: p.id, project: p }));
			await db.projects.bulkPut(localProjects);

			return true;
		} catch (error) {
			log.error('Error on save projects: ', error);
			new Notice(t('project.saveError', { message: error instanceof Error ? error.message : String(error) }));
		}
		return false;
	}

	private async ensureFolderExists(folderPath: string): Promise<void> {
		const parts = folderPath.split('/').filter(Boolean);
		let current = '';
		for (const part of parts) {
			current = current ? `${current}/${part}` : part;
			const existing = this.app.vault.getAbstractFileByPath(current);
			if (!existing) {
				log.debug(`Creating folder: ${current}`);
				try {
					await this.app.vault.createFolder(current);
				} catch (error) {
					if (!(error as Error).message?.includes('Folder already exists')) {
						throw error;
					}
				}
			} else if (!(existing instanceof TFolder)) {
				throw new Error(`Path conflict: ${current} exists and is not a folder`);
			}
		}
	}

	async checkProjectRename(ttProjectId: string, ttProjectName: string, ttProject?: IProject): Promise<void> {
		const projects = await getAllProjects();

		const project = projects.find(p => p.id === ttProjectId);
		// A project needs a file mapping whether it is brand new to us or was
		// cached before we ever managed to map it to a file (first run: the
		// projects cache is populated in the same pass, so nothing ever looks
		// "new" again and the mapping would never be created).
		const mappedPath = await this.plugin.fileMetadataService.getFilepathForProjectId(ttProjectId);
		if (!mappedPath) {
			let newFilePath: string;
			const folder = getDefaultFolder();
			const sanitize = (name: string): string =>
				name.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
			const safeProjectName = sanitize(ttProjectName);

			if (getSettings().keepProjectFolders && ttProject?.groupId) {
				const group = await db.projectGroups.get(ttProject.groupId);
				const groupName = group?.group?.name;
				if (groupName && groupName.trim().length > 0) {
					const safeGroupName = sanitize(groupName);
					const base = (folder ? folder + "/" : "");
					newFilePath = `${base}${safeGroupName}/${safeProjectName}.md`;
				} else {
					newFilePath = (folder ? folder + "/" : "") + safeProjectName + '.md';
				}
			} else {
				newFilePath = (folder ? folder + "/" : "") + safeProjectName + '.md';
			}

			const vaultFile = this.app?.vault?.getAbstractFileByPath ? this.app.vault.getAbstractFileByPath(newFilePath) : undefined;

			log.debug(`Unmapped project: ${ttProjectName} (${ttProjectId}). Creating file entry: ${newFilePath}`);
			await upsertFile(newFilePath, ttProjectId);

			// Create the vault file if it doesn't exist yet
			if (!(vaultFile instanceof TFile)) {
				try {
					let normalizedPath = newFilePath;
					if (normalizedPath.startsWith('/')) {
						normalizedPath = normalizedPath.substring(1);
					}

					const parentPath = normalizedPath.includes('/') ? normalizedPath.substring(0, normalizedPath.lastIndexOf('/')) : '';
					if (parentPath) {
						await this.ensureFolderExists(parentPath);
					}

					const whoAdded = `${this.plugin.manifest.name} -- ${this.plugin.manifest.version}`;
					log.debug(`Creating vault file: ${normalizedPath}`);
					await this.app.vault.create(normalizedPath, `== Added by ${whoAdded} == `);
				} catch (error) {
					if ((error as Error).message?.includes('File already exists')) {
						log.debug(`File already exists: ${newFilePath}`);
					} else {
						log.error(`Error creating vault file ${newFilePath}:`, error);
					}
				}
			}

			return;
		}
		if (project && (project.name !== ttProjectName || (ttProject && project.groupId !== ttProject.groupId))) {
			log.debug(`Project changed from ${project?.name} to ${ttProjectName}`)

			const files = await getAllFiles();
			const currentFile = files.find(f => f.defaultProjectId === ttProjectId);

			let currentFilePath;

			if (!currentFile) {
				log.debug(`No file found for project ${ttProjectId}`);
				currentFilePath = await this.plugin.fileMetadataService.getFilepathForProjectId(ttProjectId);
				log.debug(`currentFilePath: ${currentFilePath}`);
				if (!currentFilePath) {
					log.debug(`No file found for project ${ttProjectId} and no default file found`);
					return
				}
			} else {
				currentFilePath = currentFile.path;
			}

			let newFilePath: string;
			if (this.folderSyncService) {
				newFilePath = await this.folderSyncService.getFilePathForProject(ttProjectId, ttProjectName, ttProject?.groupId);
			} else {
				const folder = getDefaultFolder();
				const safeProjectName = ttProjectName.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim();
				newFilePath = (folder ? folder + "/" : "") + safeProjectName + '.md';
			}

			log.debug(`Renaming project file from ${currentFilePath} to ${newFilePath}`);

			if (currentFilePath !== newFilePath) {
				const vaultFile = this.app.vault.getAbstractFileByPath(currentFilePath);
				if (vaultFile && vaultFile instanceof TFile) {
					log.debug(`Renaming ${currentFilePath} to ${newFilePath}`);
					const targetFolder = newFilePath.includes('/')
						? newFilePath.substring(0, newFilePath.lastIndexOf('/'))
						: '';
					if (targetFolder) {
						if (this.folderSyncService) {
							await this.folderSyncService.ensureFolderExists(targetFolder);
						} else {
							await this.ensureFolderExists(targetFolder);
						}
					}
					await this.app.vault.rename(vaultFile, newFilePath);
					log.debug(`Updating file path in database from ${currentFilePath} to ${newFilePath}`);
					await this.plugin.fileMetadataService.updateFilePath(currentFilePath, newFilePath);
				} else {
					log.warn(`File ${currentFilePath} not found in vault, updating database only`);
					await this.plugin.fileMetadataService.updateFilePath(currentFilePath, newFilePath);
				}
			}
		}
	}

	private async showFoundDuplicatesModal(app: App, plugin: TickTickSync, projects: IProject[]) {
		const myModal = new FoundDuplicateListsModal(app, plugin, projects, () => {});
		return await myModal.showModal();
	}
}
