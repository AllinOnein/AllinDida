<script lang="ts">
	import CollapsibleSection from '@/ui/settings/svelte/sections/CollapsibleSection.svelte';
	import { t } from '@/i18n';
	import { createEventDispatcher, onMount } from 'svelte';
	import { getSettings, updateSettings, mergeDeviceLists } from '@/settings';
	import { getCurrentDeviceInfo, setCurrentDeviceInfo } from '@/db/device';
	import { db } from '@/db/dexie';
	import log from 'loglevel';
	import type TickTickSync from '@/main';

	export let plugin: TickTickSync;
	export let open = false;

	const dispatch = createEventDispatcher();

	let currentDevice = getCurrentDeviceInfo();
	let devices = getSettings().devices;

	onMount(async () => {
		try {
			const onDiskData = await plugin.loadData();
			if (onDiskData?.devices && Array.isArray(onDiskData.devices)) {
				const merged = mergeDeviceLists(onDiskData.devices, getSettings().devices);
				if (JSON.stringify(merged) !== JSON.stringify(getSettings().devices)) {
					updateSettings({ devices: merged });
				}
				devices = merged;
			}
		} catch (e) {
			log.warn('Could not refresh devices from disk', e);
		}
	});

	let isEditingLabel = false;
	let editedLabel = currentDevice?.deviceLabel || '';

	function handleHeaderClick() {
		dispatch('toggle');
	}

	function startEditingLabel() {
		isEditingLabel = true;
		editedLabel = currentDevice?.deviceLabel || '';
	}

	function cancelEditingLabel() {
		isEditingLabel = false;
		editedLabel = currentDevice?.deviceLabel || '';
	}

	async function saveDeviceLabel() {
		if (!currentDevice || editedLabel.trim() === '') {
			return;
		}

		const device = currentDevice;
		const trimmedLabel = editedLabel.trim();

		const meta = await db.meta.get('sync');
		if (meta) {
			await db.meta.update('sync', { deviceLabel: trimmedLabel });
		}

		setCurrentDeviceInfo({
			deviceId: device.deviceId,
			deviceLabel: trimmedLabel
		});

		currentDevice = { ...device, deviceLabel: trimmedLabel };

		const settings = getSettings();
		const hasCurrent = settings.devices.some(d => d.deviceId === device.deviceId);
		const updatedDevices = hasCurrent
			? settings.devices.map(d =>
				d.deviceId === device.deviceId
					? { deviceId: d.deviceId, deviceLabel: trimmedLabel }
					: d
			)
			: [...settings.devices, { deviceId: device.deviceId, deviceLabel: trimmedLabel }];
		updateSettings({ devices: updatedDevices });
		await db.meta.update("sync", { devices: updatedDevices });
		devices = updatedDevices;

		isEditingLabel = false;

		await plugin.saveSettings();
	}

	function focus(node: HTMLElement) {
		node.focus();
	}

	function handleKeydown(event: KeyboardEvent) {
		if (event.key === 'Enter') {
			saveDeviceLabel();
		} else if (event.key === 'Escape') {
			cancelEditingLabel();
		}
	}
</script>

<CollapsibleSection
	title={t('settings.device.name')}
	shortDesc={t('settings.device.name')}
	open={open}
	on:headerClick={handleHeaderClick}
>

	<div class="setting-item">
		<div class="setting-item-info">
			<div class="setting-item-name">{t('settings.device.current')}</div>
			<div class="setting-item-description">
				{t('settings.device.currentDesc')}
			</div>
		</div>
		<div class="setting-item-control">
			<div style="display: flex; flex-direction: column; gap: 0.5em;">
				<div style="display: flex; align-items: center; gap: 0.5em;">
					<strong>{t('settings.device.label')}:</strong>
					{#if isEditingLabel}
						<input
							type="text"
							bind:value={editedLabel}
							on:keydown={handleKeydown}
							style="flex: 1; padding: 0.25em 0.5em;"
							use:focus
						/>
						<button
							class="mod-cta"
							on:click={saveDeviceLabel}
							style="padding: 0.25em 0.5em;"
						>
							{t('common.save')}
						</button>
						<button
							on:click={cancelEditingLabel}
							style="padding: 0.25em 0.5em;"
						>
							{t('common.cancel')}
						</button>
					{:else}
						<span>{currentDevice?.deviceLabel || t('common.unknown')}</span>
						<button
							on:click={startEditingLabel}
							class="clickable-icon"
							style="padding: 0.25em 0.5em;"
							aria-label={t('settings.device.editLabel')}
						>
							<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
						</button>
					{/if}
				</div>
				<div style="font-family: monospace; font-size: 0.9em; color: var(--text-muted);">
					<strong>{t('settings.device.idLabel')}:</strong> {currentDevice?.deviceId || t('common.unknown')}
				</div>
			</div>
		</div>
	</div>

	<div class="setting-item">
		<div class="setting-item-info">
			<div class="setting-item-name">{t('settings.device.knownDevices')}</div>
			<div class="setting-item-description">
				{t('settings.device.knownDevicesDesc')}
			</div>
		</div>
		<div class="setting-item-control">
			{#if devices.length === 0}
				<div style="color: var(--text-muted); font-style: italic;">
					{t('settings.device.noDevices')}
				</div>
			{:else}
				<div style="display: flex; flex-direction: column; gap: 0.5em;">
					{#each devices as device}
						<div style="padding: 0.5em; background: var(--background-secondary); border-radius: 4px;">
							<div>
								<strong>{device.deviceLabel || t('common.unknown')}</strong>
								{#if currentDevice && device.deviceId === currentDevice.deviceId}
									<span style="color: var(--text-accent); font-size: 0.9em;">{t('settings.device.currentTag')}</span>
								{/if}
							</div>
							<div style="font-family: monospace; font-size: 0.85em; color: var(--text-muted);">
								{device.deviceId}
							</div>
						</div>
					{/each}
				</div>
			{/if}
		</div>
	</div>
</CollapsibleSection>
