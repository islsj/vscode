/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as dom from '../../../../../../base/browser/dom.js';
import { Disposable } from '../../../../../../base/common/lifecycle.js';
import { localize } from '../../../../../../nls.js';
import { IHoverService } from '../../../../../../platform/hover/browser/hover.js';

const $ = dom.$;

export interface ITokenUsageData {
	used: number;
	total: number;
}

/**
 * Widget to display token/context usage in the chat input toolbar.
 * Shows a circular progress indicator and percentage.
 */
export class ChatTokenUsageWidget extends Disposable {
	private readonly container: HTMLElement;
	private readonly ring: HTMLElement;
	private readonly percentText: HTMLElement;
	private _data: ITokenUsageData = { used: 0, total: 200000 };

	constructor(
		parent: HTMLElement,
		@IHoverService private readonly hoverService: IHoverService
	) {
		super();

		this.container = dom.append(parent, $('.chat-token-usage'));
		this.ring = dom.append(this.container, $('.usage-ring'));
		this.percentText = dom.append(this.container, $('.usage-text'));

		// Setup hover tooltip
		this._register(this.hoverService.setupDelayedHoverAtMouse(this.container, () => ({
			content: this.getTooltipContent()
		})));

		this.render();
	}

	public get domNode(): HTMLElement {
		return this.container;
	}

	public setData(data: ITokenUsageData): void {
		this._data = data;
		this.render();
	}

	public getData(): ITokenUsageData {
		return this._data;
	}

	private render(): void {
		const { used, total } = this._data;
		const percent = total > 0 ? Math.round((used / total) * 100) : 0;

		// Update ring progress using conic-gradient
		const angle = (percent / 100) * 360;
		this.ring.style.background = `conic-gradient(
			var(--windsurf-accent-color, #007fd4) 0deg ${angle}deg,
			var(--windsurf-border-color, #454545) ${angle}deg 360deg
		)`;

		// Update percentage text (only show if space allows)
		this.percentText.textContent = '';
	}

	private getTooltipContent(): string {
		const { used, total } = this._data;
		const percent = total > 0 ? Math.round((used / total) * 100) : 0;
		return localize('chat.tokenUsage.tooltip', "{0}% ({1} / {2}) context used", percent, used.toLocaleString(), total.toLocaleString());
	}
}
