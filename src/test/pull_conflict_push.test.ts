import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { pullFromTickTick } from '@/sync/pull';
import { db } from '@/db/dexie';
import type { LocalTask, SyncMeta } from '@/db/schema';
import type { ITask } from '@/api/types/Task';

vi.mock('@/db/dexie', () => ({
	db: {
		tasks: {
			where: vi.fn(),
			bulkPut: vi.fn(),
			put: vi.fn(),
		},
		meta: {
			update: vi.fn(),
		},
	},
}));

vi.mock('@/sync/journal', () => ({
	logSyncEvent: vi.fn(),
}));

vi.mock('@/utils/logger', () => ({
	default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const mockUpdateSettings = vi.fn();
vi.mock('@/settings', () => ({
	updateSettings: (...args: unknown[]) => mockUpdateSettings(...args),
}));

const mockSaveSettings = vi.fn().mockResolvedValue(undefined);

function makeLocalTask(overrides: Partial<LocalTask> = {}): LocalTask {
	return {
		localId: 'tt:task-1',
		taskId: 'task-1',
		task: {
			id: 'task-1',
			projectId: 'proj-1',
			title: 'Local version',
			modifiedTime: '2025-12-31T00:00:00.000Z',
			lineHash: 'local-hash',
		} as ITask,
		updatedAt: new Date('2026-01-02T00:00:00.000Z').getTime(),
		file: 'TODO.md',
		source: 'obsidian',
		lastModifiedByDeviceId: 'other-device',
		...overrides,
	};
}

function makeRemoteTask(overrides: Record<string, unknown> = {}) {
	return {
		id: 'task-1',
		projectId: 'proj-1',
		title: 'Remote version',
		modifiedTime: '2026-01-01T00:00:00.000Z',
		deleted: 0,
		...overrides,
	};
}

const meta: SyncMeta = {
	deviceId: 'this-device',
	lastFullSync: 0,
	lastDeltaSync: 0,
	schemaVersion: 2,
	devices: [],
};

function makeUpdateTaskResult(localTask: LocalTask) {
	return {
		...localTask.task,
		title: 'Local version',
		modifiedTime: '2026-01-03T00:00:00.000Z',
	};
}

function setupWhere(localTasks: LocalTask[]) {
	(db.tasks.where as unknown as Mock).mockReturnValue({
		anyOf: vi.fn(() => ({
			toArray: vi.fn().mockResolvedValue(localTasks),
		})),
	});
}

describe('pullFromTickTick local-wins conflict handling', () => {
	const api = {
		getUpdatedTasks: vi.fn(),
		updateTask: vi.fn(),
		deleteTask: vi.fn(),
		checkpoint: 9999,
		plugin: {
			dateMan: { addDateHolderToTask: vi.fn() },
			saveSettings: mockSaveSettings,
		},
	};

	beforeEach(() => {
		vi.clearAllMocks();
		api.getUpdatedTasks.mockResolvedValue({ update: [makeRemoteTask()], delete: [] });
		api.plugin.saveSettings = mockSaveSettings;
	});

	it('pushes the local winner back to TickTick and advances the checkpoint on success', async () => {
		const local = makeLocalTask();
		const serverTask = makeUpdateTaskResult(local);
		api.updateTask.mockResolvedValue(serverTask);
		setupWhere([local]);

		await pullFromTickTick(api as never, meta, false);

		expect(api.updateTask).toHaveBeenCalledWith(local.task);
		expect(db.tasks.put).toHaveBeenCalledWith(expect.objectContaining({
			localId: local.localId,
			task: serverTask,
			updatedAt: new Date(serverTask.modifiedTime).getTime(),
			lastModifiedByDeviceId: 'this-device',
			file: 'TODO.md',
		}));
		expect(db.meta.update).toHaveBeenCalledWith('sync', { lastDeltaSync: 9999 });
		expect(mockUpdateSettings).toHaveBeenCalledWith({ checkPoint: 9999 });
		expect(mockSaveSettings).toHaveBeenCalled();
	});

	it('does not advance the checkpoint when pushing the local winner fails', async () => {
		const local = makeLocalTask();
		api.updateTask.mockRejectedValue(new Error('network down'));
		setupWhere([local]);

		await pullFromTickTick(api as never, meta, false);

		expect(db.tasks.bulkPut).toHaveBeenCalled();
		expect(api.updateTask).toHaveBeenCalledWith(local.task);
		expect(db.meta.update).not.toHaveBeenCalled();
		expect(mockUpdateSettings).not.toHaveBeenCalled();
		expect(mockSaveSettings).not.toHaveBeenCalled();
	});

	it('pushes a newer local deletion when local wins the conflict', async () => {
		const local = makeLocalTask({ deleted: true, file: '' });
		api.deleteTask.mockResolvedValue({});
		setupWhere([local]);

		await pullFromTickTick(api as never, meta, false);

		expect(api.deleteTask).toHaveBeenCalledWith('task-1', 'proj-1');
		expect(db.tasks.put).toHaveBeenCalledWith(expect.objectContaining({
			localId: local.localId,
			deleted: true,
			lastModifiedByDeviceId: 'this-device',
		}));
		expect(db.meta.update).toHaveBeenCalledWith('sync', { lastDeltaSync: 9999 });
	});
});
