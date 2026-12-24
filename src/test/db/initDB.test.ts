import 'fake-indexeddb/auto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('obsidian', () => ({
	Platform: {
		isDesktop: true,
		isDesktopApp: true,
		isMacOS: false,
		isWin: false,
		isLinux: false,
		isAndroidApp: false,
		isIosApp: false,
	},
}));

vi.mock('@/utils/logger', () => ({
	default: { debug: vi.fn(), warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

import { settingsLoad } from '@/ui/settings/settingsstore';
import { updateSettings } from '@/settings';

const vaultName = `initdb-test-${Date.now()}`;

describe('initDB', () => {
	let dbModule: typeof import('@/db/dexie');

	beforeAll(async () => {
		settingsLoad({ saveSettings: vi.fn().mockResolvedValue(undefined) } as never);
		updateSettings({ vaultName, devices: [] });
		dbModule = await import('@/db/dexie');
		await Promise.all([dbModule.initDB(), dbModule.initDB()]);
	});

	afterAll(async () => {
		await dbModule?.db?.delete();
	});

	it('opens the legacy database name and creates sync meta once', async () => {
		const { db } = dbModule;
		expect(db.name).toBe(`${vaultName}TickTickSync`);

		const meta = await db.meta.get('sync');
		expect(meta?.deviceId).toBeTruthy();
		expect(meta?.deviceLabel).toBeTruthy();
	});

	it('is idempotent after the first successful run', async () => {
		const { db, initDB } = dbModule;
		const metaPut = vi.spyOn(db.meta, 'put');
		const taskBulkPut = vi.spyOn(db.tasks, 'bulkPut');

		await initDB();
		await initDB();

		expect(metaPut).not.toHaveBeenCalled();
		expect(taskBulkPut).not.toHaveBeenCalled();
	});
});
