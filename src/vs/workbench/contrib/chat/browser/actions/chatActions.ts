/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat Actions 模块 - 聊天相关命令和操作
 *
 * 本文件定义了 Chat 功能的核心命令（Actions），包括：
 *
 * 1. 聊天会话操作
 *    - ACTION_ID_NEW_CHAT - 新建聊天
 *    - ACTION_ID_OPEN_CHAT - 打开聊天面板
 *    - TOGGLE_CHAT_ACTION_ID - 切换聊天面板显示
 *
 * 2. 模式切换
 *    - handleModeSwitch() - 在 Ask/Edit/Agent 模式间切换
 *
 * 3. 菜单注册
 *    - CHAT_CATEGORY - 聊天命令分类
 *    - CHAT_CONFIG_MENU_ID - 配置菜单
 *
 * 4. 贡献点
 *    - CopilotTitleBarMenuRendering - 标题栏渲染
 *    - ModeOpenChatGlobalAction - 全局打开聊天操作
 *
 * VS Code Action 系统说明：
 * - Action2 类 - 定义一个命令
 * - registerAction2() - 注册命令到系统
 * - MenuId - 指定命令出现在哪个菜单
 * - ContextKeyExpr - 命令的可用条件
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// ---------- DOM 和浏览器相关 ----------
// isAncestorOfActiveElement: 检查某元素是否是当前活动元素的祖先
import { isAncestorOfActiveElement } from '../../../../../base/browser/dom.js';
// mainWindow: 获取主窗口对象（VS Code 支持多窗口）
import { mainWindow } from '../../../../../base/browser/window.js';

// ---------- 基础工具函数 ----------
// toAction: 将对象转换为 Action
// WorkbenchActionExecutedClassification/Event: 遥测事件类型
import { toAction, WorkbenchActionExecutedClassification, WorkbenchActionExecutedEvent } from '../../../../../base/common/actions.js';
// coalesce: 过滤数组中的 null/undefined 值
import { coalesce } from '../../../../../base/common/arrays.js';
// timeout: 创建延时 Promise
import { timeout } from '../../../../../base/common/async.js';
// Codicon: VS Code 图标库
import { Codicon } from '../../../../../base/common/codicons.js';
// safeIntl: 安全的国际化日期格式化
import { safeIntl } from '../../../../../base/common/date.js';
// Event: 事件处理工具
import { Event } from '../../../../../base/common/event.js';
// MarkdownString: Markdown 字符串封装
import { MarkdownString } from '../../../../../base/common/htmlContent.js';
// KeyCode/KeyMod: 按键码和修饰键
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';
// Disposable: 资源释放基类；markAsSingleton: 标记为单例
import { Disposable, markAsSingleton } from '../../../../../base/common/lifecycle.js';
// language: 当前语言设置
import { language } from '../../../../../base/common/platform.js';
// basename: 获取路径的文件名部分
import { basename } from '../../../../../base/common/resources.js';
// ThemeIcon: 主题图标
import { ThemeIcon } from '../../../../../base/common/themables.js';
// URI: 统一资源标识符
import { URI } from '../../../../../base/common/uri.js';

// ---------- 编辑器相关 ----------
// ICodeEditor: 代码编辑器接口
import { ICodeEditor } from '../../../../../editor/browser/editorBrowser.js';
// EditorAction2: 编辑器操作基类（可访问编辑器实例）
import { EditorAction2 } from '../../../../../editor/browser/editorExtensions.js';
// IRange: 文本范围接口
import { IRange } from '../../../../../editor/common/core/range.js';

// ---------- 国际化 ----------
// localize: 单行国际化；localize2: 返回包含原始文本的对象
import { localize, localize2 } from '../../../../../nls.js';

// ---------- 平台服务 ----------
// IActionViewItemService: 操作视图项服务
import { IActionViewItemService } from '../../../../../platform/actions/browser/actionViewItemService.js';
// DropdownWithPrimaryActionViewItem: 带下拉菜单的主操作按钮
import { DropdownWithPrimaryActionViewItem } from '../../../../../platform/actions/browser/dropdownWithPrimaryActionViewItem.js';
// Action2: 操作基类；MenuId: 菜单标识；registerAction2: 注册操作
import { Action2, ICommandPaletteOptions, MenuId, MenuItemAction, MenuRegistry, registerAction2, SubmenuItemAction } from '../../../../../platform/actions/common/actions.js';
// ICommandService: 命令服务，用于执行命令
import { ICommandService } from '../../../../../platform/commands/common/commands.js';
// IConfigurationService: 配置服务，读写设置
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
// ContextKeyExpr: 上下文键表达式，用于条件判断
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';
// IsLinuxContext/IsWindowsContext: 操作系统判断上下文
import { IsLinuxContext, IsWindowsContext } from '../../../../../platform/contextkey/common/contextkeys.js';
// IDialogService: 对话框服务
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';
// IFileService: 文件服务
import { IFileService } from '../../../../../platform/files/common/files.js';
// IInstantiationService: 实例化服务（依赖注入）；ServicesAccessor: 服务访问器
import { IInstantiationService, ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';
// KeybindingWeight: 快捷键权重
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';
// INotificationService: 通知服务
import { INotificationService } from '../../../../../platform/notification/common/notification.js';
// IOpenerService: URL 打开服务
import { IOpenerService } from '../../../../../platform/opener/common/opener.js';
// product: 产品配置（包含品牌信息等）
import product from '../../../../../platform/product/common/product.js';
// ITelemetryService: 遥测服务
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';

// ---------- 工作台服务 ----------
// ToggleTitleBarConfigAction: 切换标题栏配置的操作
import { ToggleTitleBarConfigAction } from '../../../../browser/parts/titlebar/titlebarActions.js';
// ActiveEditorContext: 活动编辑器上下文；IsCompactTitleBarContext: 紧凑标题栏上下文
import { ActiveEditorContext, IsCompactTitleBarContext } from '../../../../common/contextkeys.js';
// IWorkbenchContribution: 工作台贡献点接口
import { IWorkbenchContribution } from '../../../../common/contributions.js';
// IViewDescriptorService: 视图描述符服务；ViewContainerLocation: 视图容器位置
import { IViewDescriptorService, ViewContainerLocation } from '../../../../common/views.js';
// ChatEntitlement: 聊天权限；IChatEntitlementService: 聊天权限服务
import { ChatEntitlement, IChatEntitlementService } from '../../../../services/chat/common/chatEntitlementService.js';
// AUX_WINDOW_GROUP: 辅助窗口组
import { AUX_WINDOW_GROUP } from '../../../../services/editor/common/editorService.js';
// IHostService: 主机服务（截图等）
import { IHostService } from '../../../../services/host/browser/host.js';
// IWorkbenchLayoutService: 布局服务；Parts: 工作台各部分
import { IWorkbenchLayoutService, Parts } from '../../../../services/layout/browser/layoutService.js';
// IPreferencesService: 偏好设置服务
import { IPreferencesService } from '../../../../services/preferences/common/preferences.js';
// IViewsService: 视图服务
import { IViewsService } from '../../../../services/views/common/viewsService.js';

// ---------- 扩展相关 ----------
// EXTENSIONS_CATEGORY: 扩展分类；IExtensionsWorkbenchService: 扩展服务
import { EXTENSIONS_CATEGORY, IExtensionsWorkbenchService } from '../../../extensions/common/extensions.js';

// ---------- 源代码管理 (SCM) 相关 ----------
// SCM 历史项变更范围内容提供者和 URI 字段
import { SCMHistoryItemChangeRangeContentProvider, ScmHistoryItemChangeRangeUriFields } from '../../../scm/browser/scmHistoryChatContext.js';
// ISCMService: 源代码管理服务
import { ISCMService } from '../../../scm/common/scm.js';

// ---------- 聊天功能相关 ----------
// IChatAgentResult: 聊天代理结果；IChatAgentService: 聊天代理服务
import { IChatAgentResult, IChatAgentService } from '../../common/participants/chatAgents.js';
// ChatContextKeys: 聊天上下文键
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
// ModifiedFileEntryState: 修改文件条目状态
import { ModifiedFileEntryState } from '../../common/editing/chatEditingService.js';
// IChatModel: 聊天模型；IChatResponseModel: 聊天响应模型
import { IChatModel, IChatResponseModel } from '../../common/model/chatModel.js';
// ChatMode: 聊天模式；IChatMode: 聊天模式接口；IChatModeService: 聊天模式服务
import { ChatMode, IChatMode, IChatModeService } from '../../common/chatModes.js';
// IChatService: 聊天服务
import { IChatService } from '../../common/chatService/chatService.js';
// SCM 历史项变更相关的变量条目
import { ISCMHistoryItemChangeRangeVariableEntry, ISCMHistoryItemChangeVariableEntry } from '../../common/attachments/chatVariableEntries.js';
// 聊天视图模型相关
import { IChatRequestViewModel, IChatResponseViewModel, isRequestVM } from '../../common/model/chatViewModel.js';
// IChatWidgetHistoryService: 聊天历史服务
import { IChatWidgetHistoryService } from '../../common/widget/chatWidgetHistoryService.js';
// 聊天常量：代理位置、配置、模式类型
import { ChatAgentLocation, ChatConfiguration, ChatModeKind } from '../../common/constants.js';
// 语言模型相关
import { ILanguageModelChatSelector, ILanguageModelsService } from '../../common/languageModels.js';
// Copilot 使用统计
import { CopilotUsageExtensionFeatureId } from '../../common/languageModelStats.js';
// 工具确认服务
import { ILanguageModelToolsConfirmationService } from '../../common/tools/languageModelToolsConfirmationService.js';
// 工具服务
import { ILanguageModelToolsService } from '../../common/tools/languageModelToolsService.js';
// 聊天视图 ID 和小部件服务
import { ChatViewId, IChatWidget, IChatWidgetService } from '../chat.js';
// 聊天编辑器选项
import { IChatEditorOptions } from '../widgetHosts/editor/chatEditor.js';
// 聊天编辑器输入
import { ChatEditorInput, showClearEditingSessionConfirmation } from '../widgetHosts/editor/chatEditorInput.js';
// 截图转换工具
import { convertBufferToScreenshotVariable } from '../attachments/chatScreenshotContext.js';

// ============================================================================
// 常量定义 - Constants Definition
// ============================================================================

/**
 * CHAT_CATEGORY - 聊天命令分类
 * 在命令面板中显示为 "Chat: xxx"
 * localize2 返回包含 value（本地化）和 original（原文）的对象
 */
export const CHAT_CATEGORY = localize2('chat.category', 'Chat');

/**
 * 聊天操作的命令 ID 常量
 * 这些 ID 用于：
 * 1. 命令面板搜索
 * 2. 快捷键绑定
 * 3. API 调用 (commandService.executeCommand)
 */
// 新建聊天会话
export const ACTION_ID_NEW_CHAT = `workbench.action.chat.newChat`;
// 新建编辑会话
export const ACTION_ID_NEW_EDIT_SESSION = `workbench.action.chat.newEditSession`;
// 打开聊天（旧 ID，保留兼容性）
export const ACTION_ID_OPEN_CHAT = 'workbench.action.openChat';
// 打开聊天（新 ID）
export const CHAT_OPEN_ACTION_ID = 'workbench.action.chat.open';
// 触发聊天设置流程
export const CHAT_SETUP_ACTION_ID = 'workbench.action.chat.triggerSetup';
// 触发支持匿名用户的设置流程
export const CHAT_SETUP_SUPPORT_ANONYMOUS_ACTION_ID = 'workbench.action.chat.triggerSetupSupportAnonymousAction';
// 切换聊天面板显示/隐藏（内部使用，不导出）
const TOGGLE_CHAT_ACTION_ID = 'workbench.action.chat.toggle';

// ============================================================================
// 接口定义 - Interface Definitions
// ============================================================================

/**
 * IChatViewOpenOptions - 打开聊天视图的选项接口
 *
 * 【使用场景】
 * 当通过代码打开聊天视图时，可以传入这些选项来：
 * - 预填充查询内容
 * - 附加文件或截图作为上下文
 * - 指定聊天模式（Ask/Edit/Agent）
 * - 选择特定的语言模型
 *
 * 【示例用法】
 * ```typescript
 * commandService.executeCommand('workbench.action.chat.open', {
 *   query: '帮我重构这段代码',
 *   mode: 'agent',
 *   attachFiles: [fileUri]
 * });
 * ```
 */
export interface IChatViewOpenOptions {
	/**
	 * query - 聊天查询内容
	 * 这是用户要发送给 AI 的问题或指令
	 */
	query: string;

	/**
	 * isPartialQuery - 是否是部分查询
	 * 如果为 true，查询会填充到输入框但不会自动发送
	 * 用户可以继续编辑后再发送
	 */
	isPartialQuery?: boolean;

	/**
	 * toolIds - 要附加的工具 ID 列表
	 * 这些工具必须有 canBeReferencedInPrompt 标志
	 * 系统会解析这些工具并附加到聊天上下文中
	 */
	toolIds?: string[];

	/**
	 * previousRequests - 之前的请求和响应
	 * 用于在聊天视图中显示历史对话
	 * 这对于从其他地方恢复聊天会话很有用
	 */
	previousRequests?: IChatViewOpenRequestEntry[];

	/**
	 * attachScreenshot - 是否附加屏幕截图
	 * 如果为 true，会截取当前窗口的截图并作为上下文附加
	 * 这对于 UI 相关的问题很有用
	 */
	attachScreenshot?: boolean;

	/**
	 * attachFiles - 要附加的文件列表
	 * 可以是简单的 URI，或者包含特定范围的对象
	 * 范围可以指定文件中的特定行
	 */
	attachFiles?: (URI | { uri: URI; range: IRange })[];

	/**
	 * attachHistoryItemChanges - 要附加的 SCM 历史项变更
	 * 用于将 Git 提交的变更作为上下文附加到聊天中
	 */
	attachHistoryItemChanges?: { uri: URI; historyItemId: string }[];

	/**
	 * attachHistoryItemChangeRanges - 要附加的 SCM 历史项变更范围
	 * 用于将一系列 Git 提交的变更作为上下文附加
	 * start 和 end 定义了提交范围
	 */
	attachHistoryItemChangeRanges?: {
		start: { uri: URI; historyItemId: string };
		end: { uri: URI; historyItemId: string };
	}[];

	/**
	 * mode - 聊天模式
	 * 可以是 ChatModeKind 枚举值（Ask/Edit/Agent）
	 * 或者是模式的字符串名称
	 */
	mode?: ChatModeKind | string;

	/**
	 * modelSelector - 语言模型选择器
	 *
	 * 用于指定使用哪个语言模型
	 * 如果找不到匹配的模型会抛出错误
	 * 如果有多个匹配，使用第一个
	 *
	 * 【示例】
	 * 使用 Copilot 的 claude-sonnet-4：
	 * { id: 'claude-sonnet-4', vendor: 'copilot' }
	 *
	 * 使用任何供应商的 claude-sonnet-4：
	 * { id: 'claude-sonnet-4' }
	 */
	modelSelector?: ILanguageModelChatSelector;

	/**
	 * blockOnResponse - 是否阻塞等待响应
	 * 如果为 true，命令会等待 AI 响应完成后才返回
	 * 响应完成包括：完成、错误、等待用户确认等终态
	 */
	blockOnResponse?: boolean;
}

/**
 * IChatViewOpenRequestEntry - 聊天请求条目接口
 * 用于表示一个请求-响应对
 */
export interface IChatViewOpenRequestEntry {
	// 用户的请求内容
	request: string;
	// AI 的响应内容
	response: string;
}

/**
 * CHAT_CONFIG_MENU_ID - 聊天配置菜单的 ID
 *
 * MenuId 是 VS Code 菜单系统的标识符
 * 创建新的 MenuId 可以定义一个新的菜单位置
 * 其他命令可以通过这个 ID 将自己添加到这个菜单中
 */
export const CHAT_CONFIG_MENU_ID = new MenuId('workbench.chat.menu.config');

/**
 * OPEN_CHAT_QUOTA_EXCEEDED_DIALOG - 配额超限对话框命令 ID
 * 当用户的聊天配额用完时，显示此对话框
 */
const OPEN_CHAT_QUOTA_EXCEEDED_DIALOG = 'workbench.action.chat.openQuotaExceededDialog';

// ============================================================================
// 核心 Action 类 - Core Action Classes
// ============================================================================

/**
 * OpenChatGlobalAction - 打开聊天的全局操作（抽象基类）
 *
 * 【设计模式】
 * 这是一个抽象类，定义了打开聊天视图的通用逻辑。
 * 具体的子类（如 PrimaryOpenChatGlobalAction、ModeOpenChatGlobalAction）
 * 继承此类并提供特定的配置。
 *
 * 【功能说明】
 * 1. 打开或聚焦聊天视图
 * 2. 切换聊天模式（Ask/Edit/Agent）
 * 3. 附加上下文（文件、截图、工具等）
 * 4. 发送查询并可选地等待响应
 *
 * 【继承关系】
 * OpenChatGlobalAction extends Action2
 *   ├── PrimaryOpenChatGlobalAction（主打开操作）
 *   └── ModeOpenChatGlobalAction（按模式打开操作）
 */
abstract class OpenChatGlobalAction extends Action2 {
	/**
	 * 构造函数
	 *
	 * @param overrides - 覆盖配置，包含 keybinding、title、id、menu
	 * @param mode - 可选的聊天模式，如果指定则会切换到该模式
	 */
	constructor(overrides: Pick<ICommandPaletteOptions, 'keybinding' | 'title' | 'id' | 'menu'>, private readonly mode?: IChatMode) {
		super({
			// 展开传入的覆盖配置
			...overrides,
			// 使用聊天闪烁图标
			icon: Codicon.chatSparkle,
			// 在命令面板（F1）中显示
			f1: true,
			// 命令分类为 Chat
			category: CHAT_CATEGORY,
			// 前提条件：聊天功能未隐藏且未禁用
			precondition: ContextKeyExpr.and(
				ChatContextKeys.Setup.hidden.negate(),
				ChatContextKeys.Setup.disabled.negate()
			)
		});
	}

	/**
	 * run() - 执行打开聊天的核心逻辑
	 *
	 * 【执行流程】
	 * 1. 解析参数（字符串或选项对象）
	 * 2. 获取或显示聊天小部件
	 * 3. 切换聊天模式（如果指定）
	 * 4. 设置语言模型（如果指定）
	 * 5. 添加历史请求（如果有）
	 * 6. 附加上下文（截图、文件、SCM 历史等）
	 * 7. 发送查询（如果有）
	 * 8. 附加工具（如果有）
	 * 9. 可选地等待响应完成
	 *
	 * @param accessor - 服务访问器
	 * @param opts - 字符串（简单查询）或 IChatViewOpenOptions 对象
	 * @returns 聊天代理结果，或 undefined
	 */
	override async run(accessor: ServicesAccessor, opts?: string | IChatViewOpenOptions): Promise<IChatAgentResult & { type?: 'confirmation' } | undefined> {
		// 参数标准化：如果是字符串，转换为选项对象
		opts = typeof opts === 'string' ? { query: opts } : opts;

		// ========== 获取所需服务 ==========
		const chatService = accessor.get(IChatService);           // 聊天核心服务
		const widgetService = accessor.get(IChatWidgetService);   // 聊天小部件服务
		const toolsService = accessor.get(ILanguageModelToolsService);  // 工具服务
		const hostService = accessor.get(IHostService);           // 主机服务（截图）
		const chatAgentService = accessor.get(IChatAgentService); // 聊天代理服务
		const instaService = accessor.get(IInstantiationService); // 实例化服务
		const commandService = accessor.get(ICommandService);     // 命令服务
		const chatModeService = accessor.get(IChatModeService);   // 聊天模式服务
		const fileService = accessor.get(IFileService);           // 文件服务
		const languageModelService = accessor.get(ILanguageModelsService); // 语言模型服务
		const scmService = accessor.get(ISCMService);             // 源代码管理服务

		let chatWidget = widgetService.lastFocusedWidget;
		// When this was invoked to switch to a mode via keybinding, and some chat widget is focused, use that one.
		// Otherwise, open the view.
		if (!this.mode || !chatWidget || !isAncestorOfActiveElement(chatWidget.domNode)) {
			chatWidget = await widgetService.revealWidget();
		}

		if (!chatWidget) {
			return;
		}

		const switchToMode = (opts?.mode ? chatModeService.findModeByName(opts?.mode) : undefined) ?? this.mode;
		if (switchToMode) {
			await this.handleSwitchToMode(switchToMode, chatWidget, instaService, commandService);
		}

		if (opts?.modelSelector) {
			const ids = await languageModelService.selectLanguageModels(opts.modelSelector, false);
			const id = ids.sort().at(0);
			if (!id) {
				throw new Error(`No language models found matching selector: ${JSON.stringify(opts.modelSelector)}.`);
			}

			const model = languageModelService.lookupLanguageModel(id);
			if (!model) {
				throw new Error(`Language model not loaded: ${id}.`);
			}

			chatWidget.input.setCurrentLanguageModel({ metadata: model, identifier: id });
		}

		if (opts?.previousRequests?.length && chatWidget.viewModel) {
			for (const { request, response } of opts.previousRequests) {
				chatService.addCompleteRequest(chatWidget.viewModel.sessionResource, request, undefined, 0, { message: response });
			}
		}
		if (opts?.attachScreenshot) {
			const screenshot = await hostService.getScreenshot();
			if (screenshot) {
				chatWidget.attachmentModel.addContext(convertBufferToScreenshotVariable(screenshot));
			}
		}
		if (opts?.attachFiles) {
			for (const file of opts.attachFiles) {
				const uri = file instanceof URI ? file : file.uri;
				const range = file instanceof URI ? undefined : file.range;

				if (await fileService.exists(uri)) {
					chatWidget.attachmentModel.addFile(uri, range);
				}
			}
		}
		if (opts?.attachHistoryItemChanges) {
			for (const historyItemChange of opts.attachHistoryItemChanges) {
				const repository = scmService.getRepository(URI.file(historyItemChange.uri.path));
				const historyProvider = repository?.provider.historyProvider.get();
				if (!historyProvider) {
					continue;
				}

				const historyItem = await historyProvider.resolveHistoryItem(historyItemChange.historyItemId);
				if (!historyItem) {
					continue;
				}

				chatWidget.attachmentModel.addContext({
					id: historyItemChange.uri.toString(),
					name: `${basename(historyItemChange.uri)}`,
					value: historyItemChange.uri,
					historyItem: historyItem,
					kind: 'scmHistoryItemChange'
				} satisfies ISCMHistoryItemChangeVariableEntry);
			}
		}
		if (opts?.attachHistoryItemChangeRanges) {
			for (const historyItemChangeRange of opts.attachHistoryItemChangeRanges) {
				const repository = scmService.getRepository(URI.file(historyItemChangeRange.end.uri.path));
				const historyProvider = repository?.provider.historyProvider.get();
				if (!repository || !historyProvider) {
					continue;
				}

				const [historyItemStart, historyItemEnd] = await Promise.all([
					historyProvider.resolveHistoryItem(historyItemChangeRange.start.historyItemId),
					historyProvider.resolveHistoryItem(historyItemChangeRange.end.historyItemId),
				]);
				if (!historyItemStart || !historyItemEnd) {
					continue;
				}

				const uri = historyItemChangeRange.end.uri.with({
					scheme: SCMHistoryItemChangeRangeContentProvider.scheme,
					query: JSON.stringify({
						repositoryId: repository.id,
						start: historyItemStart.id,
						end: historyItemChangeRange.end.historyItemId
					} satisfies ScmHistoryItemChangeRangeUriFields)
				});

				chatWidget.attachmentModel.addContext({
					id: uri.toString(),
					name: `${basename(uri)}`,
					value: uri,
					historyItemChangeStart: {
						uri: historyItemChangeRange.start.uri,
						historyItem: historyItemStart
					},
					historyItemChangeEnd: {
						uri: historyItemChangeRange.end.uri,
						historyItem: {
							...historyItemEnd,
							displayId: historyItemChangeRange.end.historyItemId
						}
					},
					kind: 'scmHistoryItemChangeRange'
				} satisfies ISCMHistoryItemChangeRangeVariableEntry);
			}
		}

		let resp: Promise<IChatResponseModel | undefined> | undefined;

		if (opts?.query) {

			if (opts.isPartialQuery) {
				chatWidget.setInput(opts.query);
			} else {
				if (!chatWidget.viewModel) {
					await Event.toPromise(chatWidget.onDidChangeViewModel);
				}
				await waitForDefaultAgent(chatAgentService, chatWidget.input.currentModeKind);
				chatWidget.setInput(opts.query); // wait until the model is restored before setting the input, or it will be cleared when the model is restored
				resp = chatWidget.acceptInput();
			}
		}

		if (opts?.toolIds && opts.toolIds.length > 0) {
			for (const toolId of opts.toolIds) {
				const tool = toolsService.getTool(toolId);
				if (tool) {
					chatWidget.attachmentModel.addContext({
						id: tool.id,
						name: tool.displayName,
						fullName: tool.displayName,
						value: undefined,
						icon: ThemeIcon.isThemeIcon(tool.icon) ? tool.icon : undefined,
						kind: 'tool'
					});
				}
			}
		}

		chatWidget.focusInput();

		if (opts?.blockOnResponse) {
			const response = await resp;
			if (response) {
				await new Promise<void>(resolve => {
					const d = response.onDidChange(async () => {
						if (response.isComplete || response.isPendingConfirmation.get()) {
							d.dispose();
							resolve();
						}
					});
				});

				return { ...response.result, type: response.isPendingConfirmation.get() ? 'confirmation' : undefined };
			}
		}

		return undefined;
	}

	private async handleSwitchToMode(switchToMode: IChatMode, chatWidget: IChatWidget, instaService: IInstantiationService, commandService: ICommandService): Promise<void> {
		const currentMode = chatWidget.input.currentModeKind;

		if (switchToMode) {
			const model = chatWidget.viewModel?.model;
			const chatModeCheck = model ? await instaService.invokeFunction(handleModeSwitch, currentMode, switchToMode.kind, model.getRequests().length, model) : { needToClearSession: false };
			if (!chatModeCheck) {
				return;
			}
			chatWidget.input.setChatMode(switchToMode.id);

			if (chatModeCheck.needToClearSession) {
				await commandService.executeCommand(ACTION_ID_NEW_CHAT);
			}
		}
	}
}

async function waitForDefaultAgent(chatAgentService: IChatAgentService, mode: ChatModeKind): Promise<void> {
	const defaultAgent = chatAgentService.getDefaultAgent(ChatAgentLocation.Chat, mode);
	if (defaultAgent) {
		return;
	}

	await Promise.race([
		Event.toPromise(Event.filter(chatAgentService.onDidChangeAgents, () => {
			const defaultAgent = chatAgentService.getDefaultAgent(ChatAgentLocation.Chat, mode);
			return Boolean(defaultAgent);
		})),
		timeout(60_000).then(() => { throw new Error('Timed out waiting for default agent'); })
	]);
}

class PrimaryOpenChatGlobalAction extends OpenChatGlobalAction {
	constructor() {
		super({
			id: CHAT_OPEN_ACTION_ID,
			title: localize2('openChat', "Open Chat"),
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib,
				primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyI,
				mac: {
					primary: KeyMod.CtrlCmd | KeyMod.WinCtrl | KeyCode.KeyI
				}
			},
			menu: [{
				id: MenuId.ChatTitleBarMenu,
				group: 'a_open',
				order: 1
			}]
		});
	}
}

export function getOpenChatActionIdForMode(mode: IChatMode): string {
	return `workbench.action.chat.open${mode.name.get()}`;
}

export abstract class ModeOpenChatGlobalAction extends OpenChatGlobalAction {
	constructor(mode: IChatMode, keybinding?: ICommandPaletteOptions['keybinding']) {
		super({
			id: getOpenChatActionIdForMode(mode),
			title: localize2('openChatMode', "Open Chat ({0})", mode.label.get()),
			keybinding
		}, mode);
	}
}

export function registerChatActions() {
	registerAction2(PrimaryOpenChatGlobalAction);
	registerAction2(class extends ModeOpenChatGlobalAction {
		constructor() { super(ChatMode.Ask); }
	});
	registerAction2(class extends ModeOpenChatGlobalAction {
		constructor() {
			super(ChatMode.Agent, {
				when: ContextKeyExpr.has(`config.${ChatConfiguration.AgentEnabled}`),
				weight: KeybindingWeight.WorkbenchContrib,
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyI,
				linux: {
					primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyMod.Shift | KeyCode.KeyI
				}
			},);
		}
	});
	registerAction2(class extends ModeOpenChatGlobalAction {
		constructor() { super(ChatMode.Edit); }
	});

	registerAction2(class ToggleChatAction extends Action2 {
		constructor() {
			super({
				id: TOGGLE_CHAT_ACTION_ID,
				title: localize2('toggleChat', "Toggle Chat"),
				category: CHAT_CATEGORY
			});
		}

		async run(accessor: ServicesAccessor) {
			const layoutService = accessor.get(IWorkbenchLayoutService);
			const viewsService = accessor.get(IViewsService);
			const viewDescriptorService = accessor.get(IViewDescriptorService);
			const widgetService = accessor.get(IChatWidgetService);

			const chatLocation = viewDescriptorService.getViewLocationById(ChatViewId);

			if (viewsService.isViewVisible(ChatViewId)) {
				this.updatePartVisibility(layoutService, chatLocation, false);
			} else {
				this.updatePartVisibility(layoutService, chatLocation, true);
				(await widgetService.revealWidget())?.focusInput();
			}
		}

		private updatePartVisibility(layoutService: IWorkbenchLayoutService, location: ViewContainerLocation | null, visible: boolean): void {
			let part: Parts.PANEL_PART | Parts.SIDEBAR_PART | Parts.AUXILIARYBAR_PART | undefined;
			switch (location) {
				case ViewContainerLocation.Panel:
					part = Parts.PANEL_PART;
					break;
				case ViewContainerLocation.Sidebar:
					part = Parts.SIDEBAR_PART;
					break;
				case ViewContainerLocation.AuxiliaryBar:
					part = Parts.AUXILIARYBAR_PART;
					break;
			}

			if (part) {
				layoutService.setPartHidden(!visible, part);
			}
		}
	});


	// New Chat Editor action removed
	// registerAction2(class NewChatEditorAction extends Action2 { ... });

	// New Chat Window action removed
	// registerAction2(class NewChatWindowAction extends Action2 { ... });

	registerAction2(class ClearChatInputHistoryAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.clearInputHistory',
				title: localize2('interactiveSession.clearHistory.label', "Clear Input History"),
				precondition: ChatContextKeys.enabled,
				category: CHAT_CATEGORY,
				f1: true,
			});
		}
		async run(accessor: ServicesAccessor, ...args: unknown[]) {
			const historyService = accessor.get(IChatWidgetHistoryService);
			historyService.clearHistory();
		}
	});

	registerAction2(class FocusChatAction extends EditorAction2 {
		constructor() {
			super({
				id: 'chat.action.focus',
				title: localize2('actions.interactiveSession.focus', 'Focus Chat List'),
				precondition: ContextKeyExpr.and(ChatContextKeys.inChatInput),
				category: CHAT_CATEGORY,
				keybinding: [
					// On mac, require that the cursor is at the top of the input, to avoid stealing cmd+up to move the cursor to the top
					{
						when: ContextKeyExpr.and(ChatContextKeys.inputCursorAtTop, ChatContextKeys.inQuickChat.negate()),
						primary: KeyMod.CtrlCmd | KeyCode.UpArrow,
						weight: KeybindingWeight.EditorContrib,
					},
					// On win/linux, ctrl+up can always focus the chat list
					{
						when: ContextKeyExpr.and(ContextKeyExpr.or(IsWindowsContext, IsLinuxContext), ChatContextKeys.inQuickChat.negate()),
						primary: KeyMod.CtrlCmd | KeyCode.UpArrow,
						weight: KeybindingWeight.EditorContrib,
					},
					{
						when: ContextKeyExpr.and(ChatContextKeys.inChatSession, ChatContextKeys.inQuickChat),
						primary: KeyMod.CtrlCmd | KeyCode.DownArrow,
						weight: KeybindingWeight.WorkbenchContrib,
					}
				]
			});
		}

		runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor): void | Promise<void> {
			const editorUri = editor.getModel()?.uri;
			if (editorUri) {
				const widgetService = accessor.get(IChatWidgetService);
				widgetService.getWidgetByInputUri(editorUri)?.focusResponseItem();
			}
		}
	});

	registerAction2(class FocusMostRecentlyFocusedChatAction extends EditorAction2 {
		constructor() {
			super({
				id: 'workbench.chat.action.focusLastFocused',
				title: localize2('actions.interactiveSession.focusLastFocused', 'Focus Last Focused Chat List Item'),
				precondition: ContextKeyExpr.and(ChatContextKeys.inChatInput),
				category: CHAT_CATEGORY,
				keybinding: [
					// On mac, require that the cursor is at the top of the input, to avoid stealing cmd+up to move the cursor to the top
					{
						when: ContextKeyExpr.and(ChatContextKeys.inputCursorAtTop, ChatContextKeys.inQuickChat.negate()),
						primary: KeyMod.CtrlCmd | KeyCode.UpArrow | KeyMod.Shift,
						weight: KeybindingWeight.EditorContrib + 1,
					},
					// On win/linux, ctrl+up can always focus the chat list
					{
						when: ContextKeyExpr.and(ContextKeyExpr.or(IsWindowsContext, IsLinuxContext), ChatContextKeys.inQuickChat.negate()),
						primary: KeyMod.CtrlCmd | KeyCode.UpArrow | KeyMod.Shift,
						weight: KeybindingWeight.EditorContrib + 1,
					},
					{
						when: ContextKeyExpr.and(ChatContextKeys.inChatSession, ChatContextKeys.inQuickChat),
						primary: KeyMod.CtrlCmd | KeyCode.DownArrow | KeyMod.Shift,
						weight: KeybindingWeight.WorkbenchContrib + 1,
					}
				]
			});
		}

		runEditorCommand(accessor: ServicesAccessor, editor: ICodeEditor): void | Promise<void> {
			const editorUri = editor.getModel()?.uri;
			if (editorUri) {
				const widgetService = accessor.get(IChatWidgetService);
				widgetService.getWidgetByInputUri(editorUri)?.focusResponseItem(true);
			}
		}
	});

	registerAction2(class FocusChatInputAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.focusInput',
				title: localize2('interactiveSession.focusInput.label', "Focus Chat Input"),
				f1: false,
				keybinding: [
					{
						primary: KeyMod.CtrlCmd | KeyCode.DownArrow,
						weight: KeybindingWeight.WorkbenchContrib,
						when: ContextKeyExpr.and(ChatContextKeys.inChatSession, ChatContextKeys.inChatInput.negate(), ChatContextKeys.inQuickChat.negate()),
					},
					{
						when: ContextKeyExpr.and(ChatContextKeys.inChatSession, ChatContextKeys.inChatInput.negate(), ChatContextKeys.inQuickChat),
						primary: KeyMod.CtrlCmd | KeyCode.UpArrow,
						weight: KeybindingWeight.WorkbenchContrib,
					}
				]
			});
		}
		run(accessor: ServicesAccessor, ...args: unknown[]) {
			const widgetService = accessor.get(IChatWidgetService);
			widgetService.lastFocusedWidget?.focusInput();
		}
	});

	const nonEnterpriseCopilotUsers = ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.notEquals(`config.${defaultChat.completionsAdvancedSetting}.authProvider`, defaultChat.provider.enterprise.id));
	registerAction2(class extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.manageSettings',
				title: localize2('manageChat', "Manage Chat"),
				category: CHAT_CATEGORY,
				f1: true,
				precondition: ContextKeyExpr.and(
					ContextKeyExpr.or(
						ChatContextKeys.Entitlement.planFree,
						ChatContextKeys.Entitlement.planPro,
						ChatContextKeys.Entitlement.planProPlus
					),
					nonEnterpriseCopilotUsers
				),
				menu: {
					id: MenuId.ChatTitleBarMenu,
					group: 'y_manage',
					order: 1,
					when: nonEnterpriseCopilotUsers
				}
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			const openerService = accessor.get(IOpenerService);
			openerService.open(URI.parse(defaultChat.manageSettingsUrl));
		}
	});

	registerAction2(class ShowExtensionsUsingCopilot extends Action2 {

		constructor() {
			super({
				id: 'workbench.action.chat.showExtensionsUsingCopilot',
				title: localize2('showCopilotUsageExtensions', "Show Extensions using Copilot"),
				f1: true,
				category: EXTENSIONS_CATEGORY,
				precondition: ChatContextKeys.enabled
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			const extensionsWorkbenchService = accessor.get(IExtensionsWorkbenchService);
			extensionsWorkbenchService.openSearch(`@contribute:${CopilotUsageExtensionFeatureId}`);
		}
	});

	registerAction2(class ConfigureCopilotCompletions extends Action2 {

		constructor() {
			super({
				id: 'workbench.action.chat.configureCodeCompletions',
				title: localize2('configureCompletions', "Configure Inline Suggestions..."),
				precondition: ContextKeyExpr.and(
					ChatContextKeys.Setup.installed,
					ChatContextKeys.Setup.disabled.negate(),
					ChatContextKeys.Setup.untrusted.negate()
				),
				menu: {
					id: MenuId.ChatTitleBarMenu,
					group: 'f_completions',
					order: 10,
				}
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			const commandService = accessor.get(ICommandService);
			commandService.executeCommand(defaultChat.completionsMenuCommand);
		}
	});

	registerAction2(class ShowQuotaExceededDialogAction extends Action2 {

		constructor() {
			super({
				id: OPEN_CHAT_QUOTA_EXCEEDED_DIALOG,
				title: localize('upgradeChat', "Upgrade GitHub Copilot Plan")
			});
		}

		override async run(accessor: ServicesAccessor) {
			const chatEntitlementService = accessor.get(IChatEntitlementService);
			const commandService = accessor.get(ICommandService);
			const dialogService = accessor.get(IDialogService);
			const telemetryService = accessor.get(ITelemetryService);

			let message: string;
			const chatQuotaExceeded = chatEntitlementService.quotas.chat?.percentRemaining === 0;
			const completionsQuotaExceeded = chatEntitlementService.quotas.completions?.percentRemaining === 0;
			if (chatQuotaExceeded && !completionsQuotaExceeded) {
				message = localize('chatQuotaExceeded', "You've reached your monthly chat messages quota. You still have free inline suggestions available.");
			} else if (completionsQuotaExceeded && !chatQuotaExceeded) {
				message = localize('completionsQuotaExceeded', "You've reached your monthly inline suggestions quota. You still have free chat messages available.");
			} else {
				message = localize('chatAndCompletionsQuotaExceeded', "You've reached your monthly chat messages and inline suggestions quota.");
			}

			if (chatEntitlementService.quotas.resetDate) {
				const dateFormatter = chatEntitlementService.quotas.resetDateHasTime ? safeIntl.DateTimeFormat(language, { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: 'numeric' }) : safeIntl.DateTimeFormat(language, { year: 'numeric', month: 'long', day: 'numeric' });
				const quotaResetDate = new Date(chatEntitlementService.quotas.resetDate);
				message = [message, localize('quotaResetDate', "The allowance will reset on {0}.", dateFormatter.value.format(quotaResetDate))].join(' ');
			}

			const free = chatEntitlementService.entitlement === ChatEntitlement.Free;
			const upgradeToPro = free ? localize('upgradeToPro', "Upgrade to GitHub Copilot Pro (your first 30 days are free) for:\n- Unlimited inline suggestions\n- Unlimited chat messages\n- Access to premium models") : undefined;

			await dialogService.prompt({
				type: 'none',
				message: localize('copilotQuotaReached', "GitHub Copilot Quota Reached"),
				cancelButton: {
					label: localize('dismiss', "Dismiss"),
					run: () => { /* noop */ }
				},
				buttons: [
					{
						label: free ? localize('upgradePro', "Upgrade to GitHub Copilot Pro") : localize('upgradePlan', "Upgrade GitHub Copilot Plan"),
						run: () => {
							const commandId = 'workbench.action.chat.upgradePlan';
							telemetryService.publicLog2<WorkbenchActionExecutedEvent, WorkbenchActionExecutedClassification>('workbenchActionExecuted', { id: commandId, from: 'chat-dialog' });
							commandService.executeCommand(commandId);
						}
					},
				],
				custom: {
					icon: Codicon.copilotWarningLarge,
					markdownDetails: coalesce([
						{ markdown: new MarkdownString(message, true) },
						upgradeToPro ? { markdown: new MarkdownString(upgradeToPro, true) } : undefined
					])
				}
			});
		}
	});

	registerAction2(class ResetTrustedToolsAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.resetTrustedTools',
				title: localize2('resetTrustedTools', "Reset Tool Confirmations"),
				category: CHAT_CATEGORY,
				f1: true,
				precondition: ChatContextKeys.enabled
			});
		}
		override run(accessor: ServicesAccessor): void {
			accessor.get(ILanguageModelToolsConfirmationService).resetToolAutoConfirmation();
			accessor.get(INotificationService).info(localize('resetTrustedToolsSuccess', "Tool confirmation preferences have been reset."));
		}
	});

	registerAction2(class UpdateInstructionsAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.generateInstructions',
				title: localize2('generateInstructions', "Generate Workspace Instructions File"),
				shortTitle: localize2('generateInstructions.short', "Generate Chat Instructions"),
				category: CHAT_CATEGORY,
				icon: Codicon.sparkle,
				f1: true,
				precondition: ChatContextKeys.enabled,
				menu: {
					id: CHAT_CONFIG_MENU_ID,
					when: ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.equals('view', ChatViewId)),
					order: 11,
					group: '1_level'
				}
			});
		}

		async run(accessor: ServicesAccessor): Promise<void> {
			const commandService = accessor.get(ICommandService);

			// Use chat command to open and send the query
			const query = `Analyze this codebase to generate or update \`.github/copilot-instructions.md\` for guiding AI coding agents.

Focus on discovering the essential knowledge that would help an AI agents be immediately productive in this codebase. Consider aspects like:
- The "big picture" architecture that requires reading multiple files to understand - major components, service boundaries, data flows, and the "why" behind structural decisions
- Critical developer workflows (builds, tests, debugging) especially commands that aren't obvious from file inspection alone
- Project-specific conventions and patterns that differ from common practices
- Integration points, external dependencies, and cross-component communication patterns

Source existing AI conventions from \`**/{.github/copilot-instructions.md,AGENT.md,AGENTS.md,CLAUDE.md,.cursorrules,.windsurfrules,.clinerules,.cursor/rules/**,.windsurf/rules/**,.clinerules/**,README.md}\` (do one glob search).

Guidelines (read more at https://aka.ms/vscode-instructions-docs):
- If \`.github/copilot-instructions.md\` exists, merge intelligently - preserve valuable content while updating outdated sections
- Write concise, actionable instructions (~20-50 lines) using markdown structure
- Include specific examples from the codebase when describing patterns
- Avoid generic advice ("write tests", "handle errors") - focus on THIS project's specific approaches
- Document only discoverable patterns, not aspirational practices
- Reference key files/directories that exemplify important patterns

Update \`.github/copilot-instructions.md\` for the user, then ask for feedback on any unclear or incomplete sections to iterate.`;

			await commandService.executeCommand('workbench.action.chat.open', {
				mode: 'agent',
				query: query,
			});
		}
	});

	registerAction2(class OpenChatFeatureSettingsAction extends Action2 {
		constructor() {
			super({
				id: 'workbench.action.chat.openFeatureSettings',
				title: localize2('openChatFeatureSettings', "Chat Settings"),
				shortTitle: localize('openChatFeatureSettings.short', "Chat Settings"),
				category: CHAT_CATEGORY,
				f1: true,
				precondition: ChatContextKeys.enabled,
				menu: [{
					id: CHAT_CONFIG_MENU_ID,
					when: ContextKeyExpr.and(ChatContextKeys.enabled, ContextKeyExpr.equals('view', ChatViewId)),
					order: 15,
					group: '3_configure'
				},
				{
					id: MenuId.ChatWelcomeContext,
					group: '2_settings',
					order: 1
				}]
			});
		}

		override async run(accessor: ServicesAccessor): Promise<void> {
			const preferencesService = accessor.get(IPreferencesService);
			preferencesService.openSettings({ query: '@feature:chat ' });
		}
	});

	MenuRegistry.appendMenuItem(MenuId.ViewTitle, {
		submenu: CHAT_CONFIG_MENU_ID,
		title: localize2('config.label', "Configure Chat"),
		group: 'navigation',
		when: ContextKeyExpr.equals('view', ChatViewId),
		icon: Codicon.gear,
		order: 6
	});
}

export function stringifyItem(item: IChatRequestViewModel | IChatResponseViewModel, includeName = true): string {
	if (isRequestVM(item)) {
		return (includeName ? `${item.username}: ` : '') + item.messageText;
	} else {
		return (includeName ? `${item.username}: ` : '') + item.response.toString();
	}
}


// --- Title Bar Chat Controls

const defaultChat = {
	manageSettingsUrl: product.defaultChatAgent?.manageSettingsUrl ?? '',
	provider: product.defaultChatAgent?.provider ?? { enterprise: { id: '' } },
	completionsAdvancedSetting: product.defaultChatAgent?.completionsAdvancedSetting ?? '',
	completionsMenuCommand: product.defaultChatAgent?.completionsMenuCommand ?? '',
};

// Add next to the command center if command center is disabled
MenuRegistry.appendMenuItem(MenuId.CommandCenter, {
	submenu: MenuId.ChatTitleBarMenu,
	title: localize('title4', "Chat"),
	icon: Codicon.chatSparkle,
	when: ContextKeyExpr.and(
		ChatContextKeys.supported,
		ContextKeyExpr.and(
			ChatContextKeys.Setup.hidden.negate(),
			ChatContextKeys.Setup.disabled.negate()
		),
		ContextKeyExpr.has('config.chat.commandCenter.enabled')
	),
	order: 10001 // to the right of command center
});

// Add to the global title bar if command center is disabled
MenuRegistry.appendMenuItem(MenuId.TitleBar, {
	submenu: MenuId.ChatTitleBarMenu,
	title: localize('title4', "Chat"),
	group: 'navigation',
	icon: Codicon.chatSparkle,
	when: ContextKeyExpr.and(
		ChatContextKeys.supported,
		ContextKeyExpr.and(
			ChatContextKeys.Setup.hidden.negate(),
			ChatContextKeys.Setup.disabled.negate()
		),
		ContextKeyExpr.has('config.chat.commandCenter.enabled'),
		ContextKeyExpr.has('config.window.commandCenter').negate(),
	),
	order: 1
});

registerAction2(class ToggleCopilotControl extends ToggleTitleBarConfigAction {
	constructor() {
		super(
			'chat.commandCenter.enabled',
			localize('toggle.chatControl', 'Chat Controls'),
			localize('toggle.chatControlsDescription', "Toggle visibility of the Chat Controls in title bar"), 5,
			ContextKeyExpr.and(
				ContextKeyExpr.and(
					ChatContextKeys.Setup.hidden.negate(),
					ChatContextKeys.Setup.disabled.negate()
				),
				IsCompactTitleBarContext.negate(),
				ChatContextKeys.supported
			)
		);
	}
});

export class CopilotTitleBarMenuRendering extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.copilotTitleBarMenuRendering';

	constructor(
		@IActionViewItemService actionViewItemService: IActionViewItemService,
		@IChatEntitlementService chatEntitlementService: IChatEntitlementService,
	) {
		super();

		const disposable = actionViewItemService.register(MenuId.CommandCenter, MenuId.ChatTitleBarMenu, (action, options, instantiationService, windowId) => {
			if (!(action instanceof SubmenuItemAction)) {
				return undefined;
			}

			const dropdownAction = toAction({
				id: 'copilot.titleBarMenuRendering.more',
				label: localize('more', "More..."),
				run() { }
			});

			const chatSentiment = chatEntitlementService.sentiment;
			const chatQuotaExceeded = chatEntitlementService.quotas.chat?.percentRemaining === 0;
			const signedOut = chatEntitlementService.entitlement === ChatEntitlement.Unknown;
			const anonymous = chatEntitlementService.anonymous;
			const free = chatEntitlementService.entitlement === ChatEntitlement.Free;

			const isAuxiliaryWindow = windowId !== mainWindow.vscodeWindowId;
			let primaryActionId = isAuxiliaryWindow ? CHAT_OPEN_ACTION_ID : TOGGLE_CHAT_ACTION_ID;
			let primaryActionTitle = isAuxiliaryWindow ? localize('openChat', "Open Chat") : localize('toggleChat', "Toggle Chat");
			let primaryActionIcon = Codicon.chatSparkle;
			if (chatSentiment.installed && !chatSentiment.disabled) {
				if (signedOut && !anonymous) {
					primaryActionId = CHAT_SETUP_ACTION_ID;
					primaryActionTitle = localize('signInToChatSetup', "Sign in to use AI features...");
					primaryActionIcon = Codicon.chatSparkleError;
				} else if (chatQuotaExceeded && free) {
					primaryActionId = OPEN_CHAT_QUOTA_EXCEEDED_DIALOG;
					primaryActionTitle = localize('chatQuotaExceededButton', "GitHub Copilot Free plan chat messages quota reached. Click for details.");
					primaryActionIcon = Codicon.chatSparkleWarning;
				}
			}
			return instantiationService.createInstance(DropdownWithPrimaryActionViewItem, instantiationService.createInstance(MenuItemAction, {
				id: primaryActionId,
				title: primaryActionTitle,
				icon: primaryActionIcon,
			}, undefined, undefined, undefined, undefined), dropdownAction, action.actions, '', { ...options, skipTelemetry: true });
		}, Event.any(
			chatEntitlementService.onDidChangeSentiment,
			chatEntitlementService.onDidChangeQuotaExceeded,
			chatEntitlementService.onDidChangeEntitlement,
			chatEntitlementService.onDidChangeAnonymous
		));

		// Reduces flicker a bit on reload/restart
		markAsSingleton(disposable);
	}
}

/**
 * Returns whether we can continue clearing/switching chat sessions, false to cancel.
 */
export async function handleCurrentEditingSession(model: IChatModel, phrase: string | undefined, dialogService: IDialogService): Promise<boolean> {
	return showClearEditingSessionConfirmation(model, dialogService, { messageOverride: phrase });
}

/**
 * Returns whether we can switch the agent, based on whether the user had to agree to clear the session, false to cancel.
 */
export async function handleModeSwitch(
	accessor: ServicesAccessor,
	fromMode: ChatModeKind,
	toMode: ChatModeKind,
	requestCount: number,
	model: IChatModel | undefined,
): Promise<false | { needToClearSession: boolean }> {
	if (!model?.editingSession || fromMode === toMode) {
		return { needToClearSession: false };
	}

	const configurationService = accessor.get(IConfigurationService);
	const dialogService = accessor.get(IDialogService);
	const needToClearEdits = (!configurationService.getValue(ChatConfiguration.Edits2Enabled) && (fromMode === ChatModeKind.Edit || toMode === ChatModeKind.Edit)) && requestCount > 0;
	if (needToClearEdits) {
		// If not using edits2 and switching into or out of edit mode, ask to discard the session
		const phrase = localize('switchMode.confirmPhrase', "Switching agents will end your current edit session.");

		const currentEdits = model.editingSession.entries.get();
		const undecidedEdits = currentEdits.filter((edit) => edit.state.get() === ModifiedFileEntryState.Modified);
		if (undecidedEdits.length > 0) {
			if (!await handleCurrentEditingSession(model, phrase, dialogService)) {
				return false;
			}

			return { needToClearSession: true };
		} else {
			const confirmation = await dialogService.confirm({
				title: localize('agent.newSession', "Start new session?"),
				message: localize('agent.newSessionMessage', "Changing the agent will end your current edit session. Would you like to change the agent?"),
				primaryButton: localize('agent.newSession.confirm', "Yes"),
				type: 'info'
			});
			if (!confirmation.confirmed) {
				return false;
			}

			return { needToClearSession: true };
		}
	}

	return { needToClearSession: false };
}

export interface IClearEditingSessionConfirmationOptions {
	titleOverride?: string;
	messageOverride?: string;
	isArchiveAction?: boolean;
}


// --- Chat Submenus in various Components

MenuRegistry.appendMenuItem(MenuId.EditorContext, {
	submenu: MenuId.ChatTextEditorMenu,
	group: '1_chat',
	order: 5,
	title: localize('generateCode', "Generate Code"),
	when: ContextKeyExpr.and(
		ChatContextKeys.Setup.hidden.negate(),
		ChatContextKeys.Setup.disabled.negate()
	)
});

// --- Chat Default Visibility

registerAction2(class ToggleDefaultVisibilityAction extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.chat.toggleDefaultVisibility',
			title: localize2('chat.toggleDefaultVisibility.label', "Show View by Default"),
			toggled: ContextKeyExpr.equals('config.workbench.secondarySideBar.defaultVisibility', 'hidden').negate(),
			f1: false,
			menu: {
				id: MenuId.ViewTitle,
				when: ContextKeyExpr.and(
					ContextKeyExpr.equals('view', ChatViewId),
					ChatContextKeys.panelLocation.isEqualTo(ViewContainerLocation.AuxiliaryBar),
				),
				order: 0,
				group: '5_configure'
			},
		});
	}

	async run(accessor: ServicesAccessor) {
		const configurationService = accessor.get(IConfigurationService);

		const currentValue = configurationService.getValue<'hidden' | unknown>('workbench.secondarySideBar.defaultVisibility');
		configurationService.updateValue('workbench.secondarySideBar.defaultVisibility', currentValue !== 'hidden' ? 'hidden' : 'visible');
	}
});

registerAction2(class EditToolApproval extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.chat.editToolApproval',
			title: localize2('chat.editToolApproval.label', "Manage Tool Approval"),
			metadata: {
				description: localize2('chat.editToolApproval.description', "Edit/manage the tool approval and confirmation preferences for AI chat agents."),
			},
			precondition: ChatContextKeys.enabled,
			f1: true,
			category: CHAT_CATEGORY,
		});
	}

	async run(accessor: ServicesAccessor, scope?: 'workspace' | 'profile' | 'session'): Promise<void> {
		const confirmationService = accessor.get(ILanguageModelToolsConfirmationService);
		const toolsService = accessor.get(ILanguageModelToolsService);
		confirmationService.manageConfirmationPreferences([...toolsService.getTools()], scope ? { defaultScope: scope } : undefined);
	}
});

registerAction2(class ToggleChatViewTitleAction extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.chat.toggleChatViewTitle',
			title: localize2('chat.toggleChatViewTitle.label', "Show Chat Title"),
			toggled: ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewTitleEnabled}`, true),
			menu: {
				id: MenuId.ChatWelcomeContext,
				group: '1_modify',
				order: 2,
				when: ChatContextKeys.inChatEditor.negate()
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const configurationService = accessor.get(IConfigurationService);

		const chatViewTitleEnabled = configurationService.getValue<boolean>(ChatConfiguration.ChatViewTitleEnabled);
		await configurationService.updateValue(ChatConfiguration.ChatViewTitleEnabled, !chatViewTitleEnabled);
	}
});

registerAction2(class ToggleChatViewWelcomeAction extends Action2 {
	constructor() {
		super({
			id: 'workbench.action.chat.toggleChatViewWelcome',
			title: localize2('chat.toggleChatViewWelcome.label', "Show Welcome"),
			category: CHAT_CATEGORY,
			precondition: ChatContextKeys.enabled,
			toggled: ContextKeyExpr.equals(`config.${ChatConfiguration.ChatViewWelcomeEnabled}`, true),
			menu: {
				id: MenuId.ChatWelcomeContext,
				group: '1_modify',
				order: 3,
				when: ChatContextKeys.inChatEditor.negate()
			}
		});
	}

	async run(accessor: ServicesAccessor): Promise<void> {
		const configurationService = accessor.get(IConfigurationService);

		const chatViewWelcomeEnabled = configurationService.getValue<boolean>(ChatConfiguration.ChatViewWelcomeEnabled);
		await configurationService.updateValue(ChatConfiguration.ChatViewWelcomeEnabled, !chatViewWelcomeEnabled);
	}
});
