import { describe, expect, it, vi } from 'vitest';
import type { App } from 'obsidian';

vi.mock('obsidian', () => {
	class MockModal {
		app: App;
		titleEl = { setText: vi.fn(), empty: vi.fn() };
		contentEl = { createEl: vi.fn(), empty: vi.fn() };

		constructor(app: App) {
			this.app = app;
		}

		open() {
			this.onOpen();
		}

		close() {
			this.onClose();
		}

		onOpen() {}
		onClose() {}
	}

	return {
		App: vi.fn(),
		Modal: MockModal,
		Notice: vi.fn(),
		Platform: {},
		Setting: vi.fn(),
		TFile: class {},
	};
});

vi.mock('@/main', () => ({ default: class TickTickSyncMock {} }));

import { FileLocationConflictModal } from '@/modals/FileLocationConflictModal';
import { FoundDuplicateTasksModal } from '@/modals/FoundDuplicateTasksModal';
import { TaskDeletionModal } from '@/modals/TaskDeletionModal';

describe('modal dismissal resolves showModal()', () => {
	it('resolves TaskDeletionModal to false when closed before any button is pressed (Esc/X)', async () => {
		const modal = new TaskDeletionModal({} as App, [], 'reason', () => {});
		modal.onOpen = () => {};
		// Simulate a dismissal that happens immediately while showModal() opens.
		modal.open = () => modal.close();

		await expect(modal.showModal()).resolves.toBe(false);
	});

	it('resolves FileLocationConflictModal to the safe skip action on dismissal', async () => {
		const modal = new FileLocationConflictModal({} as App, 'a.md', 'b.md', 'Work', false, () => {});
		modal.onOpen = () => {};
		modal.open = () => modal.close();

		await expect(modal.showModal()).resolves.toBe('skip');
	});

	it('resolves FoundDuplicateTasksModal to false when cancelled/dismissed', async () => {
		const modal = new FoundDuplicateTasksModal(
			{} as App,
			{} as never,
			{ 'task-1': ['B.md'] },
			{ 'task-1': 'A.md' }
		);
		modal.onOpen = () => {};
		modal.open = () => modal.close();

		await expect(modal.showModal()).resolves.toBe(false);
	});
});
