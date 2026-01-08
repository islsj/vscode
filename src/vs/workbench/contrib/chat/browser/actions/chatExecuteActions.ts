/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat 执行操作模块
 *
 * 本文件定义了聊天发送相关的所有 Action（命令），包括：
 *
 * 1. 发送操作
 *    - ChatSubmitAction - Ask 模式下的发送按钮
 *    - ChatEditingSessionSubmitAction - Edit/Agent 模式下的发送按钮
 *    - ChatSubmitWithCodebaseAction - 带 @codebase 上下文发送
 *    - SendToNewChatAction - 发送到新聊天
 *
 * 2. 取消操作
 *    - CancelAction - 取消正在进行的请求
 *    - CancelEdit - 取消编辑操作
 *
 * 3. 模式/模型切换
 *    - ToggleChatModeAction - 切换 Ask/Edit/Agent 模式
 *    - SwitchToNextModelAction - 切换到下一个模型
 *    - OpenModelPickerAction - 打开模型选择器
 *    - OpenModePickerAction - 打开模式选择器
 *
 * VS Code Action 系统：
 * - Action2 是命令基类
 * - registerAction2() 注册命令
 * - menu 配置命令在哪些菜单显示
 * - keybinding 配置快捷键
 * - precondition 配置命令可用条件
 */

// ==================== 导入依赖 ====================
import { Codicon } from '../../../../../base/common/codicons.js';  // 图标库
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';  // 键盘按键码
import { basename } from '../../../../../base/common/resources.js';  // 路径工具函数
import { ThemeIcon } from '../../../../../base/common/themables.js';  // 主题图标
import { assertType } from '../../../../../base/common/types.js';  // 类型断言工具
import { URI } from '../../../../../base/common/uri.js';  // URI 统一资源标识符
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';  // 服务访问器（用于依赖注入）
import { EditorContextKeys } from '../../../../../editor/common/editorContextKeys.js';  // 编辑器上下文键
import { localize, localize2 } from '../../../../../nls.js';  // 国际化函数
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';  // Action 基类和注册函数
import { ICommandService } from '../../../../../platform/commands/common/commands.js';  // 命令服务
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';  // 配置服务
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';  // 上下文键表达式
import { IDialogService } from '../../../../../platform/dialogs/common/dialogs.js';  // 对话框服务
import { IInstantiationService } from '../../../../../platform/instantiation/common/instantiation.js';  // 实例化服务
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';  // 快捷键权重
import { ITelemetryService } from '../../../../../platform/telemetry/common/telemetry.js';  // 遥测服务
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';  // 聊天上下文键
import { IChatMode, IChatModeService } from '../../common/chatModes.js';  // 聊天模式服务
import { chatVariableLeader } from '../../common/requestParser/chatParserTypes.js';  // 变量前导符（@）
import { IChatService } from '../../common/chatService/chatService.js';  // 聊天服务
import { ChatAgentLocation, ChatConfiguration, ChatModeKind, } from '../../common/constants.js';  // 聊天常量
import { ILanguageModelChatMetadata } from '../../common/languageModels.js';  // 语言模型元数据
import { ILanguageModelToolsService } from '../../common/tools/languageModelToolsService.js';  // 语言模型工具服务
import { IChatWidget, IChatWidgetService } from '../chat.js';  // Widget 接口和服务
import { getEditingSessionContext } from '../chatEditing/chatEditingActions.js';  // 编辑会话上下文
import { ctxHasEditorModification } from '../chatEditing/chatEditingEditorContextKeys.js';  // 编辑器修改上下文键
import { ACTION_ID_NEW_CHAT, CHAT_CATEGORY, handleCurrentEditingSession, handleModeSwitch } from './chatActions.js';  // 聊天操作工具
import { ContinueChatInSessionAction } from './chatContinueInAction.js';  // 继续聊天操作

// ==================== 接口定义 ====================

/**
 * 语音聊天执行操作上下文接口
 */
export interface IVoiceChatExecuteActionContext {
	// 是否禁用超时
	readonly disableTimeout?: boolean;
}

/**
 * 聊天执行操作上下文接口
 * 用于传递执行聊天命令时的上下文信息
 */
export interface IChatExecuteActionContext {
	// 聊天组件实例
	widget?: IChatWidget;
	// 输入值
	inputValue?: string;
	// 语音上下文
	voice?: IVoiceChatExecuteActionContext;
}

/**
 * 提交操作的抽象基类
 * 处理聊天输入的提交逻辑，包括编辑模式下的撤销确认
 */
abstract class SubmitAction extends Action2 {
	/**
	 * 执行提交操作
	 * @param accessor 服务访问器
	 * @param args 参数列表，第一个参数为执行上下文
	 */
	async run(accessor: ServicesAccessor, ...args: unknown[]) {
		// 获取执行上下文
		const context = args[0] as IChatExecuteActionContext | undefined;
		const telemetryService = accessor.get(ITelemetryService);  // 遥测服务
		const widgetService = accessor.get(IChatWidgetService);  // 聊天组件服务
		// 获取目标组件：优先使用上下文中的组件，否则使用最后聚焦的组件
		const widget = context?.widget ?? widgetService.lastFocusedWidget;

		// ==================== 编辑模式处理 ====================
		// 如果正在编辑某个请求
		if (widget?.viewModel?.editing) {
			const configurationService = accessor.get(IConfigurationService);  // 配置服务
			const dialogService = accessor.get(IDialogService);  // 对话框服务
			const chatService = accessor.get(IChatService);  // 聊天服务
			// 获取聊天会话模型
			const chatModel = chatService.getSession(widget.viewModel.sessionResource);
			if (!chatModel) {
				return;
			}

			// 获取编辑会话
			const session = chatModel.editingSession;
			if (!session) {
				return;
			}

			// 获取正在编辑的请求 ID
			const requestId = widget.viewModel?.editing.id;

			if (requestId) {
				// 获取所有聊天请求
				const chatRequests = chatModel.getRequests();
				// 找到当前编辑请求的索引
				const itemIndex = chatRequests.findIndex(request => request.id === requestId);
				// 计算需要撤销的编辑数量
				const editsToUndo = chatRequests.length - itemIndex;

				// 获取要移除的请求列表
				const requestsToRemove = chatRequests.slice(itemIndex);
				const requestIdsToRemove = new Set(requestsToRemove.map(request => request.id));
				// 找出这些请求修改过的文件条目
				const entriesModifiedInRequestsToRemove = session.entries.get().filter((entry) => requestIdsToRemove.has(entry.lastModifyingRequestId)) ?? [];
				// 判断是否需要显示确认对话框
				const shouldPrompt = entriesModifiedInRequestsToRemove.length > 0 && configurationService.getValue('chat.editing.confirmEditRequestRemoval') === true;

				// 构建确认消息
				let message: string;
				if (editsToUndo === 1) {
					// 只撤销一个编辑
					if (entriesModifiedInRequestsToRemove.length === 1) {
						// 只修改了一个文件
						message = localize('chat.removeLast.confirmation.message2', "This will remove your last request and undo the edits made to {0}. Do you want to proceed?", basename(entriesModifiedInRequestsToRemove[0].modifiedURI));
					} else {
						// 修改了多个文件
						message = localize('chat.removeLast.confirmation.multipleEdits.message', "This will remove your last request and undo edits made to {0} files in your working set. Do you want to proceed?", entriesModifiedInRequestsToRemove.length);
					}
				} else {
					// 撤销多个编辑
					if (entriesModifiedInRequestsToRemove.length === 1) {
						message = localize('chat.remove.confirmation.message2', "This will remove all subsequent requests and undo edits made to {0}. Do you want to proceed?", basename(entriesModifiedInRequestsToRemove[0].modifiedURI));
					} else {
						message = localize('chat.remove.confirmation.multipleEdits.message', "This will remove all subsequent requests and undo edits made to {0} files in your working set. Do you want to proceed?", entriesModifiedInRequestsToRemove.length);
					}
				}

				// 显示确认对话框（如果需要）
				const confirmation = shouldPrompt
					? await dialogService.confirm({
						title: editsToUndo === 1
							? localize('chat.removeLast.confirmation.title', "Do you want to undo your last edit?")  // 撤销最后一个编辑
							: localize('chat.remove.confirmation.title', "Do you want to undo {0} edits?", editsToUndo),  // 撤销多个编辑
						message: message,
						primaryButton: localize('chat.remove.confirmation.primaryButton', "Yes"),  // 确认按钮
						checkbox: { label: localize('chat.remove.confirmation.checkbox', "Don't ask again"), checked: false },  // "不再询问"复选框
						type: 'info'
					})
					: { confirmed: true };  // 不需要确认时直接通过

				// ==================== 遥测事件类型定义 ====================
				// 编辑撤销事件数据结构
				type EditUndoEvent = {
					editRequestType: string;  // 编辑请求类型
					outcome: 'cancelled' | 'applied';  // 结果：取消/应用
					editsUndoCount: number;  // 撤销的编辑数量
				};

				// 遥测事件分类（用于数据分析）
				type EditUndoEventClassification = {
					owner: 'justschen';
					comment: 'Event used to gain insights into when there are pending changes to undo, and whether edited requests are applied or cancelled.';
					editRequestType: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Current entry point for editing a request.' };
					outcome: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Whether the edit was cancelled or applied.' };
					editsUndoCount: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Number of edits that would be undone.'; 'isMeasurement': true };
				};

				// 用户取消了操作
				if (!confirmation.confirmed) {
					// 记录取消遥测事件
					telemetryService.publicLog2<EditUndoEvent, EditUndoEventClassification>('chat.undoEditsConfirmation', {
						editRequestType: configurationService.getValue<string>('chat.editRequests'),
						outcome: 'cancelled',
						editsUndoCount: editsToUndo
					});
					return;
				} else if (editsToUndo > 0) {
					// 记录应用遥测事件
					telemetryService.publicLog2<EditUndoEvent, EditUndoEventClassification>('chat.undoEditsConfirmation', {
						editRequestType: configurationService.getValue<string>('chat.editRequests'),
						outcome: 'applied',
						editsUndoCount: editsToUndo
					});
				}

				// 如果用户勾选了"不再询问"，更新配置
				if (confirmation.checkboxChecked) {
					await configurationService.updateValue('chat.editing.confirmEditRequestRemoval', false);
				}

				// 恢复到删除请求之前的快照状态
				const snapshotRequestId = chatRequests[itemIndex].id;
				await session.restoreSnapshot(snapshotRequestId, undefined);
			}
		} else if (widget?.viewModel?.model.checkpoint) {
			// 如果有检查点，清除它
			widget.viewModel.model.setCheckpoint(undefined);
		}
		// 接受输入并发送
		widget?.acceptInput(context?.inputValue);
	}
}

// 请求未在进行中的条件
const whenNotInProgress = ChatContextKeys.requestInProgress.negate();

/**
 * 聊天提交操作
 * 用于发送聊天消息的主要操作，绑定到 Enter 键
 */
export class ChatSubmitAction extends SubmitAction {
	// 操作的唯一标识符
	static readonly ID = 'workbench.action.chat.submit';

	constructor() {
		// 菜单显示条件：当前模式为 Ask 模式
		const menuCondition = ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Ask);
		// 前置条件：输入框有文本且请求未在进行中
		const precondition = ContextKeyExpr.and(
			ChatContextKeys.inputHasText,
			whenNotInProgress,
		);

		super({
			id: ChatSubmitAction.ID,  // 操作 ID
			title: localize2('interactive.submit.label', "Send"),  // 标题："发送"
			f1: false,  // 不在命令面板中显示
			category: CHAT_CATEGORY,  // 分类
			icon: Codicon.send,  // 发送图标
			precondition,  // 前置条件
			toggled: {
				// 切换状态：当锁定到编码代理时
				condition: ChatContextKeys.lockedToCodingAgent,
				icon: Codicon.send,
				tooltip: localize('sendToAgent', "Send to Agent"),  // 提示："发送给代理"
			},
			keybinding: {
				// 快捷键绑定条件：在聊天输入框中且不在编辑会话 diff 中
				when: ContextKeyExpr.and(
					ChatContextKeys.inChatInput,
					ChatContextKeys.withinEditSessionDiff.negate(),
				),
				primary: KeyCode.Enter,  // 主键：Enter
				weight: KeybindingWeight.EditorContrib  // 权重
			},
			menu: [
				{
					// 聊天执行菜单
					id: MenuId.ChatExecute,
					order: 4,
					when: ContextKeyExpr.and(
						whenNotInProgress,
						menuCondition,
						ChatContextKeys.withinEditSessionDiff.negate(),
					),
					group: 'navigation',
					alt: {
						// 替代操作：发送到新聊天
						id: 'workbench.action.chat.sendToNewChat',
						title: localize2('chat.newChat.label', "Send to New Chat"),
						icon: Codicon.plus
					}
				}, {
					// 编辑器内联执行菜单
					id: MenuId.ChatEditorInlineExecute,
					group: 'navigation',
					order: 4,
					when: ContextKeyExpr.and(
						ContextKeyExpr.or(ctxHasEditorModification.negate(), ChatContextKeys.inputHasText),
						whenNotInProgress,
						ChatContextKeys.requestInProgress.negate(),
						menuCondition
					),
				}]
		});
	}
}

/**
 * 委派到编辑会话操作
 * 将内联聊天的输入发送到主编辑会话面板
 */
export class ChatDelegateToEditSessionAction extends Action2 {
	// 操作的唯一标识符
	static readonly ID = 'workbench.action.chat.delegateToEditSession';

	constructor() {
		super({
			id: ChatDelegateToEditSessionAction.ID,
			title: localize2('interactive.submit.panel.label', "Send to Edit Session"),  // 标题："发送到编辑会话"
			f1: false,  // 不在命令面板中显示
			category: CHAT_CATEGORY,  // 分类
			icon: Codicon.commentDiscussion,  // 讨论图标
			keybinding: {
				// 快捷键绑定条件：在聊天输入框中且在编辑会话 diff 中
				when: ContextKeyExpr.and(
					ChatContextKeys.inChatInput,
					ChatContextKeys.withinEditSessionDiff,
				),
				primary: KeyCode.Enter,  // 主键：Enter
				weight: KeybindingWeight.EditorContrib
			},
			menu: [
				{
					id: MenuId.ChatExecute,
					order: 4,
					when: ContextKeyExpr.and(
						whenNotInProgress,
						ChatContextKeys.withinEditSessionDiff,
					),
					group: 'navigation',
				}
			]
		});
	}

	/**
	 * 执行委派操作
	 * 将内联组件的输入转发到主会话组件
	 */
	override async run(accessor: ServicesAccessor, ...args: unknown[]): Promise<void> {
		const context = args[0] as IChatExecuteActionContext | undefined;
		const widgetService = accessor.get(IChatWidgetService);
		// 获取内联组件
		const inlineWidget = context?.widget ?? widgetService.lastFocusedWidget;
		const locationData = inlineWidget?.locationData;

		// 检查是否为编辑器内联位置且有委派会话资源
		if (inlineWidget && locationData?.type === ChatAgentLocation.EditorInline && locationData.delegateSessionResource) {
			// 获取目标会话组件
			const sessionWidget = widgetService.getWidgetBySessionResource(locationData.delegateSessionResource);

			if (sessionWidget) {
				// 显示目标会话组件
				await widgetService.reveal(sessionWidget);
				// 添加上下文（包含选中的代码范围）
				sessionWidget.attachmentModel.addContext({
					id: 'vscode.delegate.inline',
					kind: 'file',
					modelDescription: `User's chat context`,  // 用户的聊天上下文
					name: 'delegate-inline',
					value: { range: locationData.wholeRange, uri: locationData.document },
				});
				// 接受输入并发送
				sessionWidget.acceptInput(inlineWidget.getInput(), {
					noCommandDetection: true,  // 禁用命令检测
					enableImplicitContext: false,  // 禁用隐式上下文
				});

				// 清空内联组件的输入并关闭
				inlineWidget.setInput('');
				locationData.close();
			}
		}
	}
}

// 切换代理模式操作 ID
export const ToggleAgentModeActionId = 'workbench.action.chat.toggleAgentMode';

/**
 * 切换聊天模式的参数接口
 */
export interface IToggleChatModeArgs {
	modeId: ChatModeKind | string;  // 目标模式 ID
	sessionResource: URI | undefined;  // 会话资源 URI
}

// ==================== 模式切换遥测事件 ====================
// 模式切换事件分类（用于数据分析）
type ChatModeChangeClassification = {
	owner: 'digitarald';
	comment: 'Reporting when agent is switched between different modes';  // 报告代理在不同模式之间切换的时机
	fromMode?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The previous agent name' };  // 之前的模式
	mode?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'The new agent name' };  // 新模式
	requestCount?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Number of requests in the current chat session'; 'isMeasurement': true };  // 请求数量
	storage?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Source of the target mode (builtin, local, user, extension)' };  // 模式来源
	extensionId?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Extension ID if the target mode is from an extension' };  // 扩展 ID
	toolsCount?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Number of custom tools in the target mode'; 'isMeasurement': true };  // 工具数量
	handoffsCount?: { classification: 'SystemMetaData'; purpose: 'FeatureInsight'; comment: 'Number of handoffs in the target mode'; 'isMeasurement': true };  // 交接数量
};

// 模式切换事件数据结构
type ChatModeChangeEvent = {
	fromMode: string;  // 来源模式
	mode: string;  // 目标模式
	requestCount: number;  // 请求数量
	storage?: string;  // 存储来源
	extensionId?: string;  // 扩展 ID
	toolsCount?: number;  // 工具数量
	handoffsCount?: number;  // 交接数量
};

/**
 * 切换聊天模式操作
 * 在 Ask/Edit/Agent 等模式之间循环切换
 */
class ToggleChatModeAction extends Action2 {

	static readonly ID = ToggleAgentModeActionId;

	constructor() {
		super({
			id: ToggleChatModeAction.ID,
			title: localize2('interactive.toggleAgent.label', "Switch to Next Agent"),  // 标题："切换到下一个代理"
			f1: true,  // 在命令面板中显示
			category: CHAT_CATEGORY,
			precondition: ContextKeyExpr.and(
				ChatContextKeys.enabled,  // 聊天已启用
				ChatContextKeys.requestInProgress.negate())  // 请求未在进行中
		});
	}

	/**
	 * 执行模式切换
	 */
	async run(accessor: ServicesAccessor, ...args: unknown[]) {
		// 获取所需服务
		const commandService = accessor.get(ICommandService);  // 命令服务
		const configurationService = accessor.get(IConfigurationService);  // 配置服务
		const instaService = accessor.get(IInstantiationService);  // 实例化服务
		const modeService = accessor.get(IChatModeService);  // 模式服务
		const telemetryService = accessor.get(ITelemetryService);  // 遥测服务
		const chatWidgetService = accessor.get(IChatWidgetService);  // 聊天组件服务

		// 解析参数
		const arg = args.at(0) as IToggleChatModeArgs | undefined;
		let widget: IChatWidget | undefined;
		// 根据参数或上下文获取组件
		if (arg?.sessionResource) {
			widget = chatWidgetService.getWidgetBySessionResource(arg.sessionResource);
		} else {
			widget = getEditingSessionContext(accessor, args)?.chatWidget;
		}

		if (!widget) {
			return;
		}

		// 获取当前会话和请求数量
		const chatSession = widget.viewModel?.model;
		const requestCount = chatSession?.getRequests().length ?? 0;
		// 确定要切换到的模式
		const switchToMode = (arg && modeService.findModeById(arg.modeId)) ?? this.getNextMode(widget, requestCount, configurationService, modeService);

		// 检查是否已经是目标模式
		const currentMode = widget.input.currentModeObs.get();
		if (switchToMode.id === currentMode.id) {
			return;
		}

		// 执行模式切换检查（可能需要用户确认）
		const chatModeCheck = await instaService.invokeFunction(handleModeSwitch, widget.input.currentModeKind, switchToMode.kind, requestCount, widget.viewModel?.model);
		if (!chatModeCheck) {
			return;
		}

		// 发送模式切换遥测事件
		const storage = switchToMode.source?.storage ?? 'builtin';  // 模式来源
		const extensionId = switchToMode.source?.storage === 'extension' ? switchToMode.source.extensionId.value : undefined;  // 扩展 ID
		const toolsCount = switchToMode.customTools?.get()?.length ?? 0;  // 自定义工具数量
		const handoffsCount = switchToMode.handOffs?.get()?.length ?? 0;

		telemetryService.publicLog2<ChatModeChangeEvent, ChatModeChangeClassification>('chat.modeChange', {
			fromMode: currentMode.name.get(),
			mode: switchToMode.name.get(),
			requestCount: requestCount,
			storage,
			extensionId,
			toolsCount,
			handoffsCount
		});

		// 设置新的聊天模式
		widget.input.setChatMode(switchToMode.id);

		// 如果需要清除会话，创建新聊天
		if (chatModeCheck.needToClearSession) {
			await commandService.executeCommand(ACTION_ID_NEW_CHAT);
		}
	}

	/**
	 * 获取下一个可用模式
	 * 在所有可用模式之间循环
	 */
	private getNextMode(chatWidget: IChatWidget, requestCount: number, configurationService: IConfigurationService, modeService: IChatModeService): IChatMode {
		const modes = modeService.getModes();
		// 构建可用模式列表
		const flat = [
			// 内置模式（过滤掉不可用的 Edit 模式）
			...modes.builtin.filter(mode => {
				return mode.kind !== ChatModeKind.Edit || configurationService.getValue(ChatConfiguration.Edits2Enabled) || requestCount === 0;
			}),
			// 自定义模式
			...(modes.custom ?? []),
		];

		// 找到当前模式的索引
		const curModeIndex = flat.findIndex(mode => mode.id === chatWidget.input.currentModeObs.get().id);
		// 计算下一个模式的索引（循环）
		const newMode = flat[(curModeIndex + 1) % flat.length];
		return newMode;
	}
}

/**
 * 切换到下一个模型操作
 * 在可用的 AI 模型之间循环切换
 */
class SwitchToNextModelAction extends Action2 {
	static readonly ID = 'workbench.action.chat.switchToNextModel';

	constructor() {
		super({
			id: SwitchToNextModelAction.ID,
			title: localize2('interactive.switchToNextModel.label', "Switch to Next Model"),  // 标题："切换到下一个模型"
			category: CHAT_CATEGORY,
			f1: true,  // 在命令面板中显示
			precondition: ChatContextKeys.enabled,  // 前置条件：聊天已启用
		});
	}

	/**
	 * 执行切换到下一个模型
	 */
	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		const widgetService = accessor.get(IChatWidgetService);
		const widget = widgetService.lastFocusedWidget;
		widget?.input.switchToNextModel();  // 调用输入组件的切换模型方法
	}
}

// 打开模型选择器操作 ID
export const ChatOpenModelPickerActionId = 'workbench.action.chat.openModelPicker';

/**
 * 打开模型选择器操作
 * 显示 AI 模型选择下拉菜单
 */
class OpenModelPickerAction extends Action2 {
	static readonly ID = ChatOpenModelPickerActionId;

	constructor() {
		super({
			id: OpenModelPickerAction.ID,
			title: localize2('interactive.openModelPicker.label', "Open Model Picker"),  // 标题："打开模型选择器"
			category: CHAT_CATEGORY,
			f1: false,  // 不在命令面板中显示
			keybinding: {
				// 快捷键：Ctrl+Alt+.
				primary: KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.Period,
				weight: KeybindingWeight.WorkbenchContrib,
				when: ChatContextKeys.inChatInput  // 在聊天输入框中
			},
			precondition: ChatContextKeys.enabled,  // 前置条件：聊天已启用
			menu: {
				id: MenuId.ChatInput,
				order: 3,
				group: 'navigation',
				when:
					// 显示条件：未锁定到编码代理，且在特定位置
					ContextKeyExpr.and(
						ChatContextKeys.lockedToCodingAgent.negate(),
						ContextKeyExpr.or(
							ContextKeyExpr.equals(ChatContextKeys.location.key, ChatAgentLocation.Chat),  // 聊天面板
							ContextKeyExpr.equals(ChatContextKeys.location.key, ChatAgentLocation.EditorInline),  // 编辑器内联
							ContextKeyExpr.equals(ChatContextKeys.location.key, ChatAgentLocation.Notebook),  // 笔记本
							ContextKeyExpr.equals(ChatContextKeys.location.key, ChatAgentLocation.Terminal))  // 终端
					)
			}
		});
	}

	/**
	 * 执行打开模型选择器
	 */
	override async run(accessor: ServicesAccessor, ...args: unknown[]): Promise<void> {
		const widgetService = accessor.get(IChatWidgetService);
		const widget = widgetService.lastFocusedWidget;
		if (widget) {
			await widgetService.reveal(widget);  // 显示组件
			widget.input.openModelPicker();  // 打开模型选择器
		}
	}
}
/**
 * 打开模式选择器操作
 * 显示 Ask/Edit/Agent 模式选择下拉菜单
 */
export class OpenModePickerAction extends Action2 {
	static readonly ID = 'workbench.action.chat.openModePicker';

	constructor() {
		super({
			id: OpenModePickerAction.ID,
			title: localize2('interactive.openModePicker.label', "Open Agent Picker"),  // 标题："打开代理选择器"
			tooltip: localize('setChatMode', "Set Agent"),  // 提示："设置代理"
			category: CHAT_CATEGORY,
			f1: false,  // 不在命令面板中显示
			precondition: ChatContextKeys.enabled,  // 前置条件：聊天已启用
			keybinding: {
				// 快捷键绑定条件：在聊天输入框中且在聊天面板位置
				when: ContextKeyExpr.and(
					ChatContextKeys.inChatInput,
					ChatContextKeys.location.isEqualTo(ChatAgentLocation.Chat)),
				primary: KeyMod.CtrlCmd | KeyCode.Period,  // 快捷键：Ctrl+.
				weight: KeybindingWeight.EditorContrib
			},
			menu: [
				{
					id: MenuId.ChatInput,
					order: 1,
					// 显示条件：聊天已启用、在聊天面板、不在快速聊天中、未锁定到编码代理
					when: ContextKeyExpr.and(
						ChatContextKeys.enabled,
						ChatContextKeys.location.isEqualTo(ChatAgentLocation.Chat),
						ChatContextKeys.inQuickChat.negate(),
						ChatContextKeys.lockedToCodingAgent.negate()),
					group: 'navigation',
				},
			]
		});
	}

	/**
	 * 执行打开模式选择器
	 */
	override async run(accessor: ServicesAccessor, ...args: unknown[]): Promise<void> {
		const widgetService = accessor.get(IChatWidgetService);
		const widget = widgetService.lastFocusedWidget;
		if (widget) {
			widget.input.openModePicker();  // 打开模式选择器
		}
	}
}

/**
 * 聊天会话主选择器操作
 * 在锁定到编码代理时显示会话选择器
 */
export class ChatSessionPrimaryPickerAction extends Action2 {
	static readonly ID = 'workbench.action.chat.chatSessionPrimaryPicker';

	constructor() {
		super({
			id: ChatSessionPrimaryPickerAction.ID,
			title: localize2('interactive.openChatSessionPrimaryPicker.label', "Open Picker"),  // 标题："打开选择器"
			category: CHAT_CATEGORY,
			f1: false,  // 不在命令面板中显示
			precondition: ChatContextKeys.enabled,  // 前置条件：聊天已启用
			menu: {
				id: MenuId.ChatInput,
				order: 4,
				group: 'navigation',
				// 显示条件：锁定到编码代理且会话有可选模型
				when:
					ContextKeyExpr.and(
						ChatContextKeys.lockedToCodingAgent,
						ChatContextKeys.chatSessionHasModels
					)
			}
		});
	}

	/**
	 * 执行打开会话选择器
	 */
	override async run(accessor: ServicesAccessor, ...args: unknown[]): Promise<void> {
		const widgetService = accessor.get(IChatWidgetService);
		const widget = widgetService.lastFocusedWidget;
		if (widget) {
			widget.input.openChatSessionPicker();  // 打开会话选择器
		}
	}
}

// 更换聊天模型操作 ID
export const ChangeChatModelActionId = 'workbench.action.chat.changeModel';

/**
 * 更换聊天模型操作
 * 将所有聊天组件切换到指定的模型
 */
class ChangeChatModelAction extends Action2 {
	static readonly ID = ChangeChatModelActionId;

	constructor() {
		super({
			id: ChangeChatModelAction.ID,
			title: localize2('interactive.changeModel.label', "Change Model"),  // 标题："更换模型"
			category: CHAT_CATEGORY,
			f1: false,  // 不在命令面板中显示
			precondition: ChatContextKeys.enabled,  // 前置条件：聊天已启用
		});
	}

	/**
	 * 执行更换模型
	 * @param args 第一个参数为模型信息 (vendor, id, family)
	 */
	override run(accessor: ServicesAccessor, ...args: unknown[]): void {
		const modelInfo = args[0] as Pick<ILanguageModelChatMetadata, 'vendor' | 'id' | 'family'>;
		// 类型检查参数
		assertType(typeof modelInfo.vendor === 'string' && typeof modelInfo.id === 'string' && typeof modelInfo.family === 'string');
		const widgetService = accessor.get(IChatWidgetService);
		// 获取所有聊天组件并切换模型
		const widgets = widgetService.getAllWidgets();
		for (const widget of widgets) {
			widget.input.switchModel(modelInfo);
		}
	}
}

/**
 * 编辑会话提交操作
 * 用于 Edit/Agent 模式下发送聊天消息
 */
export class ChatEditingSessionSubmitAction extends SubmitAction {
	static readonly ID = 'workbench.action.edits.submit';

	constructor() {
		// 菜单显示条件：不是 Ask 模式（即 Edit 或 Agent 模式）
		const menuCondition = ChatContextKeys.chatModeKind.notEqualsTo(ChatModeKind.Ask);
		// 前置条件：输入框有文本且请求未在进行中
		const precondition = ContextKeyExpr.and(
			ChatContextKeys.inputHasText,
			whenNotInProgress
		);

		super({
			id: ChatEditingSessionSubmitAction.ID,
			title: localize2('edits.submit.label', "Send"),  // 标题："发送"
			f1: false,  // 不在命令面板中显示
			category: CHAT_CATEGORY,
			icon: Codicon.send,  // 发送图标
			precondition,
			menu: [
				{
					id: MenuId.ChatExecute,
					order: 4,
					when: ContextKeyExpr.and(
						ChatContextKeys.requestInProgress.negate(),
						menuCondition),
					group: 'navigation',
					alt: {
						// 替代操作：发送到新聊天
						id: 'workbench.action.chat.sendToNewChat',
						title: localize2('chat.newChat.label', "Send to New Chat"),
						icon: Codicon.plus
					}
				}]
		});
	}
}

/**
 * 不进行命令分发的提交操作
 * 发送消息时跳过命令检测（如 @命令、/命令）
 */
class SubmitWithoutDispatchingAction extends Action2 {
	static readonly ID = 'workbench.action.chat.submitWithoutDispatching';

	constructor() {
		// 前置条件：输入框有文本、请求未在进行中、Ask 模式
		const precondition = ContextKeyExpr.and(
			ChatContextKeys.inputHasText,
			whenNotInProgress,
			ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Ask),
		);

		super({
			id: SubmitWithoutDispatchingAction.ID,
			title: localize2('interactive.submitWithoutDispatch.label', "Send"),  // 标题："发送"
			f1: false,  // 不在命令面板中显示
			category: CHAT_CATEGORY,
			precondition,
			keybinding: {
				when: ChatContextKeys.inChatInput,  // 在聊天输入框中
				primary: KeyMod.Alt | KeyMod.Shift | KeyCode.Enter,  // 快捷键：Alt+Shift+Enter
				weight: KeybindingWeight.EditorContrib
			}
		});
	}

	/**
	 * 执行不进行命令分发的提交
	 */
	run(accessor: ServicesAccessor, ...args: unknown[]) {
		const context = args[0] as IChatExecuteActionContext | undefined;

		const widgetService = accessor.get(IChatWidgetService);
		const widget = context?.widget ?? widgetService.lastFocusedWidget;
		// 接受输入，禁用命令检测
		widget?.acceptInput(context?.inputValue, { noCommandDetection: true });
	}
}

/**
 * 带代码库上下文提交操作
 * 发送消息时自动添加 @codebase 变量
 */
export class ChatSubmitWithCodebaseAction extends Action2 {
	static readonly ID = 'workbench.action.chat.submitWithCodebase';

	constructor() {
		// 前置条件：输入框有文本且请求未在进行中
		const precondition = ContextKeyExpr.and(
			ChatContextKeys.inputHasText,
			whenNotInProgress,
		);

		super({
			id: ChatSubmitWithCodebaseAction.ID,
			title: localize2('actions.chat.submitWithCodebase', "Send with {0}", `${chatVariableLeader}codebase`),  // 标题："使用 @codebase 发送"
			precondition,
			keybinding: {
				when: ChatContextKeys.inChatInput,  // 在聊天输入框中
				primary: KeyMod.CtrlCmd | KeyCode.Enter,  // 快捷键：Ctrl+Enter
				weight: KeybindingWeight.EditorContrib
			},
		});
	}

	/**
	 * 执行带代码库上下文的提交
	 */
	run(accessor: ServicesAccessor, ...args: unknown[]) {
		const context = args[0] as IChatExecuteActionContext | undefined;

		const widgetService = accessor.get(IChatWidgetService);
		const widget = context?.widget ?? widgetService.lastFocusedWidget;
		if (!widget) {
			return;
		}

		// 获取代码库工具
		const languageModelToolsService = accessor.get(ILanguageModelToolsService);
		const codebaseTool = languageModelToolsService.getToolByName('codebase');
		if (!codebaseTool) {
			return;
		}

		// 添加代码库工具作为上下文
		widget.input.attachmentModel.addContext({
			id: codebaseTool.id,
			name: codebaseTool.displayName ?? '',
			fullName: codebaseTool.displayName ?? '',
			value: undefined,
			icon: ThemeIcon.isThemeIcon(codebaseTool.icon) ? codebaseTool.icon : undefined,
			kind: 'tool'
		});
		// 接受输入并发送
		widget.acceptInput();
	}
}

/**
 * 发送到新聊天操作
 * 清除当前会话并将输入发送到新的聊天会话
 */
class SendToNewChatAction extends Action2 {
	constructor() {
		const precondition = ChatContextKeys.inputHasText;  // 前置条件：输入框有文本

		super({
			id: 'workbench.action.chat.sendToNewChat',
			title: localize2('chat.newChat.label', "Send to New Chat"),  // 标题："发送到新聊天"
			precondition,
			category: CHAT_CATEGORY,
			f1: false,  // 不在命令面板中显示
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib,
				primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter,  // 快捷键：Ctrl+Shift+Enter
				when: ChatContextKeys.inChatInput,  // 在聊天输入框中
			}
		});
	}

	/**
	 * 执行发送到新聊天
	 */
	async run(accessor: ServicesAccessor, ...args: unknown[]) {
		const context = args[0] as IChatExecuteActionContext | undefined;

		const widgetService = accessor.get(IChatWidgetService);
		const dialogService = accessor.get(IDialogService);
		const chatService = accessor.get(IChatService);
		const widget = context?.widget ?? widgetService.lastFocusedWidget;
		if (!widget) {
			return;
		}

		// 保存清除前的输入内容
		const inputBeforeClear = widget.getInput();

		// 清除前取消正在进行的请求
		if (widget.viewModel) {
			chatService.cancelCurrentRequestForSession(widget.viewModel.sessionResource);
		}

		// 处理当前编辑会话（可能需要用户确认）
		if (widget.viewModel?.model) {
			if (!(await handleCurrentEditingSession(widget.viewModel.model, undefined, dialogService))) {
				return;
			}
		}

		// 清除会话并发送输入
		await widget.clear();
		widget.acceptInput(inputBeforeClear, { storeToHistory: true });
	}
}

// 取消聊天操作 ID
export const CancelChatActionId = 'workbench.action.chat.cancel';

/**
 * 取消聊天操作
 * 取消当前正在进行的 AI 请求
 */
export class CancelAction extends Action2 {
	static readonly ID = CancelChatActionId;

	constructor() {
		super({
			id: CancelAction.ID,
			title: localize2('interactive.cancel.label', "Cancel"),  // 标题："取消"
			f1: false,  // 不在命令面板中显示
			category: CHAT_CATEGORY,
			icon: Codicon.stopCircle,  // 停止图标
			menu: [{
				// 聊天执行菜单
				id: MenuId.ChatExecute,
				when: ContextKeyExpr.and(
					ChatContextKeys.requestInProgress,  // 请求正在进行中
					ChatContextKeys.remoteJobCreating.negate()  // 远程任务未在创建
				),
				order: 4,
				group: 'navigation',
			}, {
				// 编辑器内联执行菜单
				id: MenuId.ChatEditorInlineExecute,
				when: ContextKeyExpr.and(
					ChatContextKeys.requestInProgress,
					ChatContextKeys.remoteJobCreating.negate()
				),
				order: 4,
				group: 'navigation',
			},
			],
			keybinding: {
				weight: KeybindingWeight.WorkbenchContrib,
				primary: KeyMod.CtrlCmd | KeyCode.Escape,  // 快捷键：Ctrl+Esc
				win: { primary: KeyMod.Alt | KeyCode.Backspace },  // Windows: Alt+Backspace
			}
		});
	}

	/**
	 * 执行取消操作
	 */
	run(accessor: ServicesAccessor, ...args: unknown[]) {
		const context = args[0] as IChatExecuteActionContext | undefined;
		const widgetService = accessor.get(IChatWidgetService);
		const widget = context?.widget ?? widgetService.lastFocusedWidget;
		if (!widget) {
			return;
		}

		// 取消当前会话的请求
		const chatService = accessor.get(IChatService);
		if (widget.viewModel) {
			chatService.cancelCurrentRequestForSession(widget.viewModel.sessionResource);
		}
	}
}

// 取消聊天编辑操作 ID
export const CancelChatEditId = 'workbench.edit.chat.cancel';

/**
 * 取消编辑操作
 * 取消当前正在进行的消息编辑
 */
export class CancelEdit extends Action2 {
	static readonly ID = CancelChatEditId;

	constructor() {
		super({
			id: CancelEdit.ID,
			title: localize2('interactive.cancelEdit.label', "Cancel Edit"),  // 标题："取消编辑"
			f1: false,  // 不在命令面板中显示
			category: CHAT_CATEGORY,
			icon: Codicon.x,  // X 图标
			menu: [
				{
					// 聊天消息标题菜单
					id: MenuId.ChatMessageTitle,
					group: 'navigation',
					order: 1,
					// 显示条件：是请求、正在编辑、编辑模式为 input
					when: ContextKeyExpr.and(ChatContextKeys.isRequest, ChatContextKeys.currentlyEditing, ContextKeyExpr.equals(`config.${ChatConfiguration.EditRequests}`, 'input'))
				}
			],
			keybinding: {
				primary: KeyCode.Escape,  // 快捷键：Esc
				// 绑定条件：在聊天输入框中、无悬停、无选中、正在编辑
				when: ContextKeyExpr.and(ChatContextKeys.inChatInput,
					EditorContextKeys.hoverVisible.toNegated(),
					EditorContextKeys.hasNonEmptySelection.toNegated(),
					EditorContextKeys.hasMultipleSelections.toNegated(),
					ContextKeyExpr.or(ChatContextKeys.currentlyEditing, ChatContextKeys.currentlyEditingInput)),
				weight: KeybindingWeight.EditorContrib - 5
			}
		});
	}

	/**
	 * 执行取消编辑
	 */
	run(accessor: ServicesAccessor, ...args: unknown[]) {
		const context = args[0] as IChatExecuteActionContext | undefined;

		const widgetService = accessor.get(IChatWidgetService);
		const widget = context?.widget ?? widgetService.lastFocusedWidget;
		if (!widget) {
			return;
		}
		// 完成编辑（取消编辑状态）
		widget.finishedEditing();
	}
}

// ==================== 注册所有操作 ====================

/**
 * 注册所有聊天执行相关的 Action
 * 在 chat.contribution.ts 中被调用
 */
export function registerChatExecuteActions() {
	registerAction2(ChatSubmitAction);
	registerAction2(ChatDelegateToEditSessionAction);
	registerAction2(ChatEditingSessionSubmitAction);
	registerAction2(SubmitWithoutDispatchingAction);
	registerAction2(CancelAction);
	registerAction2(SendToNewChatAction);
	registerAction2(ChatSubmitWithCodebaseAction);
	registerAction2(ContinueChatInSessionAction);
	registerAction2(ToggleChatModeAction);
	registerAction2(SwitchToNextModelAction);
	registerAction2(OpenModelPickerAction);
	registerAction2(OpenModePickerAction);
	registerAction2(ChatSessionPrimaryPickerAction);
	registerAction2(ChangeChatModelAction);
	registerAction2(CancelEdit);
}
