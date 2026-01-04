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

const $ = dom.$;

export interface IAddContextMenuItem {
	id: string;
	label: string;
	icon: ThemeIcon;
	enabled?: boolean;
}

export const DefaultAddContextMenuItems: IAddContextMenuItem[] = [
	{
		id: 'mentions',
		label: localize('chat.addContext.mentions', "Mentions"),
		icon: Codicon.mention
	},
	{
		id: 'triggerWorkflow',
		label: localize('chat.addContext.triggerWorkflow', "Trigger Workflow"),
		icon: Codicon.symbolEvent
	},
	{
		id: 'uploadImage',
		label: localize('chat.addContext.uploadImage', "Upload Image"),
		icon: Codicon.fileMedia
	}
];

/**
 * Widget for the "+" button menu in the chat input toolbar.
 * Shows options like Mentions, Trigger Workflow, Upload Image.
 */
export class ChatAddContextMenu extends Disposable {
	private readonly container: HTMLElement;
	private readonly button: HTMLButtonElement;
	private readonly menu: HTMLElement;
	private _isOpen = false;
	private readonly items: IAddContextMenuItem[];

	private readonly _onDidSelectItem = this._register(new Emitter<IAddContextMenuItem>());
	readonly onDidSelectItem: Event<IAddContextMenuItem> = this._onDidSelectItem.event;

	constructor(
		parent: HTMLElement,
		items: IAddContextMenuItem[] = DefaultAddContextMenuItems
	) {
		super();

		this.items = items;

		// Create container
		this.container = dom.append(parent, $('.chat-add-context-container'));
		this.container.style.position = 'relative';

		// Create button
		this.button = dom.append(this.container, $('button.chat-add-context-btn')) as HTMLButtonElement;
		this.button.type = 'button';
		this.button.title = localize('chat.addContext.title', "Add Context");
		dom.append(this.button, $(`span${ThemeIcon.asCSSSelector(Codicon.add)}`));

		// Create menu
		this.menu = dom.append(this.container, $('.chat-add-context-menu'));
		this.menu.style.display = 'none';

		// Render menu items
		this.renderMenuItems();

		// Button click handler
		this._register(dom.addDisposableListener(this.button, dom.EventType.CLICK, (e) => {
			e.stopPropagation();
			this.toggle();
		}));

		// Close on outside click
		this._register(dom.addDisposableListener(document, dom.EventType.CLICK, () => {
			if (this._isOpen) {
				this.close();
			}
		}));

		// Close on escape
		this._register(dom.addDisposableListener(this.container, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
			if (e.key === 'Escape' && this._isOpen) {
				this.close();
				this.button.focus();
			}
		}));
	}

	public get domNode(): HTMLElement {
		return this.container;
	}

	public get isOpen(): boolean {
		return this._isOpen;
	}

	private renderMenuItems(): void {
		dom.clearNode(this.menu);

		for (const item of this.items) {
			const menuItem = dom.append(this.menu, $('.menu-item'));
			menuItem.tabIndex = 0;

			if (item.enabled === false) {
				menuItem.classList.add('disabled');
			}

			// Icon
			dom.append(menuItem, $(`span.codicon${ThemeIcon.asCSSSelector(item.icon)}`));

			// Label
			dom.append(menuItem, $('span', undefined, item.label));

			// Click handler
			this._register(dom.addDisposableListener(menuItem, dom.EventType.CLICK, (e) => {
				e.stopPropagation();
				if (item.enabled !== false) {
					this._onDidSelectItem.fire(item);
					this.close();
				}
			}));

			// Keyboard handler
			this._register(dom.addDisposableListener(menuItem, dom.EventType.KEY_DOWN, (e: KeyboardEvent) => {
				if (e.key === 'Enter' || e.key === ' ') {
					e.preventDefault();
					if (item.enabled !== false) {
						this._onDidSelectItem.fire(item);
						this.close();
					}
				}
			}));
		}
	}

	public toggle(): void {
		if (this._isOpen) {
			this.close();
		} else {
			this.open();
		}
	}

	public open(): void {
		if (!this._isOpen) {
			this._isOpen = true;
			this.menu.style.display = 'block';
			this.button.classList.add('active');

			// Focus first menu item
			const firstItem = this.menu.querySelector('.menu-item') as HTMLElement;
			if (firstItem) {
				firstItem.focus();
			}
		}
	}

	public close(): void {
		if (this._isOpen) {
			this._isOpen = false;
			this.menu.style.display = 'none';
			this.button.classList.remove('active');
		}
	}

	public setItems(items: IAddContextMenuItem[]): void {
		(this.items as IAddContextMenuItem[]).length = 0;
		this.items.push(...items);
		this.renderMenuItems();
	}
}
