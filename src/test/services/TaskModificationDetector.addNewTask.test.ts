/**
 * Regression tests for creating a local task in a non-project file.
 *
 * The task must be written back to the file it was created in and its
 * file mapping must be saved to the database before any secondary TickTick
 * call (parent update, closing a completed task) can fail. Otherwise the next
 * pull treats the remote task as new and writes a copy into the project's
 * default file (e.g. Inbox.md).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Editor } from 'obsidian';
import type { ITask } from '@/api/types/Task';
import { TaskModificationDetector } from '@/services/TaskModificationDetector';
import type { NewFileMap } from '@/services/NewFileMap';

vi.mock('obsidian', () => ({
	App: vi.fn(),
	AbstractInputSuggest: class {},
	MarkdownView: vi.fn(),
	Modal: vi.fn(),
	Notice: vi.fn(),
	Plugin: vi.fn(),
	PluginSettingTab: vi.fn(),
	TFile: vi.fn(),
	TFolder: vi.fn(),
	getLanguage: vi.fn(() => 'en'),
}));

vi.mock('@/settings', () => ({
	getSettings: vi.fn(() => ({
		noteDelimiter: '',
		debugMode: false,
	})),
	updateSettings: vi.fn(),
	getDefaultFolder: vi.fn(() => ''),
}));

vi.mock('@/utils/logger', () => ({
	default: {
		debug: vi.fn(),
		warn: vi.fn(),
		error: vi.fn(),
		info: vi.fn(),
		trace: vi.fn(),
	},
}));

vi.mock('@/services/FolderSyncService', () => ({
	FolderSyncService: class {},
}));

const SOURCE_PATH = '1.Project/0Record/26迈成/2026-W52.md';
const LINE = '- [ ] 新建任务 #ticktick';
const DECORATED_LINE = `- [ ] 新建任务 #ticktick %%[ticktick_id:: task-new-id]%%`;

function makeCurrentTask(overrides: Partial<ITask> = {}): ITask {
	return {
		id: '',
		projectId: 'default-project-id',
		title: '新建任务',
		status: 0,
		parentId: '',
		items: [],
		tags: ['ticktick'],
		...overrides,
	} as ITask;
}

function makeNewTask(overrides: Partial<ITask> = {}): ITask {
	return {
		id: 'task-new-id',
		projectId: 'default-project-id',
		title: '新建任务',
		status: 0,
		...overrides,
	} as ITask;
}

function setup(options: {
	currentTask?: ITask;
	newTask?: ITask;
	getTaskRecord?: () => unknown;
} = {}) {
	const events: string[] = [];
	const currentTask = options.currentTask ?? makeCurrentTask();
	const newTask = options.newTask ?? makeNewTask();

	const editor = {
		replaceRange: vi.fn(() => { events.push('replace'); }),
		getLine: vi.fn(() => LINE),
	} as unknown as Editor;
	const cursor = { line: 0, ch: 0 };

	const upsertTask = vi.fn(async (_task: ITask, filepath?: string) => {
		events.push(`upsert:${filepath ?? ''}`);
	});
	const createTask = vi.fn(async (): Promise<ITask | null> => newTask);
	const updateTask = vi.fn(async (task: ITask) => task);
	const closeRemoteTask = vi.fn(async () => true);

	const defaultRecord = { task: DECORATED_LINE, taskLines: [] };
	const getTaskRecord = vi.fn(options.getTaskRecord ?? (() => defaultRecord));
	const replaceLines = vi.fn();

	const fileMap = {
		getFilePath: () => SOURCE_PATH,
		getTaskRecordByLine: vi.fn(async () => ({ taskLines: [] })),
		replaceLines,
		getTaskRecord,
	} as unknown as NewFileMap;

	const taskParser = {
		hasTickTickId: vi.fn(() => false),
		hasTickTickTag: vi.fn(() => true),
		convertLineToTask: vi.fn(async () => currentTask),
		getNumTabs: vi.fn(() => 0),
		convertTaskToLine: vi.fn(async () => DECORATED_LINE),
		getNoteString: vi.fn(() => ''),
		getLineHash: vi.fn(async () => 'line-hash'),
		addChildToParent: vi.fn(),
	};

	const closeTask = vi.fn(async () => {});
	const taskRepository = {
		upsertTask,
		loadTaskById: vi.fn(async () => makeCurrentTask({ id: 'parent-id' })),
		closeTask,
	};

	const plugin = {
		taskParser,
		tickTickRestAPI: {
			createTask,
			updateTask,
			CloseTask: closeRemoteTask,
		},
		taskRepository,
		saveSettings: vi.fn(async () => {}),
	};

	const detector = new TaskModificationDetector({} as never, plugin as never, undefined);

	return {
		detector,
		editor,
		cursor,
		fileMap,
		events,
		newTask,
		createTask,
		updateTask,
		closeRemoteTask,
		upsertTask,
		closeTask,
		getTaskRecord,
		replaceLines,
	};
}

async function addTask(env: ReturnType<typeof setup>) {
	await env.detector.addNewTask(LINE, 0, env.editor, env.cursor, env.fileMap);
}

describe('TaskModificationDetector.addNewTask', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('writes the id into the original file and saves the file mapping before a failing parent update', async () => {
		const env = setup({ currentTask: makeCurrentTask({ parentId: 'parent-id' }) });
		env.updateTask.mockImplementation(async () => {
			env.events.push('parent-update');
			throw new Error('parent update failed');
		});

		await addTask(env);

		expect(env.editor.replaceRange).toHaveBeenCalledWith(
			DECORATED_LINE,
			{ line: 0, ch: 0 },
			{ line: 0, ch: LINE.length }
		);
		expect(env.upsertTask).toHaveBeenCalledTimes(1);
		expect(env.upsertTask).toHaveBeenCalledWith(env.newTask, SOURCE_PATH);
		const replaceIndex = env.events.indexOf('replace');
		const upsertIndex = env.events.indexOf(`upsert:${SOURCE_PATH}`);
		const parentIndex = env.events.indexOf('parent-update');
		expect(replaceIndex).toBeGreaterThanOrEqual(0);
		expect(upsertIndex).toBeGreaterThan(replaceIndex);
		expect(parentIndex).toBeGreaterThan(upsertIndex);
	});

	it('saves the file mapping even when closing a completed new task fails', async () => {
		const env = setup({ currentTask: makeCurrentTask({ status: 2 }) });
		env.closeRemoteTask.mockRejectedValue(new Error('close failed'));

		await addTask(env);

		expect(env.upsertTask).toHaveBeenCalledTimes(1);
		expect(env.upsertTask).toHaveBeenCalledWith(env.newTask, SOURCE_PATH);
		expect(env.closeTask).not.toHaveBeenCalled();
	});

	it('saves the file mapping even when the file map cannot provide the new task record', async () => {
		const env = setup({
			getTaskRecord: () => { throw new Error('stale file map'); },
		});

		await addTask(env);

		expect(env.replaceLines).toHaveBeenCalledWith(0, 1, DECORATED_LINE);
		expect(env.upsertTask).toHaveBeenCalledTimes(1);
		expect(env.upsertTask).toHaveBeenCalledWith(env.newTask, SOURCE_PATH);
	});

	it('does nothing when TickTick rejects task creation', async () => {
		const env = setup();
		env.createTask.mockResolvedValue(null);

		await addTask(env);

		expect(env.editor.replaceRange).not.toHaveBeenCalled();
		expect(env.upsertTask).not.toHaveBeenCalled();
	});
});
