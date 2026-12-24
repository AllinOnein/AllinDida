import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { App, TFile } from 'obsidian';
import { VaultSyncCoordinator } from '@/services/VaultSyncCoordinator';
import type TickTickSync from '@/main';
import type { LocalTask } from '@/db/schema';
import type { ITask } from '@/api/types/Task';
import { db } from '@/db/dexie';

// Mock Obsidian dependencies
vi.mock('obsidian', () => ({
	App: vi.fn(),
	AbstractInputSuggest: class AbstractInputSuggest {
		constructor() {}
	},
	Modal: vi.fn(),
	Notice: vi.fn(),
	Plugin: vi.fn(),
	PluginSettingTab: vi.fn(),
	TFile: vi.fn(),
	TFolder: vi.fn(),
	MarkdownView: vi.fn(),
}));

vi.mock('@/db/dexie', () => ({
	db: {
		tasks: {
			where: vi.fn(),
			toArray: vi.fn(),
			update: vi.fn(),
		},
		files: {
			toArray: vi.fn().mockResolvedValue([]),
		},
		projects: {
			get: vi.fn(),
		},
		meta: {
			update: vi.fn(),
		},
		transaction: vi.fn((_mode: string, _table: string, callback: () => void) => callback()),
	},
}));

vi.mock('@/settings', () => ({
	getSettings: vi.fn(() => ({
		SyncTag: undefined,
		SyncProject: undefined,
		tagAndOr: 0,
		defaultProjectId: 'default-project-id',
		keepProjectFolders: false,
	})),
}));

vi.mock('@/modals/TaskDeletionModal', () => ({
	TaskDeletionModal: vi.fn(function () {
		return { showModal: vi.fn().mockResolvedValue(true) };
	}),
}));

vi.mock('@/utils/logger', () => ({
	default: {
		debug: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		info: vi.fn(),
	},
}));

function makeLocalTask(overrides: Partial<LocalTask> = {}): LocalTask {
	return {
		localId: 'local-1',
		taskId: 'task-1',
		task: { id: 'task-1', projectId: 'proj-1' } as ITask,
		updatedAt: 1000,
		file: '',
		source: 'obsidian',
		...overrides,
	};
}

describe('VaultSyncCoordinator', () => {
	let coordinator: VaultSyncCoordinator;

	beforeEach(() => {
		vi.clearAllMocks();
		coordinator = new VaultSyncCoordinator(
			{} as unknown,
			{} as unknown,
			undefined
		);
	});

	describe('determineActionNeeded', () => {
		let fn: (...args: unknown[]) => { action: string };

		beforeEach(() => {
			fn = (coordinator as unknown as { determineActionNeeded(...args: unknown[]): { action: string } }).determineActionNeeded.bind(coordinator);
		});

		it('should return add for a task with no file', () => {
			const lt = makeLocalTask({ file: '' });
			const result = fn(lt, 'Projects/New.md');
			expect(result).toEqual({ action: 'add' });
		});

		it('should return move when targetFile differs from lt.file', () => {
			const lt = makeLocalTask({
				file: 'Projects/Old.md',
				updatedAt: 1000,
				lastVaultSync: 1000,
			});
			const result = fn(lt, 'Projects/New.md');
			expect(result).toEqual({ action: 'move' });
		});

		it('should return update when file is same but content changed', () => {
			const lt = makeLocalTask({
				file: 'Projects/Same.md',
				updatedAt: 2000,
				lastVaultSync: 1000,
			});
			const result = fn(lt, 'Projects/Same.md');
			expect(result).toEqual({ action: 'update' });
		});

		it('should return none when nothing changed', () => {
			const lt = makeLocalTask({
				file: 'Projects/Same.md',
				updatedAt: 1000,
				lastVaultSync: 1000,
			});
			const result = fn(lt, 'Projects/Same.md');
			expect(result).toEqual({ action: 'none' });
		});

		it('should treat undefined lastVaultSync as changed', () => {
			const lt = makeLocalTask({
				file: 'Projects/Same.md',
				updatedAt: 1000,
				lastVaultSync: undefined,
			});
			const result = fn(lt, 'Projects/Same.md');
			expect(result).toEqual({ action: 'update' });
		});

		it('should prefer move over update when both changed and file moved', () => {
			const lt = makeLocalTask({
				file: 'Projects/Old.md',
				updatedAt: 2000,
				lastVaultSync: 1000,
			});
			const result = fn(lt, 'Projects/New.md');
			expect(result).toEqual({ action: 'move' });
		});
	});

	describe('matchesFilter', () => {
		let fn: (...args: unknown[]) => boolean;

		beforeEach(() => {
			fn = (coordinator as unknown as { matchesFilter(...args: unknown[]): boolean }).matchesFilter.bind(coordinator);
		});

		it('should return true when no filter is set', () => {
			const task = { id: 't1', projectId: 'p1', tags: ['work'] } as ITask;
			expect(fn(task, undefined, undefined, 0)).toBe(true);
		});

		it('should return true when task matches syncTag', () => {
			const task = { id: 't1', projectId: 'p1', tags: ['work'] } as ITask;
			expect(fn(task, 'work', undefined, 0)).toBe(true);
		});

		it('should return false when task does not match syncTag', () => {
			const task = { id: 't1', projectId: 'p1', tags: ['personal'] } as ITask;
			expect(fn(task, 'work', undefined, 0)).toBe(false);
		});

		it('should return true when task matches syncProject', () => {
			const task = { id: 't1', projectId: 'p1', tags: [] } as ITask;
			expect(fn(task, undefined, 'p1', 0)).toBe(true);
		});

		it('should return false when task does not match syncProject', () => {
			const task = { id: 't1', projectId: 'p2', tags: [] } as ITask;
			expect(fn(task, undefined, 'p1', 0)).toBe(false);
		});

		it('should return true with AND filter when both match', () => {
			const task = { id: 't1', projectId: 'p1', tags: ['work'] } as ITask;
			expect(fn(task, 'work', 'p1', 1)).toBe(true);
		});

		it('should return false with AND filter when only one matches', () => {
			const task = { id: 't1', projectId: 'p1', tags: ['personal'] } as ITask;
			expect(fn(task, 'work', 'p1', 1)).toBe(false);
		});

		it('should return true with OR filter when one matches', () => {
			const task = { id: 't1', projectId: 'p1', tags: ['personal'] } as ITask;
			expect(fn(task, 'work', 'p1', 0)).toBe(true);
		});

		it('should return false with OR filter when neither matches', () => {
			const task = { id: 't1', projectId: 'p2', tags: ['personal'] } as ITask;
			expect(fn(task, 'work', 'p1', 0)).toBe(false);
		});
	});

	describe('confirmDeletions', () => {
		const coordinatorPrivates = (): {
			confirmDeletions(fileGroups: Map<string, unknown>, movedTaskIds?: Set<string>): Promise<boolean>;
			plugin: { fileMetadataService: { getDeletionItems: Mock } };
		} => coordinator as unknown as {
			confirmDeletions(fileGroups: Map<string, unknown>, movedTaskIds?: Set<string>): Promise<boolean>;
			plugin: { fileMetadataService: { getDeletionItems: Mock } };
		};

		it('should exclude moved task IDs from confirmation', async () => {
			const movedTask = { id: 'moved-1' } as ITask;
			const deletedTask = { id: 'deleted-1' } as ITask;

			const fileGroups = new Map();
			fileGroups.set('OldFile.md', {
				toAdd: [],
				toUpdate: [],
				toDelete: [movedTask, deletedTask],
				toRemoveForMove: [],
			});

			const movedTaskIds = new Set(['moved-1']);

			coordinatorPrivates().plugin = {
				fileMetadataService: {
					getDeletionItems: vi.fn().mockResolvedValue([
						{ title: 'Deleted task', filePath: 'OldFile.md' },
					]),
				},
			};

			const result = await coordinatorPrivates().confirmDeletions(fileGroups as Map<string, unknown>, movedTaskIds);

			expect(result).toBe(true);

			// Verify only the deleted task (not the moved one) was passed to getDeletionItems
			const getDeletionItems = coordinatorPrivates().plugin.fileMetadataService.getDeletionItems;
			expect(getDeletionItems).toHaveBeenCalledWith(['deleted-1']);
		});

		it('should skip modal when all toDelete are moved tasks', async () => {
			const movedTask = { id: 'moved-1' } as ITask;

			const fileGroups = new Map();
			fileGroups.set('OldFile.md', {
				toAdd: [],
				toUpdate: [],
				toDelete: [movedTask],
				toRemoveForMove: [],
			});

			const movedTaskIds = new Set(['moved-1']);

			coordinatorPrivates().plugin = {
				fileMetadataService: {
					getDeletionItems: vi.fn(),
				},
			};

			const result = await coordinatorPrivates().confirmDeletions(fileGroups as Map<string, unknown>, movedTaskIds);

			// Should return true immediately without calling getDeletionItems
			expect(result).toBe(true);
			expect(coordinatorPrivates().plugin.fileMetadataService.getDeletionItems).not.toHaveBeenCalled();
		});

		it('should treat missing movedTaskIds as empty set', async () => {
			const deletedTask = { id: 'deleted-1' } as ITask;

			const fileGroups = new Map<string, unknown>();
			fileGroups.set('File.md', {
				toAdd: [],
				toUpdate: [],
				toDelete: [deletedTask],
				toRemoveForMove: [],
			});

			coordinatorPrivates().plugin = {
				fileMetadataService: {
					getDeletionItems: vi.fn().mockResolvedValue([
						{ title: 'Deleted task', filePath: 'File.md' },
					]),
				},
			};

			const result = await coordinatorPrivates().confirmDeletions(fileGroups);

			expect(result).toBe(true);
			expect(coordinatorPrivates().plugin.fileMetadataService.getDeletionItems).toHaveBeenCalledWith(['deleted-1']);
		});
	});

	describe('processFileGroups', () => {
		it('removes moved task lines from the old file without touching deletions', async () => {
			const file = Object.create(TFile.prototype);
			const movedTask = { id: 'moved-1' } as ITask;
			const deleteTasksFromSpecificFile = vi.fn();
			const synchronizeToVault = vi.fn();
			const privates = coordinator as unknown as {
				app: { vault: { getAbstractFileByPath: (path: string) => unknown } };
				plugin: { fileOperation: { deleteTasksFromSpecificFile: Mock; synchronizeToVault: Mock } };
				processFileGroups(
					groups: Map<string, unknown>,
					proceedWithDeletions: boolean,
					allTasks: LocalTask[],
					dbUpdates: unknown[]
				): Promise<void>;
			};
			privates.app = { vault: { getAbstractFileByPath: () => file } };
			privates.plugin = {
				fileOperation: { deleteTasksFromSpecificFile, synchronizeToVault },
			};

			const fileGroups = new Map<string, unknown>([
				['Old.md', {
					toAdd: [],
					toUpdate: [],
					toDelete: [],
					toRemoveForMove: [movedTask],
				}],
			]);

			await privates.processFileGroups(fileGroups, false, [], []);

			expect(deleteTasksFromSpecificFile).toHaveBeenCalledWith(file, [movedTask], false);
			expect(synchronizeToVault).not.toHaveBeenCalled();
		});
	});

	describe('syncVaultWithDatabase - keeping newly created tasks in their source file', () => {
		const SOURCE = '1.Project/0Record/26迈成/2026-W52.md';
		const INBOX = '2.修身/Tasks/Inbox.md';
		const TASK_ID = '64b7f0a1c2d3e4f5a6b7c8d9';
		const DEFAULT_PROJECT = 'default-project-id';

		const dbMock = db as unknown as {
			tasks: { toArray: Mock; update: Mock };
			files: { toArray: Mock };
			projects: { get: Mock };
		};

		function makeTFile(path: string): TFile {
			const file = Object.create(TFile.prototype) as TFile;
			Object.defineProperty(file, 'path', { value: path, writable: true });
			return file;
		}

		function makeTask(overrides: Partial<ITask> = {}): ITask {
			return {
				id: TASK_ID,
				projectId: DEFAULT_PROJECT,
				title: '新建任务',
				...overrides,
			} as ITask;
		}

		function setup(options: {
			contents?: Record<string, string>;
			files?: Array<{ path: string; defaultProjectId?: string }>;
			task: ITask;
			fileName?: string;
			updatedAt?: number;
			lastVaultSync?: number;
		}) {
			const sourceFile = makeTFile(SOURCE);
			const inboxFile = makeTFile(INBOX);
			const contents = new Map<string, string>([
				[SOURCE, options.contents?.[SOURCE] ?? `- [ ] 新建任务 #ticktick %%[ticktick_id:: ${TASK_ID}]%%`],
				[INBOX, options.contents?.[INBOX] ?? ''],
			]);
			const vault = {
				getMarkdownFiles: vi.fn(() => [sourceFile, inboxFile]),
				cachedRead: vi.fn(async (file: TFile) => contents.get(file.path) ?? ''),
				getAbstractFileByPath: vi.fn((path: string) => {
					if (path === SOURCE) return sourceFile;
					if (path === INBOX) return inboxFile;
					return null;
				}),
				getName: vi.fn(() => 'TestVault'),
			};
			const app = { vault } as unknown as App;

			const synchronizeToVault = vi.fn(async () => true);
			const deleteTasksFromSpecificFile = vi.fn(async () => []);
			const getFilepathForProjectId = vi.fn(async (projectId: string) =>
				projectId === DEFAULT_PROJECT ? INBOX : undefined
			);
			const plugin = {
				fileOperation: { synchronizeToVault, deleteTasksFromSpecificFile },
				fileMetadataService: {
					getFilepathForProjectId,
					getDeletionItems: vi.fn(async () => []),
				},
				manifest: { name: 'AllinDida', version: '2.1.1' },
			} as unknown as TickTickSync;

			const localTask = makeLocalTask({
				localId: `tt:${TASK_ID}`,
				taskId: TASK_ID,
				task: options.task,
				file: options.fileName ?? '',
				updatedAt: options.updatedAt ?? 2000,
				lastVaultSync: options.lastVaultSync,
			});

			dbMock.tasks.toArray.mockResolvedValue([localTask]);
			dbMock.tasks.update.mockResolvedValue(1);
			dbMock.files.toArray.mockResolvedValue(options.files ?? [
				{ path: SOURCE },
				{ path: INBOX, defaultProjectId: DEFAULT_PROJECT },
			]);

			return {
				coordinator: new VaultSyncCoordinator(app, plugin, undefined),
				synchronizeToVault,
				getFilepathForProjectId,
				dbMock,
			};
		}

		it('does not copy a task created in another file into Inbox.md when TickTick updates arrive', async () => {
			const task = makeTask();
			const { coordinator: c, synchronizeToVault } = setup({
				task,
				fileName: SOURCE,
				updatedAt: 3000,
				lastVaultSync: 1000,
			});

			await c.syncVaultWithDatabase();

			expect(synchronizeToVault).toHaveBeenCalledWith(SOURCE, [task], true);
			expect(synchronizeToVault).not.toHaveBeenCalledWith(INBOX, expect.anything(), expect.anything());
		});

		it('finds a task id in a project-associated vault file instead of writing it to Inbox.md', async () => {
			const task = makeTask();
			const { coordinator: c, synchronizeToVault, getFilepathForProjectId } = setup({
				task,
				fileName: '',
				files: [
					{ path: SOURCE, defaultProjectId: 'project-26' },
					{ path: INBOX, defaultProjectId: DEFAULT_PROJECT },
				],
			});

			await c.syncVaultWithDatabase();

			expect(synchronizeToVault).toHaveBeenCalledWith(SOURCE, [task], false);
			expect(synchronizeToVault).not.toHaveBeenCalledWith(INBOX, expect.anything(), expect.anything());
			expect(getFilepathForProjectId).not.toHaveBeenCalledWith(DEFAULT_PROJECT);
		});

		it('uses the Obsidian source link when the task id has not reached disk yet', async () => {
			const linkUrl = encodeURI(`obsidian://open?vault=TestVault&file=${SOURCE}`);
			const task = makeTask({ title: `新建任务 [${SOURCE}](${linkUrl})` });
			const { coordinator: c, synchronizeToVault } = setup({
				task,
				fileName: '',
				contents: { [SOURCE]: '- [ ] 新建任务 #ticktick' },
			});

			await c.syncVaultWithDatabase();

			expect(synchronizeToVault).toHaveBeenCalledWith(SOURCE, [task], false);
			expect(synchronizeToVault).not.toHaveBeenCalledWith(INBOX, expect.anything(), expect.anything());
		});

		it('falls back to the project file when the task is not present anywhere in the vault', async () => {
			const task = makeTask();
			const { coordinator: c, synchronizeToVault } = setup({
				task,
				fileName: '',
				contents: { [SOURCE]: '' },
			});

			await c.syncVaultWithDatabase();

			expect(synchronizeToVault).toHaveBeenCalledWith(INBOX, [task], false);
		});

		it('ignores an Obsidian link pointing at a different vault', async () => {
			const linkUrl = encodeURI(`obsidian://open?vault=OtherVault&file=${SOURCE}`);
			const task = makeTask({ title: `新建任务 [${SOURCE}](${linkUrl})` });
			const { coordinator: c, synchronizeToVault } = setup({
				task,
				fileName: '',
				contents: { [SOURCE]: '' },
			});

			await c.syncVaultWithDatabase();

			expect(synchronizeToVault).toHaveBeenCalledWith(INBOX, [task], false);
		});
	});
});
