/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatCollapsibleContentPart.ts - 可折叠内容部件
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了聊天中可折叠内容区域的抽象基类。
 * 用于显示可以展开/折叠的辅助信息，如"使用的上下文"、"参考资料"等。
 *
 * 【核心功能】
 * 1. 提供可折叠/展开的 UI 框架
 * 2. 管理展开状态和动画
 * 3. 支持 Markdown 标题渲染
 * 4. 触发高度变化事件以便列表更新
 *
 * 【设计模式】
 * 模板方法模式：
 * - 基类定义折叠/展开的通用行为
 * - 子类实现 initContent() 提供具体内容
 * - 子类实现 hasSameContent() 进行内容比较
 *
 * 【使用场景】
 * - "使用的上下文" 部分
 * - "参考资料" 部分
 * - "思考过程" 部分
 *
 * 【学习要点】
 * 1. 如何实现可折叠 UI 组件
 * 2. 如何使用 Observable 管理状态
 * 3. 模板方法模式的应用
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// $: DOM 创建辅助函数
import { $ } from '../../../../../../base/browser/dom.js';
// ButtonWithIcon: 带图标的按钮
import { ButtonWithIcon } from '../../../../../../base/browser/ui/button/button.js';
// Codicon: VS Code 图标库
import { Codicon } from '../../../../../../base/common/codicons.js';
// Emitter: 事件发射器
import { Emitter } from '../../../../../../base/common/event.js';
// IMarkdownString: Markdown 字符串接口
import { IMarkdownString, MarkdownString } from '../../../../../../base/common/htmlContent.js';
// Disposable: 资源释放基类
import { Disposable, IDisposable, MutableDisposable } from '../../../../../../base/common/lifecycle.js';
// autorun/observableValue: 响应式编程工具
import { autorun, IObservable, observableValue } from '../../../../../../base/common/observable.js';
// IChatRendererContent: 聊天渲染内容接口
import { IChatRendererContent } from '../../../common/model/chatViewModel.js';
// ChatTreeItem: 聊天树项类型
import { ChatTreeItem } from '../../chat.js';
// 聊天内容部件相关接口
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts.js';
// renderFileWidgets: 渲染文件小部件
import { renderFileWidgets } from './chatInlineAnchorWidget.js';
// IChatMarkdownAnchorService: Markdown 锚点服务
import { IChatMarkdownAnchorService } from './chatMarkdownAnchorService.js';
// IInstantiationService: 实例化服务
import { IInstantiationService } from '../../../../../../platform/instantiation/common/instantiation.js';
// IMarkdownRenderer: Markdown 渲染器接口
import { IMarkdownRenderer } from '../../../../../../platform/markdown/browser/markdownRenderer.js';
// IRenderedMarkdown: 渲染后的 Markdown 接口
import { IRenderedMarkdown } from '../../../../../../base/browser/markdownRenderer.js';


export abstract class ChatCollapsibleContentPart extends Disposable implements IChatContentPart {

	private _domNode?: HTMLElement;
	private readonly _renderedTitleWithWidgets = this._register(new MutableDisposable<IRenderedMarkdown>());

	protected readonly _onDidChangeHeight = this._register(new Emitter<void>());
	public readonly onDidChangeHeight = this._onDidChangeHeight.event;

	protected readonly hasFollowingContent: boolean;
	protected _isExpanded = observableValue<boolean>(this, false);
	protected _collapseButton: ButtonWithIcon | undefined;

	constructor(
		private title: IMarkdownString | string,
		protected readonly context: IChatContentPartRenderContext,
	) {
		super();
		this.hasFollowingContent = this.context.contentIndex + 1 < this.context.content.length;
	}

	get domNode(): HTMLElement {
		this._domNode ??= this.init();
		return this._domNode;
	}

	protected init(): HTMLElement {
		const referencesLabel = this.title;


		const buttonElement = $('.chat-used-context-label', undefined);

		const collapseButton = this._register(new ButtonWithIcon(buttonElement, {
			buttonBackground: undefined,
			buttonBorder: undefined,
			buttonForeground: undefined,
			buttonHoverBackground: undefined,
			buttonSecondaryBackground: undefined,
			buttonSecondaryForeground: undefined,
			buttonSecondaryHoverBackground: undefined,
			buttonSeparator: undefined
		}));
		this._collapseButton = collapseButton;
		this._domNode = $('.chat-used-context', undefined, buttonElement);
		collapseButton.label = referencesLabel;

		this._register(collapseButton.onDidClick(() => {
			const value = this._isExpanded.get();
			this._isExpanded.set(!value, undefined);
		}));

		this._register(autorun(r => {
			const expanded = this._isExpanded.read(r);
			collapseButton.icon = expanded ? Codicon.chevronDown : Codicon.chevronRight;
			this._domNode?.classList.toggle('chat-used-context-collapsed', !expanded);
			this.updateAriaLabel(collapseButton.element, typeof referencesLabel === 'string' ? referencesLabel : referencesLabel.value, expanded);

			if (this._domNode?.isConnected) {
				queueMicrotask(() => {
					this._onDidChangeHeight.fire();
				});
			}
		}));

		const content = this.initContent();
		this._domNode.appendChild(content);
		return this._domNode;
	}

	protected abstract initContent(): HTMLElement;

	abstract hasSameContent(other: IChatRendererContent, followingContent: IChatRendererContent[], element: ChatTreeItem): boolean;

	private updateAriaLabel(element: HTMLElement, label: string, expanded?: boolean): void {
		element.ariaLabel = label;
		element.ariaExpanded = String(expanded);
	}

	addDisposable(disposable: IDisposable): void {
		this._register(disposable);
	}

	get expanded(): IObservable<boolean> {
		return this._isExpanded;
	}

	protected isExpanded(): boolean {
		return this._isExpanded.get();
	}

	protected setExpanded(value: boolean): void {
		this._isExpanded.set(value, undefined);
	}

	protected setTitle(title: string): void {
		this.title = title;
		if (this._collapseButton) {
			this._collapseButton.label = title;
			this.updateAriaLabel(this._collapseButton.element, title, this.isExpanded());
		}
	}


	// Render collapsible dropdown title with widgets
	protected setTitleWithWidgets(content: MarkdownString, instantiationService: IInstantiationService, chatMarkdownAnchorService: IChatMarkdownAnchorService, chatContentMarkdownRenderer: IMarkdownRenderer): void {
		if (this._store.isDisposed || !this._collapseButton) {
			return;
		}

		const result = chatContentMarkdownRenderer.render(content);
		result.element.classList.add('collapsible-title-content');

		renderFileWidgets(result.element, instantiationService, chatMarkdownAnchorService, this._store);

		const labelElement = this._collapseButton.labelElement;
		labelElement.textContent = '';
		labelElement.appendChild(result.element);

		const textContent = result.element.textContent || '';
		this.updateAriaLabel(this._collapseButton.element, textContent, this.isExpanded());

		this._renderedTitleWithWidgets.value = result;
	}
}
