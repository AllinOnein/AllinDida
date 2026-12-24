<script lang="ts">
	import { App } from 'obsidian';
	import type TickTickSync from '@/main';
	import './SettingsStyles.css';
	import AccessControlLogin from './AccessControlLogin.svelte';
	import ManualSyncOperations from './ManualSyncOperations.svelte';
	import DebugOptionsSettings from './DebugOptionsSettings.svelte';
	import NotesSettings from './NotesSettings.svelte';
	import SyncControlSettings from './sections/SyncControlSettings.svelte';
	import TasksSettings from './TasksSettings.svelte';
	import { getSettings } from '@/settings';
	import { onMount } from 'svelte';
	import { getLocale, t, watchLocaleChange } from '@/i18n';


	export let app: App;
	export let plugin: TickTickSync;
	/**
	 * 是否显示「库名 -- 版本」。
	 * Obsidian 1.13+ 的 SettingPage 自带标题栏，此时传 false 避免重复；
	 * 旧版 PluginSettingTab 没有标题栏，传 true。
	 */
	export let showMeta: boolean = true;

	const vaultName = app.vault.getName();
	const version = getSettings().version;

	let activeTab = 'access';
	let locale = getLocale();

	onMount(() => watchLocaleChange((next) => {
		locale = next;
	}));

	const tabIds = ['access', 'sync', 'manual', 'debug', 'tasks', 'notes'] as const;

	function getTabLabel(id: typeof tabIds[number]): string {
		switch (id) {
			case 'access': return t('settings.tab.access');
			case 'sync': return t('settings.tab.sync');
			case 'manual': return t('settings.tab.manual');
			case 'debug': return t('settings.tab.debug');
			case 'tasks': return t('settings.tab.tasks');
			case 'notes': return t('settings.tab.notes');
		}
	}
</script>

{#key locale}
<div class="ticktick-settings">
	{#if showMeta}
		<div class="ticktick-settings-meta">{vaultName} -- {version}</div>
	{/if}

	<nav class="settings-tabs">
		{#each tabIds as id}
			<button
				class="tab-button {activeTab === id ? 'active' : ''}"
				aria-pressed={activeTab === id}
				on:click={() => activeTab = id}>
				{getTabLabel(id)}
			</button>
		{/each}
	</nav>

	<div class="TTS-tab-content">
		{#if activeTab === 'access'}
			<AccessControlLogin {plugin} />
		{:else if activeTab === 'sync'}
			<SyncControlSettings {plugin} />
		{:else if activeTab === 'manual'}
			<ManualSyncOperations {plugin} />
		{:else if activeTab === 'debug'}
			<DebugOptionsSettings {plugin} />
		{:else if activeTab === 'notes'}
			<NotesSettings {plugin} />
		{:else if activeTab === 'tasks'}
			<TasksSettings {plugin} />
		{/if}
	</div>
</div>
{/key}
