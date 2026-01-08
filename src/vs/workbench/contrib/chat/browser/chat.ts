/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat Browser 模块 - 核心接口定义
 *
 * 本文件定义了 Chat 功能在浏览器层（UI层）的核心接口：
 *
 * 1. IChatWidgetService - Chat Widget 管理服务
 *    - 管理所有 Chat Widget 实例
 *    - 提供 Widget 的创建、查找、显示等功能
 *
 * 2. IQuickChatService - 快速聊天服务
 *    - 提供快捷键触发的轻量级聊天弹窗
 *
 * 3. IChatAccessibilityService - 无障碍服务
 *    - 为屏幕阅读器等辅助工具提供支持
 *
 * 4. IChatWidget - Chat Widget 接口
 *    - 定义单个聊天界面组件的所有功能
 *    - 包括输入、发送、显示消息等
 *
 * 架构说明：
 * - browser/ 目录是 UI 层，负责界面渲染和用户交互
 * - common/ 目录是核心逻辑层，browser 层依赖 common 层
 * - Widget 是 VS Code 中可复用的 UI 组件概念
 */

import { IMouseWheelEvent } from '../../../../base/browser/mouseEvent.js';
import { Event } from '../../../../base/common/event.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { URI } from '../../../../base/common/uri.js';
import { ICodeEditor } from '../../../../editor/browser/editorBrowser.js';
import { Selection } from '../../../../editor/common/core/selection.js';
import { EditDeltaInfo } from '../../../../editor/common/textModelEditSource.js';
import { MenuId } from '../../../../platform/actions/common/actions.js';
import { IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { PreferredGroup } from '../../../services/editor/common/editorService.js';
import { IChatAgentAttachmentCapabilities, IChatAgentCommand, IChatAgentData } from '../common/participants/chatAgents.js';
import { IChatResponseModel, IChatModelInputState } from '../common/model/chatModel.js';
import { IChatMode } from '../common/chatModes.js';
import { IParsedChatRequest } from '../common/requestParser/chatParserTypes.js';
import { CHAT_PROVIDER_ID } from '../common/participants/chatParticipantContribTypes.js';
import { IChatElicitationRequest, IChatLocationData, IChatSendRequestOptions } from '../common/chatService/chatService.js';
import { IChatRequestViewModel, IChatResponseViewModel, IChatViewModel } from '../common/model/chatViewModel.js';
import { ChatAgentLocation, ChatModeKind } from '../common/constants.js';
import { ChatAttachmentModel } from './attachments/chatAttachmentModel.js';
import { IChatEditorOptions } from './widgetHosts/editor/chatEditor.js';
import { ChatInputPart } from './widget/input/chatInputPart.js';
import { ChatWidget, IChatWidgetContrib } from './widget/chatWidget.js';
import { ICodeBlockActionContext } from './widget/chatContentParts/codeBlockPart.js';

/**
 * 创建 IChatWidgetService 的依赖注入装饰器
 * 通过 @IChatWidgetService 可以在构造函数中注入此服务
 */
export const IChatWidgetService = createDecorator<IChatWidgetService>('chatWidgetService');

/**
 * Chat Widget 服务接口
 * 负责管理所有 Chat Widget 实例的生命周期
 *
 * 主要职责：
 * - 跟踪所有打开的 Chat Widget
 * - 提供 Widget 查找功能（按会话、按位置等）
 * - 控制 Widget 的显示和聚焦
 */
export interface IChatWidgetService {

	readonly _serviceBrand: undefined;

	/**
	 * Returns the most recently focused widget if any.
	 *
	 * ⚠️ Consider carefully if this is appropriate for your use case. If you
	 * can know what session you're interacting with, prefer {@link getWidgetBySessionResource}
	 * or similar methods to work nicely with multiple chat widgets.
	 */
	readonly lastFocusedWidget: IChatWidget | undefined;

	readonly onDidAddWidget: Event<IChatWidget>;

	/**
	 * Fires when a chat session is no longer open in any chat widget.
	 */
	readonly onDidBackgroundSession: Event<URI>;

	/**
	 * Reveals the widget, focusing its input unless `preserveFocus` is true.
	 */
	reveal(widget: IChatWidget, preserveFocus?: boolean): Promise<boolean>;

	/**
	 * Reveals the last active widget, or creates a new chat if necessary.
	 */
	revealWidget(preserveFocus?: boolean): Promise<IChatWidget | undefined>;

	getAllWidgets(): ReadonlyArray<IChatWidget>;
	getWidgetByInputUri(uri: URI): IChatWidget | undefined;
	openSession(sessionResource: URI, target?: typeof ChatViewPaneTarget): Promise<IChatWidget | undefined>;
	openSession(sessionResource: URI, target?: PreferredGroup, options?: IChatEditorOptions): Promise<IChatWidget | undefined>;
	openSession(sessionResource: URI, target?: typeof ChatViewPaneTarget | PreferredGroup, options?: IChatEditorOptions): Promise<IChatWidget | undefined>;

	getWidgetBySessionResource(sessionResource: URI): IChatWidget | undefined;

	getWidgetsByLocations(location: ChatAgentLocation): ReadonlyArray<IChatWidget>;

	/**
	 * An IChatWidget registers itself when created.
	 */
	register(newWidget: IChatWidget): IDisposable;
}

/**
 * Chat View Pane 目标标识符
 * 用于指示 Chat 应该在侧边栏的 View Pane 中打开
 */
export const ChatViewPaneTarget = Symbol('ChatViewPaneTarget');

/**
 * 创建 IQuickChatService 的依赖注入装饰器
 */
export const IQuickChatService = createDecorator<IQuickChatService>('quickChatService');

/**
 * 快速聊天服务接口
 * 提供轻量级的聊天弹窗功能（类似 Quick Open）
 *
 * 功能：
 * - toggle() - 切换显示/隐藏
 * - open() - 打开快速聊天
 * - close() - 关闭快速聊天
 * - openInChatView() - 将当前对话转移到完整的 Chat View
 */
export interface IQuickChatService {
	readonly _serviceBrand: undefined;
	readonly onDidClose: Event<void>;
	readonly enabled: boolean;
	readonly focused: boolean;
	/** Defined when quick chat is open */
	readonly sessionResource?: URI;
	toggle(options?: IQuickChatOpenOptions): void;
	focus(): void;
	open(options?: IQuickChatOpenOptions): void;
	close(): void;
	openInChatView(): void;
}

/**
 * 快速聊天打开选项
 */
export interface IQuickChatOpenOptions {
	/**
	 * 初始查询文本
	 * 打开快速聊天时预填充的内容
	 */
	query: string;
	/**
	 * 是否为部分查询
	 * 如果为 true，表示查询未完成，等待用户继续输入
	 */
	isPartialQuery?: boolean;
	/**
	 * 可选的文本选择范围
	 * 用于在输入框中高亮选中特定文本
	 */
	selection?: Selection;
}

/**
 * 创建 IChatAccessibilityService 的依赖注入装饰器
 */
export const IChatAccessibilityService = createDecorator<IChatAccessibilityService>('chatAccessibilityService');

/**
 * Chat 无障碍服务接口
 * 为屏幕阅读器等辅助技术提供支持
 *
 * 功能：
 * - acceptRequest() - 通知辅助技术有新请求发送
 * - acceptResponse() - 通知辅助技术收到 AI 响应
 * - acceptElicitation() - 通知辅助技术收到追问请求
 */
export interface IChatAccessibilityService {
	readonly _serviceBrand: undefined;
	acceptRequest(uri: URI): void;
	disposeRequest(requestId: URI): void;
	acceptResponse(widget: ChatWidget, container: HTMLElement, response: IChatResponseViewModel | string | undefined, requestId: URI | undefined, isVoiceInput?: boolean): void;
	acceptElicitation(message: IChatElicitationRequest): void;
}

/**
 * 代码块信息接口
 * 描述 AI 响应中的代码块的元数据
 *
 * 用途：
 * - 追踪代码块在响应中的位置
 * - 支持代码块的复制、插入、应用等操作
 * - 管理代码块对应的临时文件 URI
 */
export interface IChatCodeBlockInfo {
	readonly ownerMarkdownPartId: string;
	readonly codeBlockIndex: number;
	readonly elementId: string;
	readonly uri: URI | undefined;
	readonly uriPromise: Promise<URI | undefined>;
	codemapperUri: URI | undefined;
	readonly chatSessionResource: URI | undefined;
	focus(): void;
	readonly languageId?: string | undefined;
	readonly editDeltaInfo?: EditDeltaInfo | undefined;
}

/**
 * 文件树信息接口
 * 描述 AI 响应中的文件树组件
 * 当 AI 返回多个文件修改时，会以文件树形式展示
 */
export interface IChatFileTreeInfo {
	treeDataId: string;
	treeIndex: number;
	focus(): void;
}

/**
 * Chat 树项类型
 * 聊天列表中的每一项可以是：
 * - IChatRequestViewModel: 用户发送的请求
 * - IChatResponseViewModel: AI 的响应
 */
export type ChatTreeItem = IChatRequestViewModel | IChatResponseViewModel;

/**
 * 聊天列表项渲染选项
 * 控制每条消息的显示方式
 */
export interface IChatListItemRendererOptions {
	readonly renderStyle?: 'compact' | 'minimal';
	readonly noHeader?: boolean;
	readonly noFooter?: boolean;
	readonly editableCodeBlock?: boolean;
	readonly renderDetectedCommandsWithRequest?: boolean;
	readonly restorable?: boolean;
	readonly editable?: boolean;
	readonly renderTextEditsAsSummary?: (uri: URI) => boolean;
	readonly referencesExpandedWhenEmptyResponse?: boolean | ((mode: ChatModeKind) => boolean);
	readonly progressMessageAtBottomOfResponse?: boolean | ((mode: ChatModeKind) => boolean);
}

/**
 * Chat Widget 视图选项
 * 控制整个聊天界面的行为和外观
 *
 * 常用选项：
 * - autoScroll: 是否自动滚动到底部
 * - renderInputOnTop: 输入框是否在顶部（默认底部）
 * - renderFollowups: 是否显示跟进建议
 * - supportsFileReferences: 是否支持文件引用
 */
export interface IChatWidgetViewOptions {
	autoScroll?: boolean | ((mode: ChatModeKind) => boolean);
	renderInputOnTop?: boolean;
	renderFollowups?: boolean;
	renderStyle?: 'compact' | 'minimal';
	renderInputToolbarBelowInput?: boolean;
	supportsFileReferences?: boolean;
	filter?: (item: ChatTreeItem) => boolean;
	/** Action triggered when 'clear' is called on the widget. */
	clear?: () => Promise<void>;
	rendererOptions?: IChatListItemRendererOptions;
	menus?: {
		/**
		 * The menu that is inside the input editor, use for send, dictation
		 */
		executeToolbar?: MenuId;
		/**
		 * The menu that next to the input editor, use for close, config etc
		 */
		inputSideToolbar?: MenuId;
		/**
		 * The telemetry source for all commands of this widget
		 */
		telemetrySource?: string;
	};
	defaultElementHeight?: number;
	editorOverflowWidgetsDomNode?: HTMLElement;
	enableImplicitContext?: boolean;
	enableWorkingSet?: 'explicit' | 'implicit';
	supportsChangingModes?: boolean;
	dndContainer?: HTMLElement;
	defaultMode?: IChatMode;
}

/**
 * Chat View 上下文
 * 当 Chat 在侧边栏 View 中显示时使用
 */
export interface IChatViewViewContext {
	/** View 的唯一标识符 */
	viewId: string;
}

/**
 * 类型守卫：判断上下文是否为 View 上下文
 */
export function isIChatViewViewContext(context: IChatWidgetViewContext): context is IChatViewViewContext {
	return typeof (context as IChatViewViewContext).viewId === 'string';
}

/**
 * Chat 资源上下文
 * 当 Chat 不在 View 中显示时使用（如快速聊天、内联聊天）
 */
export interface IChatResourceViewContext {
	/** 是否为快速聊天模式 */
	isQuickChat?: boolean;
	/** 是否为内联聊天模式（在编辑器中直接显示） */
	isInlineChat?: boolean;
}

/**
 * 类型守卫：判断上下文是否为资源上下文
 */
export function isIChatResourceViewContext(context: IChatWidgetViewContext): context is IChatResourceViewContext {
	return !isIChatViewViewContext(context);
}

/**
 * Chat Widget 视图上下文类型
 * 可以是 View 上下文、资源上下文或空对象
 */
export type IChatWidgetViewContext = IChatViewViewContext | IChatResourceViewContext | {};

/**
 * 接受输入的选项
 * 控制发送消息时的行为
 */
export interface IChatAcceptInputOptions {
	noCommandDetection?: boolean;
	isVoiceInput?: boolean;
	enableImplicitContext?: boolean; // defaults to true
	// Whether to store the input to history. This defaults to 'true' if the input
	// box's current content is being accepted, or 'false' if a specific input
	// is being submitted to the widget.
	storeToHistory?: boolean;
}

/**
 * ViewModel 变更事件
 * 当 Chat Widget 切换到不同会话时触发
 */
export interface IChatWidgetViewModelChangeEvent {
	/** 之前的会话资源 URI */
	readonly previousSessionResource: URI | undefined;
	/** 当前的会话资源 URI */
	readonly currentSessionResource: URI | undefined;
}

/**
 * Chat Widget 核心接口
 * 定义单个聊天界面组件的所有功能
 *
 * 这是最重要的接口，包含：
 * - 事件: onDidChangeViewModel, onDidAcceptInput, onDidHide 等
 * - 属性: domNode, viewModel, inputEditor, attachmentModel 等
 * - 方法: acceptInput(), setInput(), clear(), focusInput() 等
 *
 * 实现类: ChatWidget (widget/chatWidget.ts)
 */
export interface IChatWidget {
	readonly domNode: HTMLElement;
	readonly onDidChangeViewModel: Event<IChatWidgetViewModelChangeEvent>;
	readonly onDidAcceptInput: Event<void>;
	readonly onDidHide: Event<void>;
	readonly onDidShow: Event<void>;
	readonly onDidSubmitAgent: Event<{ agent: IChatAgentData; slashCommand?: IChatAgentCommand }>;
	readonly onDidChangeAgent: Event<{ agent: IChatAgentData; slashCommand?: IChatAgentCommand }>;
	readonly onDidChangeParsedInput: Event<void>;
	readonly onDidFocus: Event<void>;
	readonly location: ChatAgentLocation;
	readonly viewContext: IChatWidgetViewContext;
	readonly viewModel: IChatViewModel | undefined;
	readonly inputEditor: ICodeEditor;
	readonly supportsFileReferences: boolean;
	readonly attachmentCapabilities: IChatAgentAttachmentCapabilities;
	readonly parsedInput: IParsedChatRequest;
	readonly lockedAgentId: string | undefined;
	lastSelectedAgent: IChatAgentData | undefined;
	readonly scopedContextKeyService: IContextKeyService;
	readonly input: ChatInputPart;
	readonly attachmentModel: ChatAttachmentModel;
	readonly locationData?: IChatLocationData;
	readonly contribs: readonly IChatWidgetContrib[];

	readonly supportsChangingModes: boolean;

	getContrib<T extends IChatWidgetContrib>(id: string): T | undefined;
	reveal(item: ChatTreeItem): void;
	focus(item: ChatTreeItem): void;
	getSibling(item: ChatTreeItem, type: 'next' | 'previous'): ChatTreeItem | undefined;
	getFocus(): ChatTreeItem | undefined;
	setInput(query?: string): void;
	getInput(): string;
	refreshParsedInput(): void;
	logInputHistory(): void;
	acceptInput(query?: string, options?: IChatAcceptInputOptions): Promise<IChatResponseModel | undefined>;
	startEditing(requestId: string): void;
	finishedEditing(completedEdit?: boolean): void;
	rerunLastRequest(): Promise<void>;
	setInputPlaceholder(placeholder: string): void;
	resetInputPlaceholder(): void;
	/**
	 * Focuses the response item in the list.
	 * @param lastFocused Focuses the most recently focused response. Otherwise, focuses the last response.
	 */
	focusResponseItem(lastFocused?: boolean): void;
	focusInput(): void;
	hasInputFocus(): boolean;
	getModeRequestOptions(): Partial<IChatSendRequestOptions>;
	getCodeBlockInfoForEditor(uri: URI): IChatCodeBlockInfo | undefined;
	getCodeBlockInfosForResponse(response: IChatResponseViewModel): IChatCodeBlockInfo[];
	getFileTreeInfosForResponse(response: IChatResponseViewModel): IChatFileTreeInfo[];
	getLastFocusedFileTreeForResponse(response: IChatResponseViewModel): IChatFileTreeInfo | undefined;
	clear(): Promise<void>;
	getViewState(): IChatModelInputState | undefined;
	lockToCodingAgent(name: string, displayName: string, agentId?: string): void;
	handleDelegationExitIfNeeded(sourceAgent: Pick<IChatAgentData, 'id' | 'name'> | undefined, targetAgent: IChatAgentData | undefined): Promise<void>;

	delegateScrollFromMouseWheelEvent(event: IMouseWheelEvent): void;
}


export interface ICodeBlockActionContextProvider {
	getCodeBlockContext(editor?: ICodeEditor): ICodeBlockActionContext | undefined;
}

export const IChatCodeBlockContextProviderService = createDecorator<IChatCodeBlockContextProviderService>('chatCodeBlockContextProviderService');
export interface IChatCodeBlockContextProviderService {
	readonly _serviceBrand: undefined;
	readonly providers: ICodeBlockActionContextProvider[];
	registerProvider(provider: ICodeBlockActionContextProvider, id: string): IDisposable;
}

export const ChatViewId = `workbench.panel.chat.view.${CHAT_PROVIDER_ID}`;
export const ChatViewContainerId = 'workbench.panel.chat';
