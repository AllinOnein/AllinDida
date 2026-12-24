import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { db } from '@/db/dexie';
import { FileMetadataService } from '@/repositories/FileMetadataService';

vi.mock('@/db/dexie', () => ({
	db: {
		files: {
			get: vi.fn(),
			delete: vi.fn(),
			put: vi.fn(),
		},
		tasks: {
			where: vi.fn(),
			update: vi.fn(),
		},
	},
}));

vi.mock('@/utils/logger', () => ({
	default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

describe('FileMetadataService.updateFilePath', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('updates task associations and preserves managedByPlugin on the file record', async () => {
		(db.files.get as unknown as Mock).mockResolvedValue({
			path: 'Old.md',
			defaultProjectId: 'proj-1',
			managedByPlugin: false,
		});
		(db.tasks.where as unknown as Mock).mockReturnValue({
			equals: vi.fn().mockReturnValue({
				toArray: vi.fn().mockResolvedValue([{ localId: 'local-1', file: 'Old.md' }]),
			}),
		});

		const service = new FileMetadataService();
		await service.updateFilePath('Old.md', 'New.md');

		expect(db.tasks.update).toHaveBeenCalledWith('local-1', { file: 'New.md' });
		expect(db.files.delete).toHaveBeenCalledWith('Old.md');
		expect(db.files.put).toHaveBeenCalledWith({
			path: 'New.md',
			defaultProjectId: 'proj-1',
			managedByPlugin: false,
		});
	});
});
