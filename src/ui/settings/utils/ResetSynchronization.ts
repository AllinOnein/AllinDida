import { updateSettings } from '@/settings';
import type TickTickSync from '@/main';
import { Notice } from 'obsidian';
import { t } from '@/i18n';
import log from '@/utils/logger';

async function hardResetFromOBS(plugin: TickTickSync) {
	await plugin.service.syncFiles(true);
}


export async function resetTasks(plugin: TickTickSync, setIsWorking?: (val: boolean) => void) {
	setIsWorking?.(true);
	try {
		updateSettings({ checkPoint: 0 });
		//One Swell Foop update
		log.debug('## reset all tasks');
		await hardResetFromOBS(plugin);
		await plugin.saveSettings();
		await plugin.scheduledSynchronization(true);
	} catch (error) {
		log.error('Reset tasks failed:', error);
		new Notice(t('sync.error', { message: error instanceof Error ? error.message : String(error) }));
	} finally {
		setIsWorking?.(false);
	}
}
