/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat 消息列表渲染器模块
 *
 * 本文件负责渲染聊天界面中的每一条消息，包括：
 *
 * 1. ChatListDelegate - 列表项高度代理
 *    - 计算每条消息的高度（用于虚拟滚动）
 *
 * 2. ChatListItemRenderer - 核心渲染器
 *    - 渲染用户请求（IChatRequestViewModel）
 *    - 渲染 AI 响应（IChatResponseViewModel）
 *
 * 3. 消息内容部件（Content Parts）
 *    - ChatMarkdownContentPart - Markdown 文本渲染
 *    - CodeBlockPart - 代码块渲染（带语法高亮）
 *    - ChatTreeContentPart - 文件树渲染
 *    - ChatToolInvocationPart - 工具调用显示
 *    - ChatThinkingContentPart - AI 思考过程显示
 *    - ChatConfirmationContentPart - 确认对话框
 *    - 等等...
 *
 * 渲染流程：
 * 1. renderTemplate() - 创建 DOM 模板（复用）
 * 2. renderElement() - 填充具体数据
 * 3. disposeElement() - 清理数据（保留模板）
 * 4. disposeTemplate() - 完全销毁模板
 *
 * 性能优化：
 * - 使用虚拟滚动，只渲染可见区域
 * - 模板复用，避免频繁创建 DOM
 * - 对象池（EditorPool, TreePool 等）复用编辑器实例
 */

// ============================================================================
// 基础库导入 - Base Library Imports
// ============================================================================

// dom: DOM 操作工具库
import * as dom from '../../../../../base/browser/dom.js';
// renderFormattedText: 渲染格式化文本（支持链接等）
import { renderFormattedText } from '../../../../../base/browser/formattedTextRenderer.js';
// StandardKeyboardEvent: 标准化键盘事件
import { StandardKeyboardEvent } from '../../../../../base/browser/keyboardEvent.js';
// IActionViewItemOptions: 操作视图项选项
import { IActionViewItemOptions } from '../../../../../base/browser/ui/actionbar/actionViewItems.js';
// alert: 屏幕阅读器通知
import { alert } from '../../../../../base/browser/ui/aria/aria.js';
// DropdownMenuActionViewItem: 下拉菜单操作视图项
import { DropdownMenuActionViewItem, IDropdownMenuActionViewItemOptions } from '../../../../../base/browser/ui/dropdown/dropdownActionViewItem.js';
// getDefaultHoverDelegate: 获取默认悬停代理
import { getDefaultHoverDelegate } from '../../../../../base/browser/ui/hover/hoverDelegateFactory.js';
// IListVirtualDelegate: 虚拟列表代理接口（计算项高度）
import { IListElementRenderDetails, IListVirtualDelegate } from '../../../../../base/browser/ui/list/list.js';
// ITreeRenderer: 树渲染器接口
import { ITreeNode, ITreeRenderer } from '../../../../../base/browser/ui/tree/tree.js';
// IAction: 操作接口
import { IAction } from '../../../../../base/common/actions.js';
// coalesce: 过滤空值；distinct: 去重
import { coalesce, distinct } from '../../../../../base/common/arrays.js';
// findLast: 从后向前查找
import { findLast } from '../../../../../base/common/arraysFind.js';
// Codicon: VS Code 图标库
import { Codicon } from '../../../../../base/common/codicons.js';
// toErrorMessage: 错误转消息
import { toErrorMessage } from '../../../../../base/common/errorMessage.js';
// canceledName: 取消操作的错误名称
import { canceledName } from '../../../../../base/common/errors.js';
// Emitter/Event: 事件系统
import { Emitter, Event } from '../../../../../base/common/event.js';
// FuzzyScore: 模糊匹配分数
import { FuzzyScore } from '../../../../../base/common/filters.js';
// IMarkdownString: Markdown 字符串接口
import { IMarkdownString, MarkdownString } from '../../../../../base/common/htmlContent.js';
// Iterable: 可迭代工具
import { Iterable } from '../../../../../base/common/iterator.js';
// KeyCode: 按键码
import { KeyCode } from '../../../../../base/common/keyCodes.js';
// Disposable: 资源释放基类
import { Disposable, DisposableStore, IDisposable, dispose, thenIfNotDisposed, toDisposable } from '../../../../../base/common/lifecycle.js';
// ResourceMap: 资源映射（以 URI 为键）
import { ResourceMap } from '../../../../../base/common/map.js';
// FileAccess/Schemas: 文件访问和 URI scheme
import { FileAccess, Schemas } from '../../../../../base/common/network.js';
// clamp: 数值范围限制
import { clamp } from '../../../../../base/common/numbers.js';
// ThemeIcon: 主题图标
import { ThemeIcon } from '../../../../../base/common/themables.js';
// URI: 统一资源标识符
import { URI } from '../../../../../base/common/uri.js';
// localize: 国际化函数
import { localize } from '../../../../../nls.js';
// ============================================================================
// 平台服务导入 - Platform Service Imports
// ============================================================================

// 菜单操作视图项相关
import { IMenuEntryActionViewItemOptions, createActionViewItem } from '../../../../../platform/actions/browser/menuEntryActionViewItem.js';
// MenuWorkbenchToolBar: 菜单工具栏
import { MenuWorkbenchToolBar } from '../../../../../platform/actions/browser/toolbar.js';
// MenuId/MenuItemAction: 菜单 ID 和菜单项操作
import { MenuId, MenuItemAction } from '../../../../../platform/actions/common/actions.js';
// ICommandService: 命令服务
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
// IConfigurationService: 配置服务
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
// IContextKeyService: 上下文键服务
import { IContextKeyService } from '../../../../../platform/contextkey/common/contextkey.js';
// IContextMenuService: 上下文菜单服务
import { IContextMenuService } from '../../../../../platform/contextview/browser/contextView.js';
// IHoverService: 悬停服务
import { IHoverService } from '../../../../../platform/hover/browser/hover.js';
// IInstantiationService: 实例化服务
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';
// ServiceCollection: 服务集合（用于创建子注入器）
import { ServiceCollection } from '../../../../../platform/instantiation/common/serviceCollection.js';
// ILogService: 日志服务
import { ILogService } from '../../../../../platform/log/common/log.js';
// IMarkdownRenderer: Markdown 渲染器接口
import { IMarkdownRenderer } from '../../../../../platform/markdown/browser/markdownRenderer.js';
// isDark: 判断是否深色主题
import { isDark } from '../../../../../platform/theme/common/theme.js';
// IThemeService: 主题服务
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
// ============================================================================
// 聊天模块导入 - Chat Module Imports
// ============================================================================

// IChatEntitlementService: 聊天权限服务
import { IChatEntitlementService } from '../../../../services/chat/common/chatEntitlementService.js';
// IWorkbenchIssueService: 问题报告服务
import { IWorkbenchIssueService } from '../../../issue/common/issue.js';
// CodiconActionViewItem: 图标操作视图项
import { CodiconActionViewItem } from '../../../notebook/browser/view/cellParts/cellActionView.js';
// annotateSpecialMarkdownContent: 注解特殊 Markdown 内容
import { annotateSpecialMarkdownContent } from '../../common/widget/annotations.js';
// checkModeOption: 检查模式选项
import { checkModeOption } from '../../common/chat.js';
// IChatAgentMetadata: 聊天代理元数据接口
import { IChatAgentMetadata } from '../../common/participants/chatAgents.js';
// ChatContextKeys: 聊天上下文键
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
// IChatTextEditGroup: 聊天文本编辑组
import { IChatTextEditGroup } from '../../common/model/chatModel.js';
// chatSubcommandLeader: 子命令前导符（"/"）
import { chatSubcommandLeader } from '../../common/requestParser/chatParserTypes.js';
// 聊天服务相关类型（投票、错误、确认、工具调用等）
import { ChatAgentVoteDirection, ChatAgentVoteDownReason, ChatErrorLevel, IChatConfirmation, IChatContentReference, IChatElicitationRequest, IChatElicitationRequestSerialized, IChatExtensionsContent, IChatFollowup, IChatMarkdownContent, IChatMcpServersStarting, IChatMultiDiffData, IChatPullRequestContent, IChatTask, IChatTaskSerialized, IChatThinkingPart, IChatToolInvocation, IChatToolInvocationSerialized, IChatTreeData, IChatUndoStop, isChatFollowup } from '../../common/chatService/chatService.js';
// localChatSessionType: 本地聊天会话类型
import { localChatSessionType } from '../../common/chatSessionsService.js';
// getChatSessionType: 获取聊天会话类型
import { getChatSessionType } from '../../common/model/chatUri.js';
// IChatRequestVariableEntry: 聊天请求变量条目
import { IChatRequestVariableEntry } from '../../common/attachments/chatVariableEntries.js';
// 聊天视图模型相关类型
import { IChatChangesSummaryPart, IChatCodeCitations, IChatErrorDetailsPart, IChatReferences, IChatRendererContent, IChatRequestViewModel, IChatResponseViewModel, IChatViewModel, isRequestVM, isResponseVM } from '../../common/model/chatViewModel.js';
// getNWords: 获取指定数量的单词（用于渐进式渲染）
import { getNWords } from '../../common/model/chatWordCounter.js';
// CodeBlockModelCollection: 代码块模型集合
import { CodeBlockModelCollection } from '../../common/widget/codeBlockModelCollection.js';
// 聊天常量（位置、配置、模式等）
import { ChatAgentLocation, ChatConfiguration, ChatModeKind, CollapsedToolsDisplayMode, ThinkingDisplayMode } from '../../common/constants.js';
// ============================================================================
// 聊天 UI 组件导入 - Chat UI Component Imports
// ============================================================================

// MarkUnhelpfulActionId: "标记为无帮助"操作 ID
import { MarkUnhelpfulActionId } from '../actions/chatTitleActions.js';
// ChatTreeItem: 聊天树项类型；各种接口定义
import { ChatTreeItem, IChatCodeBlockInfo, IChatFileTreeInfo, IChatListItemRendererOptions, IChatWidgetService } from '../chat.js';
// ChatAgentHover: 代理悬停组件
import { ChatAgentHover, getChatAgentHoverOptions } from './chatAgentHover.js';
// ChatContentMarkdownRenderer: 聊天内容 Markdown 渲染器
import { ChatContentMarkdownRenderer } from './chatContentMarkdownRenderer.js';

// ============================================================================
// 内容部件导入 - Content Part Imports
// 每种内容部件负责渲染特定类型的聊天内容
// ============================================================================

// ChatAgentCommandContentPart: 代理命令内容部件（斜杠命令标签）
import { ChatAgentCommandContentPart } from './chatContentParts/chatAgentCommandContentPart.js';
// ChatAnonymousRateLimitedPart: 匿名用户速率限制提示
import { ChatAnonymousRateLimitedPart } from './chatContentParts/chatAnonymousRateLimitedPart.js';
// ChatAttachmentsContentPart: 附件内容部件
import { ChatAttachmentsContentPart } from './chatContentParts/chatAttachmentsContentPart.js';
// ChatCheckpointFileChangesSummaryContentPart: 检查点文件更改摘要
import { ChatCheckpointFileChangesSummaryContentPart } from './chatContentParts/chatChangesSummaryPart.js';
// ChatCodeCitationContentPart: 代码引用内容部件
import { ChatCodeCitationContentPart } from './chatContentParts/chatCodeCitationContentPart.js';
// ChatCommandButtonContentPart: 命令按钮内容部件
import { ChatCommandButtonContentPart } from './chatContentParts/chatCommandContentPart.js';
// ChatConfirmationContentPart: 确认对话框内容部件
import { ChatConfirmationContentPart } from './chatContentParts/chatConfirmationContentPart.js';
// DiffEditorPool/EditorPool: 编辑器对象池（复用编辑器实例）
import { DiffEditorPool, EditorPool } from './chatContentParts/chatContentCodePools.js';
// IChatContentPart: 内容部件接口
import { IChatContentPart, IChatContentPartRenderContext } from './chatContentParts/chatContentParts.js';
// ChatElicitationContentPart: 引出内容部件（请求用户输入）
import { ChatElicitationContentPart } from './chatContentParts/chatElicitationContentPart.js';
// ChatErrorConfirmationContentPart: 错误确认内容部件
import { ChatErrorConfirmationContentPart } from './chatContentParts/chatErrorConfirmationPart.js';
// ChatErrorContentPart: 错误内容部件
import { ChatErrorContentPart } from './chatContentParts/chatErrorContentPart.js';
// ChatExtensionsContentPart: 扩展内容部件
import { ChatExtensionsContentPart } from './chatContentParts/chatExtensionsContentPart.js';
// ChatMarkdownContentPart: Markdown 内容部件
import { ChatMarkdownContentPart } from './chatContentParts/chatMarkdownContentPart.js';
// ChatMcpServersInteractionContentPart: MCP 服务器交互内容部件
import { ChatMcpServersInteractionContentPart } from './chatContentParts/chatMcpServersInteractionContentPart.js';
// ChatMultiDiffContentPart: 多文件差异内容部件
import { ChatMultiDiffContentPart } from './chatContentParts/chatMultiDiffContentPart.js';
// ChatProgressContentPart: 进度内容部件
import { ChatProgressContentPart, ChatWorkingProgressContentPart } from './chatContentParts/chatProgressContentPart.js';
// ChatPullRequestContentPart: PR 内容部件
import { ChatPullRequestContentPart } from './chatContentParts/chatPullRequestContentPart.js';
// ChatQuotaExceededPart: 配额超限内容部件
import { ChatQuotaExceededPart } from './chatContentParts/chatQuotaExceededPart.js';
// ChatUsedReferencesListContentPart: 使用的引用列表；CollapsibleListPool: 可折叠列表池
import { ChatCollapsibleListContentPart, ChatUsedReferencesListContentPart, CollapsibleListPool } from './chatContentParts/chatReferencesContentPart.js';
// ChatTaskContentPart: 任务内容部件
import { ChatTaskContentPart } from './chatContentParts/chatTaskContentPart.js';
// ChatTextEditContentPart: 文本编辑内容部件
import { ChatTextEditContentPart } from './chatContentParts/chatTextEditContentPart.js';
// ChatThinkingContentPart: AI 思考过程内容部件
import { ChatThinkingContentPart } from './chatContentParts/chatThinkingContentPart.js';
// ChatTreeContentPart: 文件树内容部件；TreePool: 树对象池
import { ChatTreeContentPart, TreePool } from './chatContentParts/chatTreeContentPart.js';
// ChatToolInvocationPart: 工具调用内容部件
import { ChatToolInvocationPart } from './chatContentParts/toolInvocationParts/chatToolInvocationPart.js';
// ChatMarkdownDecorationsRenderer: Markdown 装饰渲染器
import { ChatMarkdownDecorationsRenderer } from './chatContentParts/chatMarkdownDecorationsRenderer.js';
// ChatEditorOptions: 聊天编辑器选项
import { ChatEditorOptions } from './chatOptions.js';
// CodeBlockPart: 代码块部件；ChatCodeBlockContentProvider: 代码块内容提供者
import { ChatCodeBlockContentProvider, CodeBlockPart } from './chatContentParts/codeBlockPart.js';

// ============================================================================
// 常量和辅助函数 - Constants and Helpers
// ============================================================================

// DOM 创建辅助函数
const $ = dom.$;

// Copilot 用户名常量（用于隐藏头像）
const COPILOT_USERNAME = 'GitHub Copilot';

// ============================================================================
// 接口定义 - Interface Definitions
// ============================================================================

/**
 * IChatListItemTemplate - 聊天列表项模板接口
 *
 * 【功能说明】
 * 定义渲染聊天消息所需的所有 DOM 元素和服务引用。
 * 模板会被复用以提高性能（虚拟滚动）。
 *
 * 【模板复用机制】
 * 1. renderTemplate() 创建模板（一次性）
 * 2. renderElement() 使用模板渲染不同元素（多次）
 * 3. disposeElement() 清理元素数据（保留模板）
 * 4. disposeTemplate() 销毁模板（最终）
 */
export interface IChatListItemTemplate {
	// 当前渲染的元素
	currentElement?: ChatTreeItem;
	/**
	 * 当前模板中已渲染的内容部件。
	 * 注意：这些部件故意不添加到 elementDisposables 中，
	 * 它们在与下一个要渲染的内容进行 diff 后，在单独的周期中释放。
	 */
	renderedParts?: IChatContentPart[];
	// 行容器（消息的根元素）
	readonly rowContainer: HTMLElement;
	// 标题工具栏（可选）
	readonly titleToolbar?: MenuWorkbenchToolBar;
	// 头部容器（可选）
	readonly header?: HTMLElement;
	// 底部工具栏
	readonly footerToolbar: MenuWorkbenchToolBar;
	// 底部详情容器
	readonly footerDetailsContainer: HTMLElement;
	// 头像容器
	readonly avatarContainer: HTMLElement;
	// 用户名元素
	readonly username: HTMLElement;
	// 详情元素（如"正在工作..."）
	readonly detail: HTMLElement;
	// 内容值容器
	readonly value: HTMLElement;
	// 上下文键服务（作用域到此模板）
	readonly contextKeyService: IContextKeyService;
	// 实例化服务（作用域到此模板）
	readonly instantiationService: IInstantiationService;
	// 模板级别的可释放资源
	readonly templateDisposables: IDisposable;
	// 元素级别的可释放资源（每次渲染新元素时清理）
	readonly elementDisposables: DisposableStore;
	// 代理悬停组件
	readonly agentHover: ChatAgentHover;
	// 请求悬停区域
	readonly requestHover: HTMLElement;
	// 禁用遮罩层
	readonly disabledOverlay: HTMLElement;
	// 检查点工具栏
	readonly checkpointToolbar: MenuWorkbenchToolBar;
	// 检查点恢复工具栏
	readonly checkpointRestoreToolbar: MenuWorkbenchToolBar;
	// 检查点容器
	readonly checkpointContainer: HTMLElement;
	// 检查点恢复容器
	readonly checkpointRestoreContainer: HTMLElement;
}

/**
 * IItemHeightChangeParams - 项高度变化参数
 *
 * 用于通知列表某个元素的高度已更改
 */
interface IItemHeightChangeParams {
	element: ChatTreeItem;  // 高度变化的元素
	height: number;         // 新的高度值
}

// 强制详细布局跟踪（调试用）
const forceVerboseLayoutTracing = false
	// || Boolean("TRUE") // causes a linter warning so that it cannot be pushed
	;

/**
 * IChatRendererDelegate - 聊天渲染器代理接口
 *
 * 提供渲染器所需的外部信息和回调
 */
export interface IChatRendererDelegate {
	// 容器元素
	container: HTMLElement;
	// 获取列表长度
	getListLength(): number;
	// 获取当前聊天模式
	currentChatMode(): ChatModeKind;
	// 滚动事件（可选）
	readonly onDidScroll?: Event<void>;
}

// 最近响应的 CSS 类名
const mostRecentResponseClassName = 'chat-most-recent-response';

// ============================================================================
// 核心渲染器类 - Core Renderer Class
// ============================================================================

/**
 * ChatListItemRenderer - 聊天列表项渲染器
 *
 * 【功能说明】
 * 这是聊天界面的核心渲染器，负责将聊天消息（请求和响应）渲染为 DOM。
 * 实现了 ITreeRenderer 接口，与虚拟滚动列表配合工作。
 *
 * 【渲染流程】
 * 1. renderTemplate() - 创建可复用的 DOM 模板
 * 2. renderElement() - 将数据填充到模板中
 * 3. disposeElement() - 清理元素（保留模板供复用）
 * 4. disposeTemplate() - 完全销毁模板
 *
 * 【渐进式渲染】
 * 对于流式响应，使用渐进式渲染：
 * - 计算渲染速率（words/s）
 * - 定时器驱动逐步渲染
 * - 使用 diff 算法更新变化的部分
 *
 * 【对象池】
 * 使用多个对象池复用昂贵的组件：
 * - EditorPool - 代码编辑器池
 * - DiffEditorPool - 差异编辑器池
 * - TreePool - 文件树池
 * - CollapsibleListPool - 可折叠列表池
 */
export class ChatListItemRenderer extends Disposable implements ITreeRenderer<ChatTreeItem, FuzzyScore, IChatListItemTemplate> {
	// 渲染器 ID
	static readonly ID = 'item';

	// ---------- 数据映射 - Data Mappings ----------
	// 按响应 ID 存储代码块信息
	private readonly codeBlocksByResponseId = new Map<string, IChatCodeBlockInfo[]>();
	// 按编辑器 URI 存储代码块信息（用于快速查找）
	private readonly codeBlocksByEditorUri = new ResourceMap<IChatCodeBlockInfo>();
	// 按响应 ID 存储文件树信息
	private readonly fileTreesByResponseId = new Map<string, IChatFileTreeInfo[]>();
	// 按响应 ID 存储最后聚焦的文件树索引
	private readonly focusedFileTreesByResponseId = new Map<string, number>();
	// 按请求 ID 存储模板数据（用于更新特定消息）
	private readonly templateDataByRequestId = new Map<string, IChatListItemTemplate>();

	// ---------- 渲染器 - Renderers ----------
	// Markdown 内容渲染器
	private readonly chatContentMarkdownRenderer: IMarkdownRenderer;
	// Markdown 装饰渲染器（处理特殊语法）
	private readonly markdownDecorationsRenderer: ChatMarkdownDecorationsRenderer;

	// ---------- 事件 - Events ----------
	// 点击后续问题事件
	protected readonly _onDidClickFollowup = this._register(new Emitter<IChatFollowup>());
	readonly onDidClickFollowup: Event<IChatFollowup> = this._onDidClickFollowup.event;
	// 点击"不带代理/命令重新运行"事件
	private readonly _onDidClickRerunWithAgentOrCommandDetection = new Emitter<{ readonly sessionResource: URI; readonly requestId: string }>();
	readonly onDidClickRerunWithAgentOrCommandDetection = this._onDidClickRerunWithAgentOrCommandDetection.event;

	// 点击请求消息事件（用于编辑）
	private readonly _onDidClickRequest = this._register(new Emitter<IChatListItemTemplate>());
	readonly onDidClickRequest: Event<IChatListItemTemplate> = this._onDidClickRequest.event;
	// 重新渲染事件
	private readonly _onDidRerender = this._register(new Emitter<IChatListItemTemplate>());
	readonly onDidRerender: Event<IChatListItemTemplate> = this._onDidRerender.event;
	// 释放事件
	private readonly _onDidDispose = this._register(new Emitter<IChatListItemTemplate>());
	readonly onDidDispose: Event<IChatListItemTemplate> = this._onDidDispose.event;
	// 焦点移出事件
	private readonly _onDidFocusOutside = this._register(new Emitter<void>());
	readonly onDidFocusOutside: Event<void> = this._onDidFocusOutside.event;
	// 项高度变化事件（通知列表更新布局）
	protected readonly _onDidChangeItemHeight = this._register(new Emitter<IItemHeightChangeParams>());
	readonly onDidChangeItemHeight: Event<IItemHeightChangeParams> = this._onDidChangeItemHeight.event;

	// ---------- 对象池 - Object Pools ----------
	// 代码编辑器池
	private readonly _editorPool: EditorPool;
	// 工具调用专用编辑器池
	private readonly _toolEditorPool: EditorPool;
	// 差异编辑器池
	private readonly _diffEditorPool: DiffEditorPool;
	// 文件树池
	private readonly _treePool: TreePool;
	// 可折叠引用列表池
	private readonly _contentReferencesListPool: CollapsibleListPool;

	// ---------- 状态 - State ----------
	// 当前布局宽度
	private _currentLayoutWidth: number = 0;
	// 是否可见
	private _isVisible = true;
	// 可见性变化事件
	private _onDidChangeVisibility = this._register(new Emitter<boolean>());

	/**
	 * 工具调用专用的代码块模型集合
	 * 独立于 ChatViewModel 的集合，避免被覆盖
	 * TODO@roblourens 不应该使用 CodeBlockModelCollection
	 */
	private readonly _toolInvocationCodeBlockCollection: CodeBlockModelCollection;

	/**
	 * 已播报的工具进度键集合
	 * 防止屏幕阅读器重复播报已渲染的聊天进度
	 */
	private readonly _announcedToolProgressKeys = new Set<string>();

	/**
	 * 构造函数
	 *
	 * @param editorOptions - 编辑器选项配置
	 * @param rendererOptions - 渲染器选项
	 * @param delegate - 渲染器代理（提供容器、列表长度等信息）
	 * @param codeBlockModelCollection - 代码块模型集合
	 * @param overflowWidgetsDomNode - 溢出小部件容器（用于下拉菜单等）
	 * @param viewModel - 聊天视图模型
	 * @param instantiationService - 实例化服务（依赖注入）
	 * @param configService - 配置服务（依赖注入）
	 * @param logService - 日志服务（依赖注入）
	 * @param contextKeyService - 上下文键服务（依赖注入）
	 * @param themeService - 主题服务（依赖注入）
	 * @param commandService - 命令服务（依赖注入）
	 * @param hoverService - 悬停服务（依赖注入）
	 * @param chatWidgetService - 聊天小部件服务（依赖注入）
	 * @param chatEntitlementService - 聊天权限服务（依赖注入）
	 */
	constructor(
		editorOptions: ChatEditorOptions,
		private rendererOptions: IChatListItemRendererOptions,
		private readonly delegate: IChatRendererDelegate,
		private readonly codeBlockModelCollection: CodeBlockModelCollection,
		overflowWidgetsDomNode: HTMLElement | undefined,
		private viewModel: IChatViewModel | undefined,
		@IInstantiationService private readonly instantiationService: IInstantiationService,
		@IConfigurationService private readonly configService: IConfigurationService,
		@ILogService private readonly logService: ILogService,
		@IContextKeyService private readonly contextKeyService: IContextKeyService,
		@IThemeService private readonly themeService: IThemeService,
		@ICommandService private readonly commandService: ICommandService,
		@IHoverService private readonly hoverService: IHoverService,
		@IChatWidgetService private readonly chatWidgetService: IChatWidgetService,
		@IChatEntitlementService private readonly chatEntitlementService: IChatEntitlementService,
	) {
		super();

		// ---------- 初始化渲染器 ----------
		// 创建 Markdown 内容渲染器
		this.chatContentMarkdownRenderer = this.instantiationService.createInstance(ChatContentMarkdownRenderer);
		// 创建 Markdown 装饰渲染器
		this.markdownDecorationsRenderer = this.instantiationService.createInstance(ChatMarkdownDecorationsRenderer);

		// ---------- 初始化对象池 ----------
		// 代码编辑器池（用于代码块）
		this._editorPool = this._register(this.instantiationService.createInstance(EditorPool, editorOptions, delegate, overflowWidgetsDomNode, false));
		// 工具调用编辑器池（独立于主编辑器池）
		this._toolEditorPool = this._register(this.instantiationService.createInstance(EditorPool, editorOptions, delegate, overflowWidgetsDomNode, true));
		// 差异编辑器池（用于显示代码差异）
		this._diffEditorPool = this._register(this.instantiationService.createInstance(DiffEditorPool, editorOptions, delegate, overflowWidgetsDomNode, false));
		// 文件树池
		this._treePool = this._register(this.instantiationService.createInstance(TreePool, this._onDidChangeVisibility.event));
		// 可折叠引用列表池
		this._contentReferencesListPool = this._register(this.instantiationService.createInstance(CollapsibleListPool, this._onDidChangeVisibility.event, undefined, undefined));

		// 注册代码块内容提供者
		this._register(this.instantiationService.createInstance(ChatCodeBlockContentProvider));
		// 创建工具调用专用的代码块模型集合
		this._toolInvocationCodeBlockCollection = this._register(this.instantiationService.createInstance(CodeBlockModelCollection, 'tools'));
	}

	/**
	 * 更新渲染器选项
	 *
	 * 【功能说明】
	 * 动态更新渲染器的配置选项，使用展开运算符合并新旧选项。
	 * 这允许在运行时调整渲染行为，而不需要重新创建渲染器。
	 *
	 * @param options - 新的渲染选项，将与现有选项合并
	 */
	public updateOptions(options: IChatListItemRendererOptions): void {
		// 使用展开运算符合并选项，新选项覆盖旧选项
		this.rendererOptions = { ...this.rendererOptions, ...options };
	}

	/**
	 * 获取模板 ID（ITreeRenderer 接口要求）
	 *
	 * 【功能说明】
	 * 返回此渲染器的唯一标识符。虚拟列表使用此 ID 来：
	 * 1. 匹配元素类型与对应的渲染器
	 * 2. 复用正确类型的模板
	 *
	 * @returns 渲染器的静态 ID 字符串 "item"
	 */
	get templateId(): string {
		return ChatListItemRenderer.ID; // 返回静态 ID，用于模板复用机制
	}

	/**
	 * 获取所有正在使用的代码编辑器
	 *
	 * 【功能说明】
	 * 返回当前所有活跃的代码块编辑器实例。
	 * 包括普通代码块编辑器和工具调用中的编辑器。
	 *
	 * 【使用场景】
	 * - 检查是否有编辑器正在使用中
	 * - 遍历所有编辑器进行布局更新
	 * - 查找特定 URI 对应的编辑器
	 *
	 * @returns 所有正在使用的 CodeBlockPart 的可迭代对象
	 */
	editorsInUse(): Iterable<CodeBlockPart> {
		// 使用 Iterable.concat 合并两个对象池中正在使用的编辑器
		// _editorPool: 普通代码块使用的编辑器池
		// _toolEditorPool: 工具调用专用的编辑器池
		return Iterable.concat(this._editorPool.inUse(), this._toolEditorPool.inUse());
	}

	/**
	 * 跟踪布局调试信息
	 *
	 * 【功能说明】
	 * 输出布局相关的调试信息，用于排查渲染和布局问题。
	 * 根据 forceVerboseLayoutTracing 常量决定日志级别。
	 *
	 * 【日志级别】
	 * - forceVerboseLayoutTracing = true: 使用 info 级别（开发调试时使用）
	 * - forceVerboseLayoutTracing = false: 使用 trace 级别（生产环境）
	 *
	 * @param method - 调用此日志的方法名
	 * @param message - 要记录的调试消息
	 */
	private traceLayout(method: string, message: string) {
		if (forceVerboseLayoutTracing) {
			// 强制详细模式：使用 info 级别，在控制台中更容易看到
			this.logService.info(`ChatListItemRenderer#${method}: ${message}`);
		} else {
			// 正常模式：使用 trace 级别，避免日志污染
			this.logService.trace(`ChatListItemRenderer#${method}: ${message}`);
		}
	}

	/**
	 * 计算渐进式渲染速率（单位：words/s 每秒单词数）
	 *
	 * 【功能说明】
	 * 根据元素的内容更新计时信息，计算一个合适的渲染速率。
	 * 这个速率决定了流式响应时，每秒应该渲染多少个单词。
	 *
	 * 【速率策略】
	 * 1. 响应完成后：最低 80 words/s，最高 2000 words/s
	 *    - 响应完成后要快速显示剩余内容
	 * 2. 响应进行中：最低 5 words/s，最高 2000 words/s
	 *    - 正在流式传输时，跟随服务器速度
	 * 3. 无速率信息：默认 8 words/s
	 *    - 保守的默认值，适用于初始状态
	 *
	 * @param element - 聊天响应视图模型
	 * @returns 计算出的渲染速率（words/s）
	 */
	private getProgressiveRenderRate(element: IChatResponseViewModel): number {
		// 定义速率边界的枚举
		const enum Rate {
			Min = 5,    // 最小速率：5 words/s（避免渲染过慢）
			Max = 2000, // 最大速率：2000 words/s（避免渲染过快导致卡顿）
		}

		// 响应完成后的最小速率：80 words/s
		// 响应完成后需要快速显示剩余内容，所以最小值更高
		const minAfterComplete = 80;

		// 从元素的内容更新计时信息中获取隐含的单词加载速率
		// impliedWordLoadRate 是根据实际接收速度计算出来的
		const rate = element.contentUpdateTimings?.impliedWordLoadRate;

		// 响应已完成的情况
		if (element.isComplete) {
			if (typeof rate === 'number') {
				// 有速率信息：限制在 [minAfterComplete, Max] 范围内
				return clamp(rate, minAfterComplete, Rate.Max);
			} else {
				// 无速率信息：使用完成后的最小速率
				return minAfterComplete;
			}
		}

		// 响应进行中的情况
		if (typeof rate === 'number') {
			// 有速率信息：限制在 [Min, Max] 范围内
			return clamp(rate, Rate.Min, Rate.Max);
		}

		// 默认速率：8 words/s（保守值，用于初始状态）
		return 8;
	}

	/**
	 * 获取指定响应的所有代码块信息
	 *
	 * 【功能说明】
	 * 根据响应 ID 查找并返回该响应中包含的所有代码块信息。
	 * 用于代码块导航、复制、编辑等操作。
	 *
	 * @param response - 聊天响应视图模型
	 * @returns 代码块信息数组，如果没有则返回空数组
	 */
	getCodeBlockInfosForResponse(response: IChatResponseViewModel): IChatCodeBlockInfo[] {
		// 从映射中获取代码块信息
		const codeBlocks = this.codeBlocksByResponseId.get(response.id);
		// 如果不存在则返回空数组（避免返回 undefined）
		return codeBlocks ?? [];
	}

	/**
	 * 更新视图模型引用
	 *
	 * 【功能说明】
	 * 当聊天会话切换或重置时，更新渲染器持有的视图模型引用。
	 * 同时清空已播报的工具进度键，避免重复播报。
	 *
	 * @param viewModel - 新的聊天视图模型，可以为 undefined
	 */
	updateViewModel(viewModel: IChatViewModel | undefined): void {
		// 更新视图模型引用
		this.viewModel = viewModel;
		// 清空已播报的工具进度键，新会话需要重新播报
		this._announcedToolProgressKeys.clear();
	}

	/**
	 * 根据编辑器 URI 获取代码块信息
	 *
	 * 【功能说明】
	 * 通过编辑器的 URI 快速查找对应的代码块信息。
	 * 这对于在编辑器中执行操作时获取上下文很有用。
	 *
	 * @param uri - 编辑器的 URI
	 * @returns 代码块信息，如果不存在则返回 undefined
	 */
	getCodeBlockInfoForEditor(uri: URI): IChatCodeBlockInfo | undefined {
		// 使用 ResourceMap 通过 URI 查找
		return this.codeBlocksByEditorUri.get(uri);
	}

	/**
	 * 获取指定响应的所有文件树信息
	 *
	 * 【功能说明】
	 * 根据响应 ID 查找并返回该响应中包含的所有文件树信息。
	 * 文件树用于展示 AI 操作的文件结构。
	 *
	 * @param response - 聊天响应视图模型
	 * @returns 文件树信息数组，如果没有则返回空数组
	 */
	getFileTreeInfosForResponse(response: IChatResponseViewModel): IChatFileTreeInfo[] {
		// 从映射中获取文件树信息
		const fileTrees = this.fileTreesByResponseId.get(response.id);
		// 如果不存在则返回空数组
		return fileTrees ?? [];
	}

	/**
	 * 获取指定响应中最后获得焦点的文件树
	 *
	 * 【功能说明】
	 * 返回用户最后与之交互的文件树，用于键盘导航等场景。
	 * 通过跟踪焦点索引来确定用户最后操作的树。
	 *
	 * @param response - 聊天响应视图模型
	 * @returns 最后焦点的文件树信息，如果不存在则返回 undefined
	 */
	getLastFocusedFileTreeForResponse(response: IChatResponseViewModel): IChatFileTreeInfo | undefined {
		// 获取该响应的所有文件树
		const fileTrees = this.fileTreesByResponseId.get(response.id);
		// 获取最后焦点的文件树索引
		const lastFocusedFileTreeIndex = this.focusedFileTreesByResponseId.get(response.id);
		// 检查文件树列表和索引是否有效
		if (fileTrees?.length && lastFocusedFileTreeIndex !== undefined && lastFocusedFileTreeIndex < fileTrees.length) {
			// 返回最后焦点的文件树
			return fileTrees[lastFocusedFileTreeIndex];
		}
		// 没有有效的焦点树
		return undefined;
	}

	/**
	 * 根据请求 ID 获取模板数据
	 *
	 * 【功能说明】
	 * 通过请求 ID 获取对应的渲染模板数据。
	 * 用于更新特定消息的渲染状态。
	 *
	 * 【注意事项】
	 * - 如果模板当前渲染的元素 ID 不匹配，会清理过时的映射
	 * - 返回 undefined 表示找不到匹配的模板
	 *
	 * @param requestId - 请求 ID（可选）
	 * @returns 模板数据，如果不存在或不匹配则返回 undefined
	 */
	getTemplateDataForRequestId(requestId?: string): IChatListItemTemplate | undefined {
		// 如果没有提供请求 ID，直接返回 undefined
		if (!requestId) {
			return undefined;
		}
		// 从映射中获取模板数据
		const templateData = this.templateDataByRequestId.get(requestId);
		// 检查模板当前渲染的元素是否匹配请求 ID
		if (templateData && templateData.currentElement?.id === requestId) {
			// 匹配，返回模板数据
			return templateData;
		}
		// 如果模板存在但不匹配，清理过时的映射
		if (templateData) {
			this.templateDataByRequestId.delete(requestId);
		}
		return undefined;
	}

	/**
	 * 设置渲染器的可见性
	 *
	 * 【功能说明】
	 * 当聊天面板被显示或隐藏时调用。
	 * 可见性状态影响渐进式渲染是否继续。
	 *
	 * @param visible - 是否可见
	 */
	setVisible(visible: boolean): void {
		// 更新可见性状态
		this._isVisible = visible;
		// 触发可见性变化事件，通知对象池等组件
		this._onDidChangeVisibility.fire(visible);
	}

	/**
	 * 更新布局宽度
	 *
	 * 【功能说明】
	 * 当容器宽度变化时调用，更新所有使用中的编辑器布局。
	 * 宽度会减去 40px 的 padding。
	 *
	 * 【性能优化】
	 * 只在宽度实际变化时才更新编辑器，避免不必要的重新布局。
	 *
	 * @param width - 新的容器宽度
	 */
	layout(width: number): void {
		// 计算内容宽度：减去 padding（40px）
		const newWidth = width - 40; // padding
		// 只在宽度变化时才更新（性能优化）
		if (newWidth !== this._currentLayoutWidth) {
			// 更新当前布局宽度
			this._currentLayoutWidth = newWidth;
			// 更新所有使用中的普通代码编辑器的布局
			for (const editor of this._editorPool.inUse()) {
				editor.layout(this._currentLayoutWidth);
			}
			// 更新所有使用中的工具编辑器的布局
			for (const toolEditor of this._toolEditorPool.inUse()) {
				toolEditor.layout(this._currentLayoutWidth);
			}
			// 更新所有使用中的差异编辑器的布局
			for (const diffEditor of this._diffEditorPool.inUse()) {
				diffEditor.layout(this._currentLayoutWidth);
			}
		}
	}

	/**
	 * 创建可复用的 DOM 模板（ITreeRenderer 接口要求）
	 *
	 * 【功能说明】
	 * 创建聊天消息项的 DOM 模板结构。这个模板会被复用以
	 * 渲染不同的消息，提高性能（虚拟列表的核心优化）。
	 *
	 * 【DOM 结构】
	 * container
	 *   ├── .chat-row-disabled-overlay     // 禁用遮罩层
	 *   └── .interactive-item-container    // 行容器
	 *       ├── .request-hover                // 请求悬停区域
	 *       ├── .checkpoint-container         // 检查点容器
	 *       ├── .header                        // 头部（头像、用户名、详情）
	 *       │   ├── .user
	 *       │   │   ├── .avatar-container
	 *       │   │   ├── h3.username
	 *       │   │   └── .detail-container
	 *       ├── .value                         // 内容区域
	 *       ├── .chat-footer-toolbar           // 底部工具栏
	 *       └── .checkpoint-restore-container  // 检查点恢复容器
	 *
	 * 【渲染样式】
	 * - 默认样式：标准布局
	 * - compact：紧凑布局
	 * - minimal：最小化布局（两列式）
	 *
	 * @param container - 模板的根容器元素
	 * @returns 创建的模板数据对象
	 */
	renderTemplate(container: HTMLElement): IChatListItemTemplate {
		// 创建模板级别的可释放资源存储
		// 这些资源会在模板销毁时一起释放
		const templateDisposables = new DisposableStore();

		// 创建禁用遮罩层：当消息被禁用（如编辑时）显示
		const disabledOverlay = dom.append(container, $('.chat-row-disabled-overlay'));

		// 创建行容器：整个消息项的主容器
		const rowContainer = dom.append(container, $('.interactive-item-container'));

		// 如果是紧凑模式，添加相应的 CSS 类
		if (this.rendererOptions.renderStyle === 'compact') {
			rowContainer.classList.add('interactive-item-compact');
		}

		// 初始化各个容器的父元素引用
		// 这些会根据渲染样式进行调整
		let headerParent = rowContainer;        // 头部的父元素
		let valueParent = rowContainer;         // 内容的父元素
		let detailContainerParent: HTMLElement | undefined; // 详情的父元素

		// 最小化模式的特殊布局
		if (this.rendererOptions.renderStyle === 'minimal') {
			// 添加紧凑和最小化样式类
			rowContainer.classList.add('interactive-item-compact');
			rowContainer.classList.add('minimal');

			// 最小化模式的两列布局结构：
			// -----------------------------------------------------
			//  icon | details      左列放图标，右列放内容
			//       | references
			//       | value
			// -----------------------------------------------------
			const lhsContainer = dom.append(rowContainer, $('.column.left'));  // 左列容器
			const rhsContainer = dom.append(rowContainer, $('.column.right')); // 右列容器

			// 调整父元素引用
			headerParent = lhsContainer;           // 头部（头像）放在左列
			detailContainerParent = rhsContainer;  // 详情放在右列
			valueParent = rhsContainer;            // 内容放在右列
		}

		// 创建头部容器
		const header = dom.append(headerParent, $('.header'));

		// 创建作用域化的上下文键服务
		// 每个模板有自己的上下文键作用域，用于控制菜单和命令的可用性
		const contextKeyService = templateDisposables.add(this.contextKeyService.createScoped(rowContainer));

		// 创建子实例化服务，继承作用域化的上下文键服务
		// 这样在此模板中创建的组件都会使用正确的上下文
		const scopedInstantiationService = templateDisposables.add(this.instantiationService.createChild(new ServiceCollection([IContextKeyService, contextKeyService])));

		// 创建请求悬停区域：鼠标悬停在请求消息上时显示的工具栏容器
		const requestHover = dom.append(rowContainer, $('.request-hover'));

		// 标题工具栏：显示在消息标题位置的操作按钮
		let titleToolbar: MenuWorkbenchToolBar | undefined;

		// 如果配置了不显示头部，则隐藏头部
		if (this.rendererOptions.noHeader) {
			header.classList.add('hidden');
		} else {
			// 创建标题工具栏，使用 ChatMessageTitle 菜单
			titleToolbar = templateDisposables.add(scopedInstantiationService.createInstance(MenuWorkbenchToolBar, requestHover, MenuId.ChatMessageTitle, {
				menuOptions: {
					shouldForwardArgs: true  // 将上下文传递给菜单项
				},
				toolbarOptions: {
					// 如果子菜单只有一个操作，则内联显示而不是下拉
					shouldInlineSubmenu: submenu => submenu.actions.length <= 1
				},
			}));
		}

		// 初始化时隐藏悬停区域
		this.hoverHidden(requestHover);

		// ============================================================
		// 检查点容器：用于显示和管理会话检查点
		// ============================================================
		const checkpointContainer = dom.append(rowContainer, $('.checkpoint-container'));

		// 检查点图标容器
		const codiconContainer = dom.append(checkpointContainer, $('.codicon-container'));
		// 添加书签图标（代表检查点）
		dom.append(codiconContainer, $('span.codicon.codicon-bookmark'));

		// 创建检查点工具栏，使用 ChatMessageCheckpoint 菜单
		const checkpointToolbar = templateDisposables.add(scopedInstantiationService.createInstance(MenuWorkbenchToolBar, checkpointContainer, MenuId.ChatMessageCheckpoint, {
			// 自定义操作视图项提供器
			actionViewItemProvider: (action, options) => {
				if (action instanceof MenuItemAction) {
					// 使用 Codicon 图标样式的操作按钮
					return this.instantiationService.createInstance(CodiconActionViewItem, action, { hoverDelegate: options.hoverDelegate });
				}
				return undefined;
			},
			renderDropdownAsChildElement: true,  // 下拉菜单作为子元素渲染
			menuOptions: {
				shouldForwardArgs: true  // 传递上下文参数
			},
			toolbarOptions: {
				// 子菜单只有一个操作时内联显示
				shouldInlineSubmenu: submenu => submenu.actions.length <= 1
			},
		}));

		// 添加检查点分隔线
		dom.append(checkpointContainer, $('.checkpoint-divider'));

		// ============================================================
		// 用户信息区域：头像、用户名、详情
		// ============================================================
		const user = dom.append(header, $('.user'));

		// 头像容器
		const avatarContainer = dom.append(user, $('.avatar-container'));

		// 用户名元素（h3 标签）
		const username = dom.append(user, $('h3.username'));
		username.tabIndex = 0;  // 可以通过 Tab 键聚焦（辅助功能）

		// 详情容器：显示状态信息（如"正在工作..."）
		const detailContainer = dom.append(detailContainerParent ?? user, $('span.detail-container'));
		const detail = dom.append(detailContainer, $('span.detail'));
		// 添加动画省略号（...）
		dom.append(detailContainer, $('span.chat-animated-ellipsis'));

		// ============================================================
		// 内容区域：渲染消息的实际内容
		// ============================================================
		const value = dom.append(valueParent, $('.value'));

		// 创建元素级别的可释放资源存储
		// 这些资源会在每次渲染新元素时清理
		const elementDisposables = new DisposableStore();

		// ============================================================
		// 底部工具栏：赞/踩、复制等操作
		// ============================================================
		const footerToolbarContainer = dom.append(rowContainer, $('.chat-footer-toolbar'));

		// 如果配置了不显示底部，则隐藏
		if (this.rendererOptions.noFooter) {
			footerToolbarContainer.classList.add('hidden');
		}

		// 创建底部工具栏，使用 ChatMessageFooter 菜单
		const footerToolbar = templateDisposables.add(scopedInstantiationService.createInstance(MenuWorkbenchToolBar, footerToolbarContainer, MenuId.ChatMessageFooter, {
			eventDebounceDelay: 0,  // 不防抖，立即响应
			menuOptions: {
				shouldForwardArgs: true,    // 传递上下文参数
				renderShortTitle: true      // 渲染短标题
			},
			toolbarOptions: {
				// 子菜单只有一个操作时内联显示
				shouldInlineSubmenu: submenu => submenu.actions.length <= 1
			},
			// 自定义操作视图项提供器
			actionViewItemProvider: (action: IAction, options: IActionViewItemOptions) => {
				// 对于"标记为无帮助"操作，使用特殊的下拉按钮
				if (action instanceof MenuItemAction && action.item.id === MarkUnhelpfulActionId) {
					return scopedInstantiationService.createInstance(ChatVoteDownButton, action, options as IMenuEntryActionViewItemOptions);
				}
				// 其他操作使用默认的操作视图项
				return createActionViewItem(scopedInstantiationService, action, options);
			}
		}));

		// 在工具栏内部插入详情容器（显示响应结果详情）
		const footerDetailsContainer = dom.append(footerToolbar.getElement(), $('.chat-footer-details'));
		footerDetailsContainer.tabIndex = 0;  // 可以通过 Tab 键聚焦

		// ============================================================
		// 检查点恢复容器：显示检查点已恢复的状态
		// ============================================================
		const checkpointRestoreContainer = dom.append(rowContainer, $('.checkpoint-restore-container'));

		// 恢复图标容器
		const codiconRestoreContainer = dom.append(checkpointRestoreContainer, $('.codicon-container'));
		// 添加书签图标
		dom.append(codiconRestoreContainer, $('span.codicon.codicon-bookmark'));

		// 添加"检查点已恢复"标签文本
		const label = dom.append(checkpointRestoreContainer, $('span.checkpoint-label-text'));
		label.textContent = localize('checkpointRestore', 'Checkpoint Restored');

		// 创建检查点恢复工具栏，使用 ChatMessageRestoreCheckpoint 菜单
		const checkpointRestoreToolbar = templateDisposables.add(scopedInstantiationService.createInstance(MenuWorkbenchToolBar, checkpointRestoreContainer, MenuId.ChatMessageRestoreCheckpoint, {
			// 自定义操作视图项提供器
			actionViewItemProvider: (action, options) => {
				if (action instanceof MenuItemAction) {
					// 使用 Codicon 图标样式的操作按钮
					return this.instantiationService.createInstance(CodiconActionViewItem, action, { hoverDelegate: options.hoverDelegate });
				}
				return undefined;
			},
			renderDropdownAsChildElement: true,  // 下拉菜单作为子元素渲染
			menuOptions: {
				shouldForwardArgs: true  // 传递上下文参数
			},
			toolbarOptions: {
				// 子菜单只有一个操作时内联显示
				shouldInlineSubmenu: submenu => submenu.actions.length <= 1
			},
		}));

		// 添加检查点恢复分隔线
		dom.append(checkpointRestoreContainer, $('.checkpoint-divider'));


		// ============================================================
		// 代理悬停组件：显示 AI 代理的详细信息
		// ============================================================
		const agentHover = templateDisposables.add(this.instantiationService.createInstance(ChatAgentHover));

		// 悬停内容提供函数：返回代理悬停组件的 DOM 节点
		const hoverContent = () => {
			// 只在响应消息且有非默认代理时显示悬停
			if (isResponseVM(template.currentElement) && template.currentElement.agent && !template.currentElement.agent.isDefault) {
				// 设置要显示的代理 ID
				agentHover.setAgent(template.currentElement.agent.id);
				return agentHover.domNode;
			}
			return undefined;
		};

		// 获取代理悬停选项（包括操作按钮等）
		const hoverOptions = getChatAgentHoverOptions(() => isResponseVM(template.currentElement) ? template.currentElement.agent : undefined, this.commandService);

		// 设置托管悬停：鼠标悬停在用户区域时显示代理信息
		templateDisposables.add(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), user, hoverContent, hoverOptions));

		// 添加键盘事件监听：支持通过键盘打开/关闭悬停
		templateDisposables.add(dom.addDisposableListener(user, dom.EventType.KEY_DOWN, e => {
			const ev = new StandardKeyboardEvent(e);
			// 空格或回车键：打开悬停
			if (ev.equals(KeyCode.Space) || ev.equals(KeyCode.Enter)) {
				const content = hoverContent();
				if (content) {
					// 显示即时悬停，并捕获焦点
					this.hoverService.showInstantHover({ content, target: user, trapFocus: true, actions: hoverOptions.actions }, true);
				}
				// ESC 键：关闭悬停
			} else if (ev.equals(KeyCode.Escape)) {
				this.hoverService.hideHover();
			}
		}));

		// ============================================================
		// 创建并返回模板对象
		// ============================================================
		// 将所有创建的 DOM 元素和服务引用打包成模板对象
		const template: IChatListItemTemplate = {
			header,                        // 头部容器
			avatarContainer,               // 头像容器
			requestHover,                  // 请求悬停区域
			username,                      // 用户名元素
			detail,                        // 详情元素
			value,                         // 内容容器
			rowContainer,                  // 行容器
			elementDisposables,            // 元素级别可释放资源
			templateDisposables,           // 模板级别可释放资源
			contextKeyService,             // 作用域化上下文键服务
			instantiationService: scopedInstantiationService,  // 作用域化实例化服务
			agentHover,                    // 代理悬停组件
			titleToolbar,                  // 标题工具栏
			footerToolbar,                 // 底部工具栏
			footerDetailsContainer,        // 底部详情容器
			disabledOverlay,               // 禁用遮罩层
			checkpointToolbar,             // 检查点工具栏
			checkpointRestoreToolbar,      // 检查点恢复工具栏
			checkpointContainer,           // 检查点容器
			checkpointRestoreContainer     // 检查点恢复容器
		};

		// 添加禁用遮罩层的点击事件监听
		// 当用户点击被禁用的消息时，触发焦点移出事件
		templateDisposables.add(dom.addDisposableListener(disabledOverlay, dom.EventType.CLICK, e => {
			// 如果没有在编辑模式，不处理
			if (!this.viewModel?.editing) {
				return;
			}
			const current = template.currentElement;
			// 如果是当前正在编辑的元素，不处理
			if (!current || current.id === this.viewModel.editing.id) {
				return;
			}

			// 如果遮罩层处于禁用状态，阻止默认行为并触发焦点移出事件
			if (disabledOverlay.classList.contains('disabled')) {
				e.preventDefault();      // 阻止默认行为
				e.stopPropagation();    // 阻止事件冒泡
				this._onDidFocusOutside.fire();  // 触发焦点移出事件
			}
		}));

		// 返回创建的模板对象
		return template;
	}

	/**
	 * 渲染元素（ITreeRenderer 接口要求）
	 *
	 * 【功能说明】
	 * 将数据元素渲染到模板中。这是虚拟列表的核心方法，
	 * 当元素进入可视区域时被调用。
	 *
	 * @param node - 树节点，包含要渲染的元素
	 * @param index - 元素在列表中的索引
	 * @param templateData - 要使用的模板数据
	 */
	renderElement(node: ITreeNode<ChatTreeItem, FuzzyScore>, index: number, templateData: IChatListItemTemplate): void {
		// 委托给 renderChatTreeItem 处理实际渲染
		this.renderChatTreeItem(node.element, index, templateData);
	}

	/**
	 * 清理已渲染的内容部件
	 *
	 * 【功能说明】
	 * 释放模板中所有已渲染的内容部件，并清空内容容器。
	 * 当模板要渲染不同元素时调用。
	 *
	 * @param templateData - 要清理的模板数据
	 */
	private clearRenderedParts(templateData: IChatListItemTemplate): void {
		// 如果有已渲染的部件
		if (templateData.renderedParts) {
			// 释放所有非空的部件（coalesce 过滤掉 null/undefined）
			dispose(coalesce(templateData.renderedParts));
			// 清空引用
			templateData.renderedParts = undefined;
			// 清空内容容器的 DOM
			dom.clearNode(templateData.value);
		}
	}

	/**
	 * 渲染聊天树项（核心渲染方法）
	 *
	 * 【功能说明】
	 * 将聊天元素（请求或响应）渲染到模板中。
	 * 这是聊天界面渲染的核心入口点。
	 *
	 * 【渲染流程】
	 * 1. 检查模板是否需要清理（渲染不同元素时）
	 * 2. 设置上下文键（控制菜单和命令可用性）
	 * 3. 渲染头部（头像、用户名）
	 * 4. 渲染内容（根据是否流式选择渐进式或立即渲染）
	 *
	 * @param element - 要渲染的聊天元素（请求或响应）
	 * @param index - 元素在列表中的索引
	 * @param templateData - 要使用的模板数据
	 */
	renderChatTreeItem(element: ChatTreeItem, index: number, templateData: IChatListItemTemplate): void {
		// ============================================================
		// 模板复用检查：如果渲染不同元素，需要清理之前的内容
		// ============================================================
		if (templateData.currentElement && templateData.currentElement.id !== element.id) {
			// 记录日志：渲染不同元素到同一模板
			this.traceLayout('renderChatTreeItem', `Rendering a different element into the template, index=${index}`);
			// 清理之前渲染的内容部件
			this.clearRenderedParts(templateData);

			// 清理过时的模板映射
			const mappedTemplateData = this.templateDataByRequestId.get(templateData.currentElement.id);
			if (mappedTemplateData && (mappedTemplateData.currentElement?.id !== templateData.currentElement.id)) {
				this.templateDataByRequestId.delete(templateData.currentElement.id);
			}
		}

		// ============================================================
		// 更新模板状态
		// ============================================================
		// 记录当前渲染的元素
		templateData.currentElement = element;
		// 建立元素 ID 到模板的映射，方便后续查找
		this.templateDataByRequestId.set(element.id, templateData);

		// 确定元素类型：请求、响应或欢迎消息
		const kind = isRequestVM(element) ? 'request' :
			isResponseVM(element) ? 'response' :
				'welcome';
		// 记录渲染日志
		this.traceLayout('renderElement', `${kind}, index=${index}`);

		// ============================================================
		// 设置上下文键：控制菜单和命令的可用性
		// ============================================================
		// 设置是否为响应消息
		ChatContextKeys.isResponse.bindTo(templateData.contextKeyService).set(isResponseVM(element));
		// 设置当前项的 ID
		ChatContextKeys.itemId.bindTo(templateData.contextKeyService).set(element.id);
		// 设置是否为请求消息
		ChatContextKeys.isRequest.bindTo(templateData.contextKeyService).set(isRequestVM(element));
		// 设置是否检测到代理或斜杠命令
		ChatContextKeys.responseDetectedAgentCommand.bindTo(templateData.contextKeyService).set(isResponseVM(element) && element.agentOrSlashCommandDetected);

		// 对于响应消息，设置额外的上下文键
		if (isResponseVM(element)) {
			// 设置是否支持问题报告
			ChatContextKeys.responseSupportsIssueReporting.bindTo(templateData.contextKeyService).set(!!element.agent?.metadata.supportIssueReporting);
			// 设置投票状态：'up'(赞)、'down'(踩)或空字符串
			ChatContextKeys.responseVote.bindTo(templateData.contextKeyService).set(element.vote === ChatAgentVoteDirection.Up ? 'up' : element.vote === ChatAgentVoteDirection.Down ? 'down' : '');
		} else {
			// 非响应消息时清空投票状态
			ChatContextKeys.responseVote.bindTo(templateData.contextKeyService).set('');
		}

		// ============================================================
		// 设置工具栏上下文
		// ============================================================
		// 设置标题工具栏的上下文（用于菜单操作）
		if (templateData.titleToolbar) {
			templateData.titleToolbar.context = element;
		}
		// 设置底部工具栏的上下文
		templateData.footerToolbar.context = element;

		// ============================================================
		// 渲染底部详情（如果有）
		// ============================================================
		if (isResponseVM(element) && element.result?.details) {
			// 显示响应结果详情
			templateData.footerDetailsContainer.textContent = element.result.details;
			templateData.footerDetailsContainer.classList.remove('hidden');
		} else {
			// 隐藏详情容器
			templateData.footerDetailsContainer.classList.add('hidden');
		}

		// 设置是否有错误
		ChatContextKeys.responseHasError.bindTo(templateData.contextKeyService).set(isResponseVM(element) && !!element.errorDetails);
		// 检查响应是否被过滤（内容安全过滤）
		const isFiltered = !!(isResponseVM(element) && element.errorDetails?.responseIsFiltered);
		ChatContextKeys.responseIsFiltered.bindTo(templateData.contextKeyService).set(isFiltered);

		// ============================================================
		// 设置行容器的 CSS 类
		// ============================================================
		// 获取聊天小部件的位置
		const location = this.chatWidgetService.getWidgetBySessionResource(element.sessionResource)?.location;
		// 编辑会话样式（在聊天面板中）
		templateData.rowContainer.classList.toggle('editing-session', location === ChatAgentLocation.Chat);
		// 交互请求样式
		templateData.rowContainer.classList.toggle('interactive-request', isRequestVM(element));
		// 交互响应样式
		templateData.rowContainer.classList.toggle('interactive-response', isResponseVM(element));
		// 检查是否应该在响应底部显示进度消息
		const progressMessageAtBottomOfResponse = checkModeOption(this.delegate.currentChatMode(), this.rendererOptions.progressMessageAtBottomOfResponse);
		// 显示详细进度样式（响应未完成且无进度消息时）
		templateData.rowContainer.classList.toggle('show-detail-progress', isResponseVM(element) && !element.isComplete && !element.progressMessages.length && !progressMessageAtBottomOfResponse);

		// ============================================================
		// 渲染头像
		// ============================================================
		if (!this.rendererOptions.noHeader) {
			this.renderAvatar(element, templateData);
		}

		// ============================================================
		// 渲染用户名
		// ============================================================
		templateData.username.textContent = element.username;
		// 如果是 Copilot，隐藏用户名和头像（简化界面）
		templateData.username.classList.toggle('hidden', element.username === COPILOT_USERNAME);
		templateData.avatarContainer.classList.toggle('hidden', element.username === COPILOT_USERNAME);

		// 隐藏请求悬停区域
		this.hoverHidden(templateData.requestHover);
		// 清空详情元素
		dom.clearNode(templateData.detail);

		// ============================================================
		// 渲染详情（仅对响应消息）
		// ============================================================
		if (isResponseVM(element)) {
			this.renderDetail(element, templateData);
		}

		// ============================================================
		// 检查点功能配置
		// ============================================================
		// 设置检查点工具栏的上下文
		templateData.checkpointToolbar.context = element;
		// 检查检查点功能是否启用
		const checkpointEnabled = this.configService.getValue<boolean>(ChatConfiguration.CheckpointsEnabled)
			&& (this.rendererOptions.restorable ?? true);

		// 检查点容器只在请求消息且功能启用时显示
		templateData.checkpointContainer.classList.toggle('hidden', isResponseVM(element) || !(checkpointEnabled));

		// 检查点恢复容器只在以下条件下显示：
		// 1. 有检查点
		// 2. 没有在编辑模式
		// 3. 是列表中的最后一项
		const shouldShowRestore = this.viewModel?.model.checkpoint && !this.viewModel?.editing && (index === this.delegate.getListLength() - 1);
		templateData.checkpointRestoreContainer.classList.toggle('hidden', !(shouldShowRestore && checkpointEnabled));

		// ============================================================
		// 编辑模式处理
		// ============================================================
		// 检查当前元素是否正在被编辑
		const editing = element.id === this.viewModel?.editing?.id;
		// 检查编辑模式是否为"输入框"模式
		const isInput = this.configService.getValue<string>('chat.editRequests') === 'input';

		// 设置禁用遮罩层状态（当元素应被阻止且不在编辑时）
		templateData.disabledOverlay.classList.toggle('disabled', element.shouldBeBlocked && !editing && this.viewModel?.editing !== undefined);
		// 设置编辑样式（非输入框模式）
		templateData.rowContainer.classList.toggle('editing', editing && !isInput);
		// 设置输入框编辑样式
		templateData.rowContainer.classList.toggle('editing-input', editing && isInput);
		// 设置请求悬停区域的编辑样式
		templateData.requestHover.classList.toggle('editing', editing && isInput);
		// 请求悬停区域的显示/隐藏状态
		templateData.requestHover.classList.toggle('hidden', (!!this.viewModel?.editing && !editing) || isResponseVM(element));
		// 悬停模式时展开
		templateData.requestHover.classList.toggle('expanded', this.configService.getValue<string>('chat.editRequests') === 'hover');
		// 检查点启用样式
		templateData.requestHover.classList.toggle('checkpoints-enabled', checkpointEnabled);

		// 添加行容器的点击事件监听
		// 当在编辑模式下点击其他行时，触发焦点移出事件
		templateData.elementDisposables.add(dom.addStandardDisposableListener(templateData.rowContainer, dom.EventType.CLICK, (e) => {
			const current = templateData.currentElement;
			// 如果正在编辑且点击的不是正在编辑的行
			if (current && this.viewModel?.editing && current.id !== this.viewModel.editing.id) {
				e.stopPropagation();  // 阻止事件冒泡
				e.preventDefault();   // 阻止默认行为
				this._onDidFocusOutside.fire();  // 触发焦点移出事件
			}
		}));

		// 遮罩层点击监听已移除：在取消任意行模式下遮罩层不可交互

		// hack @joaomoreno - 向上遍历多层父元素设置 request 类
		templateData.rowContainer.parentElement?.parentElement?.parentElement?.classList.toggle('request', isRequestVM(element));
		// 设置最新响应样式（列表中的最后一项）
		templateData.rowContainer.classList.toggle(mostRecentResponseClassName, index === this.delegate.getListLength() - 1);
		// 设置确认消息样式
		templateData.rowContainer.classList.toggle('confirmation-message', isRequestVM(element) && !!element.confirmation);

		// TODO: @justschen 决定是否要为请求隐藏头部
		const shouldShowHeader = isResponseVM(element) && !this.rendererOptions.noHeader;
		templateData.header?.classList.toggle('header-disabled', !shouldShowHeader);

		// 如果是请求消息且有确认信息，渲染确认操作
		if (isRequestVM(element) && element.confirmation) {
			this.renderConfirmationAction(element, templateData);
		}

		// ============================================================
		// 渲染内容：渐进式渲染 vs 立即渲染
		// ============================================================
		// 渐进式渲染的条件：
		// - 这是列表中的最后一个响应
		// - 响应未完成
		// - 或者之前已经开始了渐进式渲染（如果元素已完成，会以很快的速率完成渲染）
		if (isResponseVM(element) && index === this.delegate.getListLength() - 1 && (!element.isComplete || element.renderData)) {
			// 记录日志：开始渐进式渲染
			this.traceLayout('renderElement', `start progressive render, index=${index}`);

			// 创建定时器，每 50ms 执行一次渲染
			const timer = templateData.elementDisposables.add(new dom.WindowIntervalTimer());

			// 渐进式渲染函数
			const runProgressiveRender = (initial?: boolean) => {
				try {
					// 执行下一步渲染，如果返回 true 表示完成
					if (this.doNextProgressiveRender(element, index, templateData, !!initial)) {
						// 渲染完成，取消定时器
						timer.cancel();
					}
				} catch (err) {
					// 出错时取消定时器，避免陷入死循环
					timer.cancel();
					this.logService.error(err);
				}
			};

			// 设置定时器，每 50ms 执行一次
			timer.cancelAndSet(runProgressiveRender, 50, dom.getWindow(templateData.rowContainer));
			// 立即执行第一次渲染
			runProgressiveRender(true);
		} else {
			// 非渐进式渲染：立即渲染完整内容
			if (isResponseVM(element)) {
				// 渲染响应消息
				this.renderChatResponseBasic(element, index, templateData);
			} else if (isRequestVM(element)) {
				// 渲染请求消息
				this.renderChatRequest(element, index, templateData);
			}
		}
	}

	/**
	 * 渲染响应详情
	 *
	 * 【功能说明】
	 * 渲染响应消息的详情部分，包括：
	 * - 检测到的代理/斜杠命令提示
	 * - "正在工作..."状态文本
	 *
	 * @param element - 响应视图模型
	 * @param templateData - 模板数据
	 */
	private renderDetail(element: IChatResponseViewModel, templateData: IChatListItemTemplate): void {
		// 清空详情元素
		dom.clearNode(templateData.detail);

		// 如果检测到代理或斜杠命令
		if (element.agentOrSlashCommandDetected) {
			// 构建显示消息："used /command [(不使用命令重新运行)]"
			const msg = element.slashCommand ? localize('usedAgentSlashCommand', "used {0} [[(rerun without)]]", `${chatSubcommandLeader}${element.slashCommand.name}`) : localize('usedAgent', "[[(rerun without)]]");
			// 渲染带链接的格式化文本
			dom.reset(templateData.detail, renderFormattedText(msg, {
				actionHandler: {
					disposables: templateData.elementDisposables,
					// 点击链接时触发重新运行事件
					callback: (content) => {
						this._onDidClickRerunWithAgentOrCommandDetection.fire(element);
					},
				}
			}, $('span.agentOrSlashCommandDetected')));

			// 如果响应未完成且不在底部显示进度
		} else if (this.rendererOptions.renderStyle !== 'minimal' && !element.isComplete && !checkModeOption(this.delegate.currentChatMode(), this.rendererOptions.progressMessageAtBottomOfResponse)) {
			// 显示"正在工作"文本
			templateData.detail.textContent = localize('working', "Working");
		}
	}

	/**
	 * 渲染确认操作显示
	 *
	 * 【功能说明】
	 * 当用户在确认对话框中选择了某个选项后，
	 * 显示用户选择的内容。
	 *
	 * @param element - 请求视图模型
	 * @param templateData - 模板数据
	 */
	private renderConfirmationAction(element: IChatRequestViewModel, templateData: IChatListItemTemplate) {
		// 清空详情元素
		dom.clearNode(templateData.detail);
		if (element.confirmation) {
			// 添加对勾图标
			dom.append(templateData.detail, $('span.codicon.codicon-check', { 'aria-hidden': 'true' }));
			// 添加确认文本："Selected "xxx""
			dom.append(templateData.detail, $('span.confirmation-text', undefined, localize('chatConfirmationAction', 'Selected "{0}"', element.confirmation)));
			// 移除头部禁用样式
			templateData.header?.classList.remove('header-disabled');
			// 添加部分禁用样式
			templateData.header?.classList.add('partially-disabled');
		}
	}

	/**
	 * 渲染头像
	 *
	 * 【功能说明】
	 * 根据元素类型渲染相应的头像：
	 * - 响应消息：显示 AI 代理的图标
	 * - 请求消息：显示用户头像或默认账户图标
	 *
	 * @param element - 聊天元素
	 * @param templateData - 模板数据
	 */
	private renderAvatar(element: ChatTreeItem, templateData: IChatListItemTemplate): void {
		// 确定要显示的图标
		const icon = isResponseVM(element) ?
			// 响应消息：使用代理图标
			this.getAgentIcon(element.agent?.metadata) :
			// 请求消息：使用用户头像或默认账户图标
			(element.avatarIcon ?? Codicon.account);

		// 如果是 URI（图片路径）
		if (icon instanceof URI) {
			// 创建 img 元素
			const avatarIcon = dom.$<HTMLImageElement>('img.icon');
			// 设置图片源
			avatarIcon.src = FileAccess.uriToBrowserUri(icon).toString(true);
			// 替换头像容器的内容
			templateData.avatarContainer.replaceChildren(dom.$('.avatar', undefined, avatarIcon));
		} else {
			// 使用 ThemeIcon（Codicon 图标）
			const avatarIcon = dom.$(ThemeIcon.asCSSSelector(icon));
			// 替换头像容器的内容
			templateData.avatarContainer.replaceChildren(dom.$('.avatar.codicon-avatar', undefined, avatarIcon));
		}
	}

	/**
	 * 获取代理图标
	 *
	 * 【功能说明】
	 * 根据代理元数据和当前主题获取合适的图标。
	 *
	 * 【图标优先级】
	 * 1. themeIcon - 主题图标（最高优先级）
	 * 2. iconDark - 深色主题图标（当前为深色主题时）
	 * 3. icon - 默认图标
	 * 4. Codicon.chatSparkle - 回退图标（闪光图标）
	 *
	 * @param agent - 代理元数据
	 * @returns 图标 URI 或 ThemeIcon
	 */
	private getAgentIcon(agent: IChatAgentMetadata | undefined): URI | ThemeIcon {
		// 优先使用主题图标
		if (agent?.themeIcon) {
			return agent.themeIcon;
			// 深色主题时使用深色图标
		} else if (agent?.iconDark && isDark(this.themeService.getColorTheme().type)) {
			return agent.iconDark;
			// 使用默认图标
		} else if (agent?.icon) {
			return agent.icon;
			// 回退到闪光图标
		} else {
			return Codicon.chatSparkle;
		}
	}

	/**
	 * 渲染基本的聊天响应（非渐进式）
	 *
	 * 【功能说明】
	 * 立即渲染完整的响应内容。用于已完成的响应或非最后一个响应。
	 *
	 * 【渲染内容】
	 * 1. 引用列表（始终添加，空时自动隐藏）
	 * 2. 响应内容（Markdown、代码块、工具调用等）
	 * 3. 代码引用（如果有）
	 * 4. 错误详情（如果有）
	 * 5. 文件更改摘要（如果有）
	 *
	 * @param element - 响应视图模型
	 * @param index - 元素索引
	 * @param templateData - 模板数据
	 */
	private renderChatResponseBasic(element: IChatResponseViewModel, index: number, templateData: IChatListItemTemplate) {
		// 设置加载状态样式（响应未完成时）
		templateData.rowContainer.classList.toggle('chat-response-loading', (isResponseVM(element) && !element.isComplete));

		// 如果响应被取消，完成思考部件
		if (element.isCanceled) {
			const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
			if (lastThinking?.domNode) {
				// 如果标题是默认的，则完成它
				lastThinking.finalizeTitleIfDefault();
				// 标记为不活跃
				lastThinking.markAsInactive();
			}
		}

		// ============================================================
		// 构建要渲染的内容数组
		// ============================================================
		const content: IChatRendererContent[] = [];
		// 检查响应是否被过滤（内容安全过滤）
		const isFiltered = !!element.errorDetails?.responseIsFiltered;

		if (!isFiltered) {
			// 始终添加引用列表，避免添加引用时内容位移
			// 如果列表为空，部件会自动隐藏
			content.push({ kind: 'references', references: element.contentReferences });
			// 添加响应内容（经过特殊 Markdown 内容注解处理）
			content.push(...annotateSpecialMarkdownContent(element.response.value));
			// 添加代码引用（如果有）
			if (element.codeCitations.length) {
				content.push({ kind: 'codeCitations', citations: element.codeCitations });
			}
		}

		// 添加错误详情（如果有且不是取消操作）
		if (element.model.response === element.model.entireResponse && element.errorDetails?.message && element.errorDetails.message !== canceledName) {
			content.push({ kind: 'errorDetails', errorDetails: element.errorDetails, isLast: index === this.delegate.getListLength() - 1 });
		}

		// 添加文件更改摘要部件（如果需要）
		const fileChangesSummaryPart = this.getChatFileChangesSummaryPart(element);
		if (fileChangesSummaryPart) {
			content.push(fileChangesSummaryPart);
		}

		// ============================================================
		// 执行 diff 和渲染
		// ============================================================
		// 计算当前渲染与目标内容的差异
		const diff = this.diff(templateData.renderedParts ?? [], content, element);
		// 渲染差异内容
		this.renderChatContentDiff(diff, content, element, index, templateData);

		// 更新项高度
		this.updateItemHeightOnRender(element, templateData);
	}

	/**
	 * 判断是否应该显示"正在工作"进度指示器
	 *
	 * 【功能说明】
	 * 决定是否在响应底部显示"正在工作..."进度指示器。
	 *
	 * 【显示条件】
	 * - 响应未完成
	 * - 没有检测到代理或斜杠命令
	 * - 不是最小化模式
	 * - 配置允许在底部显示进度
	 * - 没有内容或仅有引用或工具调用已完成
	 *
	 * @param element - 响应视图模型
	 * @param partsToRender - 要渲染的内容部件
	 * @param templateData - 模板数据
	 * @returns 是否应该显示进度指示器
	 */
	private shouldShowWorkingProgress(element: IChatResponseViewModel, partsToRender: IChatRendererContent[], templateData: IChatListItemTemplate): boolean {
		// 以下情况不显示进度指示器
		if (element.agentOrSlashCommandDetected ||      // 检测到代理或斜杠命令
			this.rendererOptions.renderStyle === 'minimal' ||  // 最小化模式
			element.isComplete ||                        // 响应已完成
			!checkModeOption(this.delegate.currentChatMode(), this.rendererOptions.progressMessageAtBottomOfResponse)) {  // 配置不允许
			return false;
		}

		// 显示进度的情况：
		// - 没有内容
		// - 仅有"已使用的引用"
		// - 以已完成的工具调用结束
		// - 以已完成的文本编辑结束且没有未完成的工具调用
		// （编辑生成完成后还需要一段时间应用）
		const lastPart = findLast(partsToRender, part => part.kind !== 'markdownContent' || part.content.value.trim().length > 0);

		const collapsedToolsMode = this.configService.getValue<CollapsedToolsDisplayMode>('chat.agent.thinking.collapsedTools');

		const lastThinking = this.getLastThinkingPart(templateData.renderedParts);

		if (lastThinking &&
			(collapsedToolsMode === CollapsedToolsDisplayMode.Always ||
				collapsedToolsMode === CollapsedToolsDisplayMode.WithThinking)) {
			if (!lastPart || lastPart.kind === 'thinking' || lastPart.kind === 'toolInvocation' || lastPart.kind === 'prepareToolInvocation' || lastPart.kind === 'textEditGroup' || lastPart.kind === 'notebookEditGroup') {
				return false;
			}
		}

		if (
			!lastPart ||
			lastPart.kind === 'references' ||
			((lastPart.kind === 'toolInvocation' || lastPart.kind === 'toolInvocationSerialized') && (IChatToolInvocation.isComplete(lastPart) || lastPart.presentation === 'hidden')) ||
			((lastPart.kind === 'textEditGroup' || lastPart.kind === 'notebookEditGroup') && lastPart.done && !partsToRender.some(part => part.kind === 'toolInvocation' && !IChatToolInvocation.isComplete(part))) ||
			(lastPart.kind === 'progressTask' && lastPart.deferred.isSettled) ||
			lastPart.kind === 'prepareToolInvocation' || lastPart.kind === 'mcpServersStarting'
		) {
			return true;
		}

		return false;
	}


	private getChatFileChangesSummaryPart(element: IChatResponseViewModel): IChatChangesSummaryPart | undefined {
		if (!this.shouldShowFileChangesSummary(element)) {
			return undefined;
		}
		if (!element.model.entireResponse.value.some(part => part.kind === 'textEditGroup' || part.kind === 'notebookEditGroup')) {
			return undefined;
		}

		return { kind: 'changesSummary', requestId: element.requestId, sessionResource: element.sessionResource };
	}

	/**
	 * 渲染聊天请求消息
	 *
	 * 【功能说明】
	 * 渲染用户发送的请求消息。
	 *
	 * 【渲染内容】
	 * 1. 用户输入的 Markdown 内容
	 * 2. 附件（如果有）
	 * 3. 检测到的斜杠命令标签（如果有）
	 *
	 * @param element - 请求视图模型
	 * @param index - 元素索引
	 * @param templateData - 模板数据
	 */
	private renderChatRequest(element: IChatRequestViewModel, index: number, templateData: IChatListItemTemplate) {
		// 移除加载状态样式（请求消息不需要）
		templateData.rowContainer.classList.toggle('chat-response-loading', false);

		// 如果当前元素正在被编辑，触发重新渲染事件
		if (element.id === this.viewModel?.editing?.id) {
			this._onDidRerender.fire(templateData);
		}

		// ============================================================
		// 设置键盘事件监听（编辑功能）
		// ============================================================
		if (this.configService.getValue<string>('chat.editRequests') !== 'none' && this.rendererOptions.editable) {
			// 添加键盘事件监听：空格或回车键触发编辑
			templateData.elementDisposables.add(dom.addDisposableListener(templateData.rowContainer, dom.EventType.KEY_DOWN, e => {
				const ev = new StandardKeyboardEvent(e);
				if (ev.equals(KeyCode.Space) || ev.equals(KeyCode.Enter)) {
					// 如果当前不在编辑此元素
					if (this.viewModel?.editing?.id !== element.id) {
						ev.preventDefault();   // 阻止默认行为
						ev.stopPropagation(); // 阻止事件冒泡
						// 触发请求点击事件（进入编辑模式）
						this._onDidClickRequest.fire(templateData);
					}
				}
			}));
		}

		// ============================================================
		// 构建要渲染的内容
		// ============================================================
		let content: IChatRendererContent[] = [];
		// 如果不是确认消息
		if (!element.confirmation) {
			// 获取 Markdown 内容
			const markdown = isChatFollowup(element.message) ?
				// 如果是后续问题，直接使用消息内容
				element.message.message :
				// 否则将解析后的请求转换为 Markdown
				this.markdownDecorationsRenderer.convertParsedRequestToMarkdown(element.sessionResource, element.message);
			content = [{ content: new MarkdownString(markdown), kind: 'markdownContent' }];

			// 最小化模式且未完成时显示内联进度
			if (this.rendererOptions.renderStyle === 'minimal' && !element.isComplete) {
				templateData.value.classList.add('inline-progress');
				// 元素释放时移除样式
				templateData.elementDisposables.add(toDisposable(() => templateData.value.classList.remove('inline-progress')));
				// 添加空的 span 用于显示进度动画
				content.push({ content: new MarkdownString('<span></span>', { supportHtml: true }), kind: 'markdownContent' });
			} else {
				templateData.value.classList.remove('inline-progress');
			}
		}

		// 清空内容容器
		dom.clearNode(templateData.value);
		// 存储已渲染的部件
		const parts: IChatContentPart[] = [];

		let inlineSlashCommandRendered = false;
		content.forEach((data, contentIndex) => {
			const context: IChatContentPartRenderContext = {
				element,
				elementIndex: index,
				contentIndex: contentIndex,
				content: content,
				preceedingContentParts: parts,
				container: templateData.rowContainer,
				editorPool: this._editorPool,
				diffEditorPool: this._diffEditorPool,
				codeBlockModelCollection: this.codeBlockModelCollection,
				currentWidth: () => this._currentLayoutWidth,
				get codeBlockStartIndex() {
					return context.preceedingContentParts.reduce((acc, part) => acc + (part.codeblocks?.length ?? 0), 0);
				},
			};
			const newPart = this.renderChatContentPart(data, templateData, context);
			if (newPart) {

				if (this.rendererOptions.renderDetectedCommandsWithRequest
					&& !inlineSlashCommandRendered
					&& element.agentOrSlashCommandDetected && element.slashCommand
					&& data.kind === 'markdownContent' // TODO this is fishy but I didn't find a better way to render on the same inline as the MD request part
				) {
					if (newPart.domNode) {
						newPart.domNode.style.display = 'inline-flex';
					}
					const cmdPart = this.instantiationService.createInstance(ChatAgentCommandContentPart, element.slashCommand, () => this._onDidClickRerunWithAgentOrCommandDetection.fire({ sessionResource: element.sessionResource, requestId: element.id }));
					templateData.value.appendChild(cmdPart.domNode);
					parts.push(cmdPart);
					inlineSlashCommandRendered = true;
				}

				if (newPart.domNode) {
					templateData.value.appendChild(newPart.domNode);
				}
				parts.push(newPart);
			}
		});

		if (templateData.renderedParts) {
			dispose(templateData.renderedParts);
		}
		templateData.renderedParts = parts;

		if (element.variables.length) {
			const newPart = this.renderAttachments(element.variables, element.contentReferences, templateData);
			if (newPart.domNode) {
				// p has a :last-child rule for margin
				templateData.value.appendChild(newPart.domNode);
			}
			templateData.elementDisposables.add(newPart);
		}

		this.updateItemHeightOnRender(element, templateData);
	}

	/**
	 * 渲染时更新项高度
	 *
	 * 【功能说明】
	 * 在渲染后更新元素的高度信息，并通知列表重新计算布局。
	 * 由于代码块渲染是异步的，需要在下一个动画帧重新计算高度。
	 *
	 * @param element - 聊天元素
	 * @param templateData - 模板数据
	 */
	updateItemHeightOnRender(element: ChatTreeItem, templateData: IChatListItemTemplate) {
		// 获取当前高度
		const newHeight = templateData.rowContainer.offsetHeight;
		// 检查是否需要触发高度变化事件
		const fireEvent = !element.currentRenderedHeight || element.currentRenderedHeight !== newHeight;
		// 更新元素的当前渲染高度
		element.currentRenderedHeight = newHeight;

		if (fireEvent) {
			// 在下一个动画帧重新计算高度
			// 因为代码块渲染是异步的，高度可能已经变化
			const disposable = templateData.elementDisposables.add(dom.scheduleAtNextAnimationFrame(dom.getWindow(templateData.value), () => {
				// 检查元素是否仍在 DOM 中
				if (templateData.rowContainer.isConnected) {
					// 重新计算高度
					element.currentRenderedHeight = templateData.rowContainer.offsetHeight;
					// 触发高度变化事件
					this._onDidChangeItemHeight.fire({ element, height: element.currentRenderedHeight });
				}
				// 释放定时器
				disposable.dispose();
			}));
		}
	}

	/**
	 * 更新项高度（立即版本）
	 *
	 * 【功能说明】
	 * 立即更新元素的高度信息，用于内容部件高度变化时。
	 *
	 * @param templateData - 模板数据
	 */
	private updateItemHeight(templateData: IChatListItemTemplate): void {
		// 如果没有当前元素，不处理
		if (!templateData.currentElement) {
			return;
		}

		// 检查元素是否仍在 DOM 中
		if (templateData.rowContainer.isConnected) {
			// 获取新高度
			const newHeight = templateData.rowContainer.offsetHeight;
			// 更新元素的渲染高度
			templateData.currentElement.currentRenderedHeight = newHeight;
			// 触发高度变化事件
			this._onDidChangeItemHeight.fire({ element: templateData.currentElement, height: newHeight });
		}
	}

	/**
	 *	@returns true if progressive rendering should be considered complete- the element's data is fully rendered or the view is not visible
	 */
	private doNextProgressiveRender(element: IChatResponseViewModel, index: number, templateData: IChatListItemTemplate, isInRenderElement: boolean): boolean {
		if (!this._isVisible) {
			return true;
		}

		if (element.isCanceled) {
			this.traceLayout('doNextProgressiveRender', `canceled, index=${index}`);
			element.renderData = undefined;
			this.renderChatResponseBasic(element, index, templateData);
			return true;
		}

		templateData.rowContainer.classList.toggle('chat-response-loading', true);
		this.traceLayout('doNextProgressiveRender', `START progressive render, index=${index}, renderData=${JSON.stringify(element.renderData)}`);
		const contentForThisTurn = this.getNextProgressiveRenderContent(element, templateData);
		const partsToRender = this.diff(templateData.renderedParts ?? [], contentForThisTurn.content, element);

		const contentIsAlreadyRendered = partsToRender.every(part => part === null);
		if (contentIsAlreadyRendered) {
			if (contentForThisTurn.moreContentAvailable) {
				// The content that we want to render in this turn is already rendered, but there is more content to render on the next tick
				this.traceLayout('doNextProgressiveRender', 'not rendering any new content this tick, but more available');
				return false;
			} else if (element.isComplete) {
				// All content is rendered, and response is done, so do a normal render
				this.traceLayout('doNextProgressiveRender', `END progressive render, index=${index} and clearing renderData, response is complete`);
				element.renderData = undefined;
				this.renderChatResponseBasic(element, index, templateData);
				return true;
			} else {
				// Nothing new to render, stop rendering until next model update
				this.traceLayout('doNextProgressiveRender', 'caught up with the stream- no new content to render');

				if (!templateData.renderedParts) {
					// First render? Initialize currentRenderedHeight. https://github.com/microsoft/vscode/issues/232096
					const height = templateData.rowContainer.offsetHeight;
					element.currentRenderedHeight = height;
				}

				return true;
			}
		}

		// Do an actual progressive render
		this.traceLayout('doNextProgressiveRender', `doing progressive render, ${partsToRender.length} parts to render`);
		this.renderChatContentDiff(partsToRender, contentForThisTurn.content, element, index, templateData);

		const height = templateData.rowContainer.offsetHeight;
		element.currentRenderedHeight = height;
		if (!isInRenderElement) {
			this._onDidChangeItemHeight.fire({ element, height });
		}

		return false;
	}

	private renderChatContentDiff(partsToRender: ReadonlyArray<IChatRendererContent | null>, contentForThisTurn: ReadonlyArray<IChatRendererContent>, element: IChatResponseViewModel, elementIndex: number, templateData: IChatListItemTemplate): void {
		const renderedParts = templateData.renderedParts ?? [];
		templateData.renderedParts = renderedParts;
		partsToRender.forEach((partToRender, contentIndex) => {
			if (!partToRender) {
				// null=no change
				return;
			}

			const alreadyRenderedPart = templateData.renderedParts?.[contentIndex];

			// keep existing thinking part instance during streaming and update it in place
			if (alreadyRenderedPart) {
				if (partToRender.kind === 'thinking' && alreadyRenderedPart instanceof ChatThinkingContentPart) {
					if (!Array.isArray(partToRender.value)) {
						alreadyRenderedPart.updateThinking(partToRender);
					}
					renderedParts[contentIndex] = alreadyRenderedPart;
					return;
				} else if (alreadyRenderedPart instanceof ChatThinkingContentPart && this.shouldPinPart(partToRender, element)) {
					// keep existing thinking part if we are pinning it (combining tool calls into it)
					renderedParts[contentIndex] = alreadyRenderedPart;
					return;
				}

				alreadyRenderedPart.dispose();
			}

			const preceedingContentParts = renderedParts.slice(0, contentIndex);
			const context: IChatContentPartRenderContext = {
				element,
				elementIndex: elementIndex,
				content: contentForThisTurn,
				preceedingContentParts,
				contentIndex: contentIndex,
				container: templateData.rowContainer,
				editorPool: this._editorPool,
				diffEditorPool: this._diffEditorPool,
				codeBlockModelCollection: this.codeBlockModelCollection,
				currentWidth: () => this._currentLayoutWidth,
				get codeBlockStartIndex() {
					return context.preceedingContentParts.reduce((acc, part) => acc + (part.codeblocks?.length ?? 0), 0);
				},
			};

			// combine tool invocations into thinking part if needed. render the tool, but do not replace the working spinner with the new part's dom node since it is already inside the thinking part.
			const lastThinking = this.getLastThinkingPart(renderedParts);
			if (lastThinking && (partToRender.kind === 'toolInvocation' || partToRender.kind === 'toolInvocationSerialized') && this.shouldPinPart(partToRender, element)) {
				const newPart = this.renderChatContentPart(partToRender, templateData, context);
				if (newPart) {
					renderedParts[contentIndex] = newPart;
					if (alreadyRenderedPart instanceof ChatWorkingProgressContentPart && alreadyRenderedPart?.domNode) {
						alreadyRenderedPart.domNode.remove();
					}
				}
				return;
			}

			const newPart = this.renderChatContentPart(partToRender, templateData, context);
			if (newPart) {
				renderedParts[contentIndex] = newPart;
				// Maybe the part can't be rendered in this context, but this shouldn't really happen
				try {
					if (alreadyRenderedPart?.domNode) {
						if (newPart.domNode) {
							alreadyRenderedPart.domNode.replaceWith(newPart.domNode);
						} else {
							alreadyRenderedPart.domNode.remove();
						}
					} else if (newPart.domNode && !newPart.domNode.parentElement) {
						// Only append if not already attached somewhere else (e.g. inside a thinking wrapper)
						templateData.value.appendChild(newPart.domNode);
					}

				} catch (err) {
					this.logService.error('ChatListItemRenderer#renderChatContentDiff: error replacing part', err);
				}
			} else {
				alreadyRenderedPart?.domNode?.remove();
			}
		});

		// Delete previously rendered parts that are removed
		for (let i = partsToRender.length; i < renderedParts.length; i++) {
			const part = renderedParts[i];
			if (part) {
				part.dispose();
				part.domNode?.remove();
				delete renderedParts[i];
			}
		}
	}

	/**
	 * Returns all content parts that should be rendered, and trimmed markdown content. We will diff this with the current rendered set.
	 */
	private getNextProgressiveRenderContent(element: IChatResponseViewModel, templateData: IChatListItemTemplate): { content: IChatRendererContent[]; moreContentAvailable: boolean } {
		const data = this.getDataForProgressiveRender(element);

		// An unregistered setting for development- skip the word counting and smoothing, just render content as it comes in
		const renderImmediately = this.configService.getValue<boolean>('chat.experimental.renderMarkdownImmediately') === true;

		const renderableResponse = annotateSpecialMarkdownContent(element.response.value);

		this.traceLayout('getNextProgressiveRenderContent', `Want to render ${data.numWordsToRender} at ${data.rate} words/s, counting...`);
		let numNeededWords = data.numWordsToRender;
		const partsToRender: IChatRendererContent[] = [];

		// Always add the references to avoid shifting the content parts when a reference is added, and having to re-diff all the content.
		// The part will hide itself if the list is empty.
		partsToRender.push({ kind: 'references', references: element.contentReferences });

		let moreContentAvailable = false;
		for (let i = 0; i < renderableResponse.length; i++) {
			const part = renderableResponse[i];
			if (part.kind === 'markdownContent' && !renderImmediately) {
				const wordCountResult = getNWords(part.content.value, numNeededWords);
				this.traceLayout('getNextProgressiveRenderContent', `  Chunk ${i}: Want to render ${numNeededWords} words and found ${wordCountResult.returnedWordCount} words. Total words in chunk: ${wordCountResult.totalWordCount}`);
				numNeededWords -= wordCountResult.returnedWordCount;

				if (wordCountResult.isFullString) {
					partsToRender.push(part);

					// Consumed full markdown chunk- need to ensure that all following non-markdown parts are rendered
					for (const nextPart of renderableResponse.slice(i + 1)) {
						if (nextPart.kind !== 'markdownContent') {
							i++;
							partsToRender.push(nextPart);
						} else {
							break;
						}
					}
				} else {
					// Only taking part of this markdown part
					moreContentAvailable = true;
					partsToRender.push({ ...part, content: new MarkdownString(wordCountResult.value, part.content) });
				}

				if (numNeededWords <= 0) {
					// Collected all words and following non-markdown parts if needed, done
					if (renderableResponse.slice(i + 1).some(part => part.kind === 'markdownContent')) {
						moreContentAvailable = true;
					}
					break;
				}
			} else {
				partsToRender.push(part);
			}
		}

		const lastWordCount = element.contentUpdateTimings?.lastWordCount ?? 0;
		const newRenderedWordCount = data.numWordsToRender - numNeededWords;
		const bufferWords = lastWordCount - newRenderedWordCount;
		this.traceLayout('getNextProgressiveRenderContent', `Want to render ${data.numWordsToRender} words. Rendering ${newRenderedWordCount} words. Buffer: ${bufferWords} words`);
		if (newRenderedWordCount > 0 && newRenderedWordCount !== element.renderData?.renderedWordCount) {
			// Only update lastRenderTime when we actually render new content
			element.renderData = { lastRenderTime: Date.now(), renderedWordCount: newRenderedWordCount, renderedParts: partsToRender };
		}

		if (this.shouldShowWorkingProgress(element, partsToRender, templateData)) {
			partsToRender.push({ kind: 'working' });
		}

		const fileChangesSummaryPart = this.getChatFileChangesSummaryPart(element);
		if (fileChangesSummaryPart) {
			partsToRender.push(fileChangesSummaryPart);
		}

		return { content: partsToRender, moreContentAvailable };
	}

	private shouldShowFileChangesSummary(element: IChatResponseViewModel): boolean {
		// Only show file changes summary for local sessions - background sessions already have their own file changes part
		const isLocalSession = getChatSessionType(element.sessionResource) === localChatSessionType;
		return element.isComplete && isLocalSession && this.configService.getValue<boolean>('chat.checkpoints.showFileChanges');
	}

	private getDataForProgressiveRender(element: IChatResponseViewModel) {
		const hasMarkdownParts = element.response.value.some(part => part.kind === 'markdownContent' && part.content.value.trim().length > 0);
		if (!element.isComplete && hasMarkdownParts && (element.contentUpdateTimings ? element.contentUpdateTimings.lastWordCount : 0) === 0) {
			/**
			 * None of the content parts in the ongoing response have been rendered yet,
			 * so we should render all existing parts without animation.
			 */
			return {
				numWordsToRender: Number.MAX_SAFE_INTEGER,
				rate: Number.MAX_SAFE_INTEGER
			};
		}

		const renderData = element.renderData ?? { lastRenderTime: 0, renderedWordCount: 0 };

		const rate = this.getProgressiveRenderRate(element);
		const numWordsToRender = renderData.lastRenderTime === 0 ?
			1 :
			renderData.renderedWordCount +
			// Additional words to render beyond what's already rendered
			Math.floor((Date.now() - renderData.lastRenderTime) / 1000 * rate);

		return {
			numWordsToRender,
			rate
		};
	}

	/**
	 * 计算已渲染内容与目标内容的差异
	 *
	 * 【功能说明】
	 * 比较当前已渲染的部件与目标内容，返回需要更新的部分。
	 * 这是增量渲染的核心算法，避免不必要的重新渲染。
	 *
	 * 【返回值格式】
	 * - 元素为 IChatRendererContent：需要渲染的新内容
	 * - 元素为 null：无变化，保留现有渲染
	 *
	 * @param renderedParts - 已渲染的部件数组
	 * @param contentToRender - 目标内容数组
	 * @param element - 聊天元素
	 * @returns 差异数组（内容或 null）
	 */
	private diff(renderedParts: ReadonlyArray<IChatContentPart>, contentToRender: ReadonlyArray<IChatRendererContent>, element: ChatTreeItem): ReadonlyArray<IChatRendererContent | null> {
		const diff: (IChatRendererContent | null)[] = [];

		// 遍历目标内容
		for (let i = 0; i < contentToRender.length; i++) {
			const content = contentToRender[i];      // 目标内容
			const renderedPart = renderedParts[i];   // 已渲染的部件

			// 检查是否需要重新渲染
			if (!renderedPart || !renderedPart.hasSameContent(content, contentToRender.slice(i + 1), element)) {
				// 需要渲染：没有已渲染部件，或内容不同
				diff.push(content);
			} else {
				// null 表示无变化，保留现有渲染
				diff.push(null);
			}
		}

		return diff;
	}

	// put thinking parts inside a pinned part. commented out for now.
	private shouldPinPart(part: IChatRendererContent, element?: IChatResponseViewModel): boolean {
		const collapsedToolsMode = this.configService.getValue<CollapsedToolsDisplayMode>('chat.agent.thinking.collapsedTools');

		if (collapsedToolsMode === CollapsedToolsDisplayMode.Off) {
			return false;
		}

		// Don't pin MCP tools
		const isMcpTool = (part.kind === 'toolInvocation' || part.kind === 'toolInvocationSerialized') && part.source.type === 'mcp';
		if (isMcpTool) {
			return false;
		}

		// Don't pin subagent tools and prepareToolInvocations
		const isSubagentTool = (part.kind === 'toolInvocation' || part.kind === 'toolInvocationSerialized') && (part.fromSubAgent || part.toolId === 'runSubagent');
		if (isSubagentTool) {
			return false;
		}

		// Don't pin terminal tools
		const isTerminalTool = (part.kind === 'toolInvocation' || part.kind === 'toolInvocationSerialized') && part.toolSpecificData?.kind === 'terminal';
		const isContributedTerminalToolInvocation = element
			&& (element.sessionResource.scheme !== Schemas.vscodeChatInput && element.sessionResource.scheme !== Schemas.vscodeLocalChatSession) // contributed sessions
			&& part.kind === 'toolInvocationSerialized' && part.toolSpecificData?.kind === 'terminal'; // contributed serialized terminal tool invocations data
		if (isTerminalTool && !isContributedTerminalToolInvocation) {
			return false;
		}

		if (part.kind === 'toolInvocation') {
			return !part.confirmationMessages;
		}

		if (part.kind === 'toolInvocationSerialized') {
			return true;
		}

		return part.kind === 'prepareToolInvocation';
	}

	private isCreateToolInvocationContent(content: IChatRendererContent | undefined): content is IChatToolInvocation | IChatToolInvocationSerialized {
		if (!content || (content.kind !== 'toolInvocation' && content.kind !== 'toolInvocationSerialized')) {
			return false;
		}

		const containsCreate = (value: string | IMarkdownString | undefined) => {
			if (!value) {
				return false;
			}
			const text = typeof value === 'string' ? value : value.value;
			return text.toLowerCase().includes('create');
		};

		if (containsCreate(content.invocationMessage) || containsCreate(content.pastTenseMessage)) {
			return true;
		}

		return content.toolId.toLowerCase().includes('create');
	}

	private getLastThinkingPart(renderedParts: ReadonlyArray<IChatContentPart> | undefined): ChatThinkingContentPart | undefined {
		if (!renderedParts || renderedParts.length === 0) {
			return undefined;
		}

		// Search backwards for the most recent active thinking part
		for (let i = renderedParts.length - 1; i >= 0; i--) {
			const part = renderedParts[i];
			if (part instanceof ChatThinkingContentPart && part.getIsActive()) {
				return part;
			}
		}

		return undefined;
	}

	private finalizeCurrentThinkingPart(context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): void {
		const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
		if (!lastThinking) {
			return;
		}
		const style = this.configService.getValue<ThinkingDisplayMode>('chat.agent.thinkingStyle');
		if (style === ThinkingDisplayMode.CollapsedPreview) {
			lastThinking.collapseContent();
		}
		lastThinking.finalizeTitleIfDefault();
		lastThinking.resetId();
		lastThinking.markAsInactive();
	}

	private renderChatContentPart(content: IChatRendererContent, templateData: IChatListItemTemplate, context: IChatContentPartRenderContext): IChatContentPart | undefined {
		try {
			const collapsedToolsMode = this.configService.getValue<CollapsedToolsDisplayMode>('chat.agent.thinking.collapsedTools');
			// if we get an empty thinking part, mark thinking as finished
			if (content.kind === 'thinking' && (Array.isArray(content.value) ? content.value.length === 0 : !content.value)) {
				const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
				lastThinking?.resetId();
				return this.renderNoContent(other => content.kind === other.kind);
			}

			const lastRenderedPart = context.preceedingContentParts.length ? context.preceedingContentParts[context.preceedingContentParts.length - 1] : undefined;
			const previousContent = context.contentIndex > 0 ? context.content[context.contentIndex - 1] : undefined;

			// Special handling for "create" tool invocations- do not end thinking if previous part is a create tool invocation and config is set.
			const shouldKeepThinkingForCreateTool = collapsedToolsMode !== CollapsedToolsDisplayMode.Off && lastRenderedPart instanceof ChatToolInvocationPart && this.isCreateToolInvocationContent(previousContent);

			const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
			const isResponseElement = isResponseVM(context.element);
			const isThinkingContent = content.kind === 'working' || content.kind === 'thinking';
			const isToolStreamingContent = isResponseElement && this.shouldPinPart(content, isResponseElement ? context.element : undefined);
			if (!shouldKeepThinkingForCreateTool && lastThinking && lastThinking.getIsActive()) {
				if (!isThinkingContent && !isToolStreamingContent) {
					const followsThinkingPart = previousContent?.kind === 'thinking' || previousContent?.kind === 'toolInvocation' || previousContent?.kind === 'prepareToolInvocation' || previousContent?.kind === 'toolInvocationSerialized';

					if (content.kind !== 'textEditGroup' && (context.element.isComplete || followsThinkingPart)) {
						this.finalizeCurrentThinkingPart(context, templateData);
					}
				}
			}

			// sometimes content is rendered out of order on re-renders so instead of looking at the current chat content part's
			// context and templateData, we have to look globally to find the active thinking part.
			if (context.element.isComplete && !isThinkingContent && !this.shouldPinPart(content, isResponseElement ? context.element : undefined)) {
				for (const templateData of this.templateDataByRequestId.values()) {
					if (templateData.renderedParts) {
						const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
						if (content.kind !== 'textEditGroup' && lastThinking?.getIsActive()) {
							this.finalizeCurrentThinkingPart(context, templateData);
						}
					}
				}
			}

			if (content.kind === 'treeData') {
				return this.renderTreeData(content, templateData, context);
			} else if (content.kind === 'multiDiffData') {
				return this.renderMultiDiffData(content, templateData, context);
			} else if (content.kind === 'progressMessage') {
				return this.instantiationService.createInstance(ChatProgressContentPart, content, this.chatContentMarkdownRenderer, context, undefined, undefined, undefined, undefined);
			} else if (content.kind === 'working') {
				return this.instantiationService.createInstance(ChatWorkingProgressContentPart, content, this.chatContentMarkdownRenderer, context);
			} else if (content.kind === 'progressTask' || content.kind === 'progressTaskSerialized') {
				return this.renderProgressTask(content, templateData, context);
			} else if (content.kind === 'command') {
				return this.instantiationService.createInstance(ChatCommandButtonContentPart, content, context);
			} else if (content.kind === 'textEditGroup') {
				return this.renderTextEdit(context, content, templateData);
			} else if (content.kind === 'confirmation') {
				return this.renderConfirmation(context, content, templateData);
			} else if (content.kind === 'warning') {
				return this.instantiationService.createInstance(ChatErrorContentPart, ChatErrorLevel.Warning, content.content, content, this.chatContentMarkdownRenderer);
			} else if (content.kind === 'markdownContent') {
				return this.renderMarkdown(content, templateData, context);
			} else if (content.kind === 'references') {
				return this.renderContentReferencesListData(content, undefined, context, templateData);
			} else if (content.kind === 'codeCitations') {
				return this.renderCodeCitations(content, context, templateData);
			} else if (content.kind === 'toolInvocation' || content.kind === 'toolInvocationSerialized') {
				return this.renderToolInvocation(content, context, templateData);
			} else if (content.kind === 'extensions') {
				return this.renderExtensionsContent(content, context, templateData);
			} else if (content.kind === 'pullRequest') {
				return this.renderPullRequestContent(content, context, templateData);
			} else if (content.kind === 'undoStop') {
				return this.renderUndoStop(content);
			} else if (content.kind === 'errorDetails') {
				return this.renderChatErrorDetails(context, content, templateData);
			} else if (content.kind === 'elicitation2' || content.kind === 'elicitationSerialized') {
				return this.renderElicitation(context, content, templateData);
			} else if (content.kind === 'changesSummary') {
				return this.renderChangesSummary(content, context, templateData);
			} else if (content.kind === 'mcpServersStarting') {
				return this.renderMcpServersInteractionRequired(content, context, templateData);
			} else if (content.kind === 'thinking') {
				return this.renderThinkingPart(content, context, templateData);
			}

			return this.renderNoContent(other => content.kind === other.kind);
		} catch (err) {
			alert(`Chat error: ${toErrorMessage(err, false)}`);
			this.logService.error('ChatListItemRenderer#renderChatContentPart: error rendering content', toErrorMessage(err, true));
			const errorPart = this.instantiationService.createInstance(ChatErrorContentPart, ChatErrorLevel.Error, new MarkdownString(localize('renderFailMsg', "Failed to render content") + `: ${toErrorMessage(err, false)}`), content, this.chatContentMarkdownRenderer);
			return {
				dispose: () => errorPart.dispose(),
				domNode: errorPart.domNode,
				hasSameContent: (other => content.kind === other.kind),
			};
		}
	}

	override dispose(): void {
		this._announcedToolProgressKeys.clear();
		super.dispose();
	}


	private renderChatErrorDetails(context: IChatContentPartRenderContext, content: IChatErrorDetailsPart, templateData: IChatListItemTemplate): IChatContentPart {
		if (!isResponseVM(context.element)) {
			return this.renderNoContent(other => content.kind === other.kind);
		}

		const isLast = context.elementIndex === this.delegate.getListLength() - 1;
		if (content.errorDetails.isQuotaExceeded) {
			const renderedError = this.instantiationService.createInstance(ChatQuotaExceededPart, context.element, content, this.chatContentMarkdownRenderer);
			renderedError.addDisposable(renderedError.onDidChangeHeight(() => this.updateItemHeight(templateData)));
			return renderedError;
		} else if (content.errorDetails.isRateLimited && this.chatEntitlementService.anonymous) {
			const renderedError = this.instantiationService.createInstance(ChatAnonymousRateLimitedPart, content);
			return renderedError;
		} else if (content.errorDetails.confirmationButtons && isLast) {
			const level = content.errorDetails.level ?? ChatErrorLevel.Error;
			const errorConfirmation = this.instantiationService.createInstance(ChatErrorConfirmationContentPart, level, new MarkdownString(content.errorDetails.message), content, content.errorDetails.confirmationButtons, this.chatContentMarkdownRenderer, context);
			errorConfirmation.addDisposable(errorConfirmation.onDidChangeHeight(() => this.updateItemHeight(templateData)));
			return errorConfirmation;
		} else {
			const level = content.errorDetails.level ?? ChatErrorLevel.Error;
			return this.instantiationService.createInstance(ChatErrorContentPart, level, new MarkdownString(content.errorDetails.message), content, this.chatContentMarkdownRenderer);
		}
	}

	private renderUndoStop(content: IChatUndoStop) {
		return this.renderNoContent(other => other.kind === content.kind && other.id === content.id);
	}

	private renderNoContent(equals: (otherContent: IChatRendererContent) => boolean): IChatContentPart {
		return {
			dispose: () => { },
			domNode: undefined,
			hasSameContent: equals,
		};
	}

	private renderTreeData(content: IChatTreeData, templateData: IChatListItemTemplate, context: IChatContentPartRenderContext): IChatContentPart {
		const data = content.treeData;
		const treeDataIndex = context.preceedingContentParts.filter(part => part instanceof ChatTreeContentPart).length;
		const treePart = this.instantiationService.createInstance(ChatTreeContentPart, data, context.element, this._treePool, treeDataIndex);

		treePart.addDisposable(treePart.onDidChangeHeight(() => {
			this.updateItemHeight(templateData);
		}));

		if (isResponseVM(context.element)) {
			const fileTreeFocusInfo = {
				treeDataId: data.uri.toString(),
				treeIndex: treeDataIndex,
				focus() {
					treePart.domFocus();
				}
			};

			// TODO@roblourens there's got to be a better way to navigate trees
			treePart.addDisposable(treePart.onDidFocus(() => {
				this.focusedFileTreesByResponseId.set(context.element.id, fileTreeFocusInfo.treeIndex);
			}));

			const fileTrees = this.fileTreesByResponseId.get(context.element.id) ?? [];
			fileTrees.push(fileTreeFocusInfo);
			this.fileTreesByResponseId.set(context.element.id, distinct(fileTrees, (v) => v.treeDataId));
			treePart.addDisposable(toDisposable(() => this.fileTreesByResponseId.set(context.element.id, fileTrees.filter(v => v.treeDataId !== data.uri.toString()))));
		}

		return treePart;
	}

	private renderMultiDiffData(content: IChatMultiDiffData, templateData: IChatListItemTemplate, context: IChatContentPartRenderContext): IChatContentPart {
		const multiDiffPart = this.instantiationService.createInstance(ChatMultiDiffContentPart, content, context.element);
		multiDiffPart.addDisposable(multiDiffPart.onDidChangeHeight(() => {
			this.updateItemHeight(templateData);
		}));
		return multiDiffPart;
	}

	private renderContentReferencesListData(references: IChatReferences, labelOverride: string | undefined, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): ChatCollapsibleListContentPart {
		const referencesPart = this.instantiationService.createInstance(ChatUsedReferencesListContentPart, references.references, labelOverride, context, this._contentReferencesListPool, { expandedWhenEmptyResponse: checkModeOption(this.delegate.currentChatMode(), this.rendererOptions.referencesExpandedWhenEmptyResponse) });
		referencesPart.addDisposable(referencesPart.onDidChangeHeight(() => {
			this.updateItemHeight(templateData);
		}));

		return referencesPart;
	}

	private renderCodeCitations(citations: IChatCodeCitations, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): ChatCodeCitationContentPart {
		const citationsPart = this.instantiationService.createInstance(ChatCodeCitationContentPart, citations, context);
		return citationsPart;
	}

	private handleRenderedCodeblocks(element: ChatTreeItem, part: IChatContentPart, codeBlockStartIndex: number): void {
		if (!part.addDisposable || part.codeblocksPartId === undefined) {
			return;
		}

		const codeBlocksByResponseId = this.codeBlocksByResponseId.get(element.id) ?? [];
		this.codeBlocksByResponseId.set(element.id, codeBlocksByResponseId);
		part.addDisposable(toDisposable(() => {
			const codeBlocksByResponseId = this.codeBlocksByResponseId.get(element.id);
			if (codeBlocksByResponseId) {
				// Only delete if this is my code block
				part.codeblocks?.forEach((info, i) => {
					const codeblock = codeBlocksByResponseId[codeBlockStartIndex + i];
					if (codeblock?.ownerMarkdownPartId === part.codeblocksPartId) {
						delete codeBlocksByResponseId[codeBlockStartIndex + i];
					}
				});
			}
		}));

		part.codeblocks?.forEach((info, i) => {
			codeBlocksByResponseId[codeBlockStartIndex + i] = info;
			part.addDisposable!(thenIfNotDisposed(info.uriPromise, uri => {
				if (!uri) {
					return;
				}

				this.codeBlocksByEditorUri.set(uri, info);
				part.addDisposable!(toDisposable(() => {
					const codeblock = this.codeBlocksByEditorUri.get(uri);
					if (codeblock?.ownerMarkdownPartId === part.codeblocksPartId) {
						this.codeBlocksByEditorUri.delete(uri);
					}
				}));
			}));
		});

	}

	private renderToolInvocation(toolInvocation: IChatToolInvocation | IChatToolInvocationSerialized, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): IChatContentPart | undefined {
		const codeBlockStartIndex = context.codeBlockStartIndex;
		const part = this.instantiationService.createInstance(ChatToolInvocationPart, toolInvocation, context, this.chatContentMarkdownRenderer, this._contentReferencesListPool, this._toolEditorPool, () => this._currentLayoutWidth, this._toolInvocationCodeBlockCollection, this._announcedToolProgressKeys, codeBlockStartIndex);
		part.addDisposable(part.onDidChangeHeight(() => {
			this.updateItemHeight(templateData);
		}));
		this.handleRenderedCodeblocks(context.element, part, codeBlockStartIndex);

		// handling for when we want to put tool invocations inside a thinking part
		const collapsedToolsMode = this.configService.getValue<CollapsedToolsDisplayMode>('chat.agent.thinking.collapsedTools');
		if (isResponseVM(context.element) && collapsedToolsMode !== CollapsedToolsDisplayMode.Off) {

			// create thinking part if it doesn't exist yet
			const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
			if (!lastThinking && part?.domNode && toolInvocation.presentation !== 'hidden' && this.shouldPinPart(toolInvocation, context.element) && collapsedToolsMode === CollapsedToolsDisplayMode.Always) {
				const thinkingPart = this.renderThinkingPart({
					kind: 'thinking',
				}, context, templateData);

				if (thinkingPart instanceof ChatThinkingContentPart) {
					thinkingPart.appendItem(part?.domNode, toolInvocation.toolId, toolInvocation, templateData.value);
					thinkingPart.addDisposable(part);
					thinkingPart.addDisposable(thinkingPart.onDidChangeHeight(() => {
						this.updateItemHeight(templateData);
					}));
				}

				return thinkingPart;
			}

			if (this.shouldPinPart(toolInvocation, context.element)) {
				if (lastThinking && part?.domNode && toolInvocation.presentation !== 'hidden') {
					lastThinking.appendItem(part?.domNode, toolInvocation.toolId, toolInvocation, templateData.value);
					lastThinking.addDisposable(part);
				}
			} else {
				this.finalizeCurrentThinkingPart(context, templateData);
			}
		}

		return part;
	}

	private renderExtensionsContent(extensionsContent: IChatExtensionsContent, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): IChatContentPart | undefined {
		const part = this.instantiationService.createInstance(ChatExtensionsContentPart, extensionsContent);
		part.addDisposable(part.onDidChangeHeight(() => this.updateItemHeight(templateData)));
		return part;
	}

	private renderPullRequestContent(pullRequestContent: IChatPullRequestContent, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): IChatContentPart | undefined {
		const part = this.instantiationService.createInstance(ChatPullRequestContentPart, pullRequestContent);
		part.addDisposable(part.onDidChangeHeight(() => this.updateItemHeight(templateData)));
		return part;
	}

	private renderProgressTask(task: IChatTask | IChatTaskSerialized, templateData: IChatListItemTemplate, context: IChatContentPartRenderContext): IChatContentPart | undefined {
		if (!isResponseVM(context.element)) {
			return;
		}

		const taskPart = this.instantiationService.createInstance(ChatTaskContentPart, task, this._contentReferencesListPool, this.chatContentMarkdownRenderer, context);
		taskPart.addDisposable(taskPart.onDidChangeHeight(() => {
			this.updateItemHeight(templateData);
		}));
		return taskPart;
	}


	private renderConfirmation(context: IChatContentPartRenderContext, confirmation: IChatConfirmation, templateData: IChatListItemTemplate): IChatContentPart {
		const part = this.instantiationService.createInstance(ChatConfirmationContentPart, confirmation, context);
		part.addDisposable(part.onDidChangeHeight(() => this.updateItemHeight(templateData)));
		return part;
	}

	private renderElicitation(context: IChatContentPartRenderContext, elicitation: IChatElicitationRequest | IChatElicitationRequestSerialized, templateData: IChatListItemTemplate): IChatContentPart {
		if (elicitation.kind === 'elicitationSerialized' ? elicitation.isHidden : elicitation.isHidden?.get()) {
			return this.renderNoContent(other => elicitation.kind === other.kind);
		}

		const part = this.instantiationService.createInstance(ChatElicitationContentPart, elicitation, context);
		part.addDisposable(part.onDidChangeHeight(() => this.updateItemHeight(templateData)));
		return part;
	}

	private renderChangesSummary(content: IChatChangesSummaryPart, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): IChatContentPart {
		const part = this.instantiationService.createInstance(ChatCheckpointFileChangesSummaryContentPart, content, context);
		part.addDisposable(part.onDidChangeHeight(() => { this.updateItemHeight(templateData); }));
		return part;
	}

	private renderAttachments(variables: IChatRequestVariableEntry[], contentReferences: ReadonlyArray<IChatContentReference> | undefined, templateData: IChatListItemTemplate) {
		return this.instantiationService.createInstance(ChatAttachmentsContentPart, {
			variables,
			contentReferences,
			domNode: undefined
		});
	}

	private renderTextEdit(context: IChatContentPartRenderContext, chatTextEdit: IChatTextEditGroup, templateData: IChatListItemTemplate): IChatContentPart {
		const textEditPart = this.instantiationService.createInstance(ChatTextEditContentPart, chatTextEdit, context, this.rendererOptions, this._diffEditorPool, this._currentLayoutWidth);
		textEditPart.addDisposable(textEditPart.onDidChangeHeight(() => {
			textEditPart.layout(this._currentLayoutWidth);
			this.updateItemHeight(templateData);
		}));

		return textEditPart;
	}

	private renderMarkdown(markdown: IChatMarkdownContent, templateData: IChatListItemTemplate, context: IChatContentPartRenderContext): IChatContentPart {
		this.finalizeCurrentThinkingPart(context, templateData);
		const element = context.element;
		const fillInIncompleteTokens = isResponseVM(element) && (!element.isComplete || element.isCanceled || element.errorDetails?.responseIsFiltered || element.errorDetails?.responseIsIncomplete || !!element.renderData);
		const codeBlockStartIndex = context.codeBlockStartIndex;
		const markdownPart = templateData.instantiationService.createInstance(ChatMarkdownContentPart, markdown, context, this._editorPool, fillInIncompleteTokens, codeBlockStartIndex, this.chatContentMarkdownRenderer, undefined, this._currentLayoutWidth, this.codeBlockModelCollection, {});
		if (isRequestVM(element)) {
			markdownPart.domNode.tabIndex = 0;
			if (this.configService.getValue<string>('chat.editRequests') === 'inline' && this.rendererOptions.editable) {
				markdownPart.domNode.classList.add('clickable');
				markdownPart.addDisposable(dom.addDisposableListener(markdownPart.domNode, dom.EventType.CLICK, (e: MouseEvent) => {
					if (this.viewModel?.editing?.id === element.id) {
						return;
					}

					// Don't handle clicks on links
					const clickedElement = e.target as HTMLElement;
					if (clickedElement.tagName === 'A') {
						return;
					}

					// Don't handle if there's a text selection in the window
					const selection = dom.getWindow(templateData.rowContainer).getSelection();
					if (selection && !selection.isCollapsed && selection.toString().length > 0) {
						return;
					}

					// Don't handle if there's a selection in code block
					const monacoEditor = dom.findParentWithClass(clickedElement, 'monaco-editor');
					if (monacoEditor) {
						const editorPart = Array.from(this.editorsInUse()).find(editor =>
							editor.element.contains(monacoEditor));

						if (editorPart?.editor.getSelection()?.isEmpty() === false) {
							return;
						}
					}

					e.preventDefault();
					e.stopPropagation();
					this._onDidClickRequest.fire(templateData);
				}));
				markdownPart.addDisposable(this.hoverService.setupManagedHover(getDefaultHoverDelegate('element'), markdownPart.domNode, localize('requestMarkdownPartTitle', "Click to Edit"), { trapFocus: true }));
			}
			markdownPart.addDisposable(dom.addDisposableListener(markdownPart.domNode, dom.EventType.FOCUS, () => {
				this.hoverVisible(templateData.requestHover);
			}));
			markdownPart.addDisposable(dom.addDisposableListener(markdownPart.domNode, dom.EventType.BLUR, () => {
				this.hoverHidden(templateData.requestHover);
			}));
		}

		markdownPart.addDisposable(markdownPart.onDidChangeHeight(() => {
			markdownPart.layout(this._currentLayoutWidth);
			this.updateItemHeight(templateData);
		}));

		this.handleRenderedCodeblocks(element, markdownPart, codeBlockStartIndex);

		return markdownPart;
	}

	renderThinkingPart(content: IChatThinkingPart, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): IChatContentPart {
		// TODO @justschen @karthiknadig: remove this when OSWE moves off commentary channel
		if (!content.id) {
			content.id = Date.now().toString();
		}

		// if array, we do a naive part by part rendering for now
		if (Array.isArray(content.value)) {
			if (content.value.length < 1) {
				const lastThinking = this.getLastThinkingPart(templateData.renderedParts);
				lastThinking?.finalizeTitleIfDefault();
				return this.renderNoContent(other => content.kind === other.kind);
			}
			let lastPart: IChatContentPart | undefined;
			for (const item of content.value) {
				if (item) {
					const lastThinkingPart = lastPart instanceof ChatThinkingContentPart && lastPart.getIsActive() ? lastPart : undefined;
					if (lastThinkingPart) {
						lastThinkingPart.setupThinkingContainer({ ...content, value: item }, context);
					} else {
						const itemContent = { ...content, value: item };
						const itemPart = templateData.instantiationService.createInstance(ChatThinkingContentPart, itemContent, context, this.chatContentMarkdownRenderer);
						itemPart.addDisposable(itemPart.onDidChangeHeight(() => this.updateItemHeight(templateData)));
						lastPart = itemPart;
					}
				}
			}
			return lastPart ?? this.renderNoContent(other => content.kind === other.kind);
			// non-array, handle case where we are currently thinking vs. starting a new thinking part
		} else {
			const lastActiveThinking = this.getLastThinkingPart(templateData.renderedParts);
			if (lastActiveThinking) {
				lastActiveThinking.setupThinkingContainer(content, context);
				return lastActiveThinking;
			} else {
				const part = templateData.instantiationService.createInstance(ChatThinkingContentPart, content, context, this.chatContentMarkdownRenderer);
				part.addDisposable(part.onDidChangeHeight(() => this.updateItemHeight(templateData)));
				return part;
			}

		}
	}

	disposeElement(node: ITreeNode<ChatTreeItem, FuzzyScore>, index: number, templateData: IChatListItemTemplate, details?: IListElementRenderDetails): void {
		this.traceLayout('disposeElement', `Disposing element, index=${index}`);
		templateData.elementDisposables.clear();

		if (templateData.currentElement && !this.viewModel?.editing) {
			this.templateDataByRequestId.delete(templateData.currentElement.id);
		}

		if (isRequestVM(node.element) && node.element.id === this.viewModel?.editing?.id && details?.onScroll) {
			this._onDidDispose.fire(templateData);
		}

		// Don't retain the toolbar context which includes chat viewmodels
		if (templateData.titleToolbar) {
			templateData.titleToolbar.context = undefined;
		}
		templateData.footerToolbar.context = undefined;
	}

	private renderMcpServersInteractionRequired(content: IChatMcpServersStarting, context: IChatContentPartRenderContext, templateData: IChatListItemTemplate): IChatContentPart {
		return this.instantiationService.createInstance(ChatMcpServersInteractionContentPart, content, context);
	}

	disposeTemplate(templateData: IChatListItemTemplate): void {
		templateData.templateDisposables.dispose();
	}

	private hoverVisible(requestHover: HTMLElement) {
		requestHover.style.opacity = '1';
	}

	private hoverHidden(requestHover: HTMLElement) {
		requestHover.style.opacity = '0';
	}

}

/**
 * ChatListDelegate - 聊天列表代理
 *
 * 【功能说明】
 * 实现 IListVirtualDelegate 接口，为虚拟列表提供元素高度计算能力。
 * 虚拟列表使用这个代理来决定：
 * - 元素的高度（用于滚动位置计算）
 * - 使用哪个渲染器
 * - 元素是否有动态高度
 *
 * 【性能优化】
 * 返回已缓存的渲染高度，避免重复计算。
 */
export class ChatListDelegate implements IListVirtualDelegate<ChatTreeItem> {
	/**
	 * 构造函数
	 *
	 * @param defaultElementHeight - 默认元素高度（未渲染时使用）
	 * @param logService - 日志服务
	 */
	constructor(
		private readonly defaultElementHeight: number,
		@ILogService private readonly logService: ILogService
	) { }

	/**
	 * 跟踪布局调试信息
	 *
	 * @param method - 方法名
	 * @param message - 调试消息
	 */
	private _traceLayout(method: string, message: string) {
		if (forceVerboseLayoutTracing) {
			this.logService.info(`ChatListDelegate#${method}: ${message}`);
		} else {
			this.logService.trace(`ChatListDelegate#${method}: ${message}`);
		}
	}

	/**
	 * 获取元素高度（IListVirtualDelegate 接口要求）
	 *
	 * 【功能说明】
	 * 返回元素的高度，用于虚拟列表计算滚动位置和可见区域。
	 * 优先使用已缓存的渲染高度，否则使用默认高度。
	 *
	 * @param element - 聊天元素
	 * @returns 元素高度（像素）
	 */
	getHeight(element: ChatTreeItem): number {
		// 确定元素类型
		const kind = isRequestVM(element) ? 'request' : 'response';
		// 使用缓存的渲染高度，或默认高度
		const height = element.currentRenderedHeight ?? this.defaultElementHeight;
		this._traceLayout('getHeight', `${kind}, height=${height}`);
		return height;
	}

	/**
	 * 获取模板 ID（IListVirtualDelegate 接口要求）
	 *
	 * 【功能说明】
	 * 返回用于渲染元素的模板 ID。
	 * 所有聊天项都使用同一个渲染器。
	 *
	 * @param element - 聊天元素
	 * @returns 渲染器的模板 ID
	 */
	getTemplateId(element: ChatTreeItem): string {
		return ChatListItemRenderer.ID;
	}

	/**
	 * 判断元素是否有动态高度（IListVirtualDelegate 接口要求）
	 *
	 * 【功能说明】
	 * 返回 true 表示元素高度可能变化，需要在渲染后重新计算。
	 * 聊天消息的高度会随内容变化，所以始终返回 true。
	 *
	 * @param element - 聊天元素
	 * @returns 始终返回 true
	 */
	hasDynamicHeight(element: ChatTreeItem): boolean {
		return true;
	}
}

/**
 * 差评原因标签映射
 *
 * 【功能说明】
 * 将差评原因枚举值映射到用户可读的本地化标签。
 * 用于在差评下拉菜单中显示选项。
 */
const voteDownDetailLabels: Record<ChatAgentVoteDownReason, string> = {
	[ChatAgentVoteDownReason.IncorrectCode]: localize('incorrectCode', "Suggested incorrect code"),           // 建议了错误的代码
	[ChatAgentVoteDownReason.DidNotFollowInstructions]: localize('didNotFollowInstructions', "Didn't follow instructions"),  // 没有遵循指令
	[ChatAgentVoteDownReason.MissingContext]: localize('missingContext', "Missing context"),                 // 缺少上下文
	[ChatAgentVoteDownReason.OffensiveOrUnsafe]: localize('offensiveOrUnsafe', "Offensive or unsafe"),       // 冒犯性或不安全
	[ChatAgentVoteDownReason.PoorlyWrittenOrFormatted]: localize('poorlyWrittenOrFormatted', "Poorly written or formatted"),  // 写得不好或格式差
	[ChatAgentVoteDownReason.RefusedAValidRequest]: localize('refusedAValidRequest', "Refused a valid request"),  // 拒绝了有效请求
	[ChatAgentVoteDownReason.IncompleteCode]: localize('incompleteCode', "Incomplete code"),                 // 代码不完整
	[ChatAgentVoteDownReason.WillReportIssue]: localize('reportIssue', "Report an issue"),                   // 报告问题
	[ChatAgentVoteDownReason.Other]: localize('other', "Other"),                                             // 其他
};

/**
 * ChatVoteDownButton - 聊天差评按钮
 *
 * 【功能说明】
 * 继承自 DropdownMenuActionViewItem，提供差评功能的下拉菜单。
 * 用户可以选择具体的差评原因，帮助改进 AI 响应质量。
 *
 * 【差评原因】
 * - 建议了错误的代码
 * - 没有遵循指令
 * - 代码不完整
 * - 缺少上下文
 * - 写得不好或格式差
 * - 拒绝了有效请求
 * - 冒犯性或不安全
 * - 其他
 * - 报告问题（会打开问题报告器）
 */
export class ChatVoteDownButton extends DropdownMenuActionViewItem {
	/**
	 * 构造函数
	 *
	 * @param action - 关联的动作
	 * @param options - 下拉菜单选项
	 * @param commandService - 命令服务
	 * @param issueService - 问题报告服务
	 * @param logService - 日志服务
	 * @param contextMenuService - 上下文菜单服务
	 */
	constructor(
		action: IAction,
		options: IDropdownMenuActionViewItemOptions | undefined,
		@ICommandService private readonly commandService: ICommandService,
		@IWorkbenchIssueService private readonly issueService: IWorkbenchIssueService,
		@ILogService private readonly logService: ILogService,
		@IContextMenuService contextMenuService: IContextMenuService,
	) {
		super(action,
			{ getActions: () => this.getActions(), },  // 动态获取菜单项
			contextMenuService,
			{
				...options,
				classNames: ThemeIcon.asClassNameArray(Codicon.thumbsdown),  // 使用拇指向下图标
			});
	}

	/**
	 * 获取菜单动作列表
	 *
	 * 【功能说明】
	 * 返回差评下拉菜单中的所有选项。
	 *
	 * @returns 动作数组
	 */
	getActions(): readonly IAction[] {
		return [
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.IncorrectCode),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.DidNotFollowInstructions),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.IncompleteCode),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.MissingContext),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.PoorlyWrittenOrFormatted),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.RefusedAValidRequest),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.OffensiveOrUnsafe),
			this.getVoteDownDetailAction(ChatAgentVoteDownReason.Other),
			{
				id: 'reportIssue',
				label: voteDownDetailLabels[ChatAgentVoteDownReason.WillReportIssue],
				tooltip: '',
				enabled: true,
				class: undefined,
				run: async (context: IChatResponseViewModel) => {
					if (!isResponseVM(context)) {
						this.logService.error('ChatVoteDownButton#run: invalid context');
						return;
					}

					await this.commandService.executeCommand(MarkUnhelpfulActionId, context, ChatAgentVoteDownReason.WillReportIssue);
					await this.issueService.openReporter({ extensionId: context.agent?.extensionId.value });
				}
			}
		];
	}

	/**
	 * 渲染按钮
	 *
	 * 【功能说明】
	 * 重写父类的 render 方法，添加选中状态的样式切换。
	 *
	 * @param container - 容器元素
	 */
	override render(container: HTMLElement): void {
		super.render(container);
		// 根据动作的选中状态切换 checked 样式
		this.element?.classList.toggle('checked', this.action.checked);
	}

	/**
	 * 获取差评详情动作
	 *
	 * 【功能说明】
	 * 为指定的差评原因创建一个菜单动作项。
	 * 点击时会执行 MarkUnhelpfulActionId 命令。
	 *
	 * @param reason - 差评原因枚举值
	 * @returns 动作对象
	 */
	private getVoteDownDetailAction(reason: ChatAgentVoteDownReason): IAction {
		// 获取本地化标签
		const label = voteDownDetailLabels[reason];
		return {
			id: MarkUnhelpfulActionId,           // 动作 ID
			label,                               // 显示标签
			tooltip: '',                         // 工具提示（空）
			enabled: true,                       // 始终启用
			// 检查当前选中的原因是否匹配
			checked: (this._context as IChatResponseViewModel).voteDownReason === reason,
			class: undefined,
			// 执行动作
			run: async (context: IChatResponseViewModel) => {
				// 验证上下文类型
				if (!isResponseVM(context)) {
					this.logService.error('ChatVoteDownButton#getVoteDownDetailAction: invalid context');
					return;
				}
				// 执行标记为无用命令
				await this.commandService.executeCommand(MarkUnhelpfulActionId, context, reason);
			}
		};
	}
}
