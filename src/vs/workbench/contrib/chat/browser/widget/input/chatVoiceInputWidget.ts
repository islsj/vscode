/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
import { Codicon } from '../../../../../../base/common/codicons.js';
import { Emitter, Event } from '../../../../../../base/common/event.js';
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { ThemeIcon } from '../../../../../../base/common/themables.js';
import { localize } from '../../../../../../nls.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';

const $ = dom.$;

/**
 * Widget for voice input button in the chat input toolbar.
 * Allows users to use speech-to-text for input.
 */
export class ChatVoiceInputWidget extends Disposable {
	private readonly container: HTMLElement;
	private readonly button: HTMLButtonElement;
	private _isRecording = false;

	private readonly _onDidToggleRecording = this._register(new Emitter<boolean>());
	readonly onDidToggleRecording: Event<boolean> = this._onDidToggleRecording.event;

	constructor(
		parent: HTMLElement,
		@IHoverService private readonly hoverService: IHoverService
	) {
		super();

		this.container = dom.append(parent, $('.chat-voice-input-container'));
		this.button = dom.append(this.container, $('button.chat-voice-btn')) as HTMLButtonElement;
		dom.append(this.button, $(`span${ThemeIcon.asCSSSelector(Codicon.mic)}`));

		this.button.type = 'button';
		this.button.title = localize('chat.voiceInput.title', "Voice Input");

		// Setup hover
		this._register(this.hoverService.setupDelayedHoverAtMouse(this.button, () => ({
			content: this._isRecording
				? localize('chat.voiceInput.stop', "Stop Recording")
				: localize('chat.voiceInput.start', "Start Voice Input")
		})));

		// Click handler
		this._register(dom.addDisposableListener(this.button, dom.EventType.CLICK, () => {
			this.toggleRecording();
		}));
	}

	public get domNode(): HTMLElement {
		return this.container;
	}

	public get isRecording(): boolean {
		return this._isRecording;
	}

	public toggleRecording(): void {
		this._isRecording = !this._isRecording;
		this.updateUI();
		this._onDidToggleRecording.fire(this._isRecording);
	}

	public startRecording(): void {
		if (!this._isRecording) {
			this._isRecording = true;
			this.updateUI();
			this._onDidToggleRecording.fire(true);
		}
	}

	public stopRecording(): void {
		if (this._isRecording) {
			this._isRecording = false;
			this.updateUI();
			this._onDidToggleRecording.fire(false);
		}
	}

	private updateUI(): void {
		this.button.classList.toggle('recording', this._isRecording);
		this.button.title = this._isRecording
			? localize('chat.voiceInput.stop', "Stop Recording")
			: localize('chat.voiceInput.start', "Start Voice Input");
	}

	public setEnabled(enabled: boolean): void {
		this.button.disabled = !enabled;
	}
}
