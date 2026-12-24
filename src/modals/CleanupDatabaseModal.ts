import { App, Modal, Setting } from 'obsidian';
import { t } from '@/i18n';

export class CleanupDatabaseModal extends Modal {
	resolvePromise!: (value: boolean) => void;

	constructor(app: App, private files: string[]) {
		super(app);
	}

	onOpen() {
		const { titleEl, contentEl } = this;

		titleEl.setText(t('modal.cleanupDb.title'));

		contentEl.createEl('p', { text: t('modal.cleanupDb.message') });

		const listEl = contentEl.createDiv({ attr: { style: 'max-height: 400px; overflow-y: auto; margin-bottom: 10px;' } });
		for (const file of this.files) {
			listEl.createDiv({ text: file, cls: 'ts-database-cleanup-file' });
		}

		new Setting(contentEl)
			.addButton(cancelBtn => {
				cancelBtn.setClass('ts_button');
				cancelBtn.setButtonText(t('modal.cleanupDb.keep'));
				cancelBtn.onClick(() => {
					this.resolvePromise(false);
					this.close();
				});
			})
			.addButton(confirmBtn => {
				confirmBtn.setClass('ts_button');
				confirmBtn.buttonEl.addClass('mod-destructive');
				confirmBtn.setButtonText(`${t('modal.cleanupDb.remove')} (${this.files.length})`);
				confirmBtn.onClick(() => {
					this.resolvePromise(true);
					this.close();
				});
			});
	}

	onClose() {
		this.titleEl.empty();
		this.contentEl.empty();
		super.onClose();
		// Esc / close-button dismissal must still settle showModal().
		this.resolvePromise?.(false);
	}

	public showModal(): Promise<boolean> {
		return new Promise<boolean>(resolve => {
			this.resolvePromise = resolve;
			this.open();
		});
	}
}
