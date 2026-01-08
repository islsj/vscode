/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatAccessibilityHelp.ts - 聊天无障碍帮助模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件为聊天功能提供无障碍帮助内容。当用户按下无障碍帮助快捷键时，
 * 系统会显示一个帮助面板，列出所有可用的键盘操作和功能说明。
 *
 * 【核心概念】
 * 1. AccessibleView（无障碍视图）- VS Code 的无障碍内容展示系统
 * 2. AccessibleContentProvider - 提供无障碍内容的接口
 * 3. IAccessibleViewImplementation - 无障碍视图的实现接口
 *
 * 【支持的聊天类型】
 * - panelChat: 侧边栏/底部面板的聊天视图
 * - quickChat: 快速聊天（弹出式）
 * - inlineChat: 编辑器内联聊天
 * - editsView: 编辑模式视图
 * - agentView: 代理模式视图
 *
 * 【学习要点】
 * 1. 如何实现 VS Code 的无障碍帮助系统
 * 2. 如何根据不同上下文提供不同的帮助内容
 * 3. 如何动态获取快捷键标签
 * 4. ContextKeyExpr 的复杂组合用法
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// ICodeEditor 是代码编辑器的接口
// 用于与编辑器进行交互，如获取光标位置、执行命令等
import { ICodeEditor } from '../../../../../editor/browser/editorBrowser.js';

// ServicesAccessor 用于依赖注入，获取各种服务
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';

// AccessibleDiffViewerNext 是差异编辑器的无障碍命令
// 用于在帮助文本中引用它的快捷键
import { AccessibleDiffViewerNext } from '../../../../../editor/browser/widget/diffEditor/commands.js';

// localize 用于国际化文本
import { localize } from '../../../../../nls.js';

// 无障碍视图相关的核心类型
// AccessibleContentProvider: 提供无障碍内容的类
// AccessibleViewProviderId: 无障碍视图提供者的唯一标识
// AccessibleViewType: 无障碍视图的类型（Help 帮助类型 或 View 查看类型）
import { AccessibleContentProvider, AccessibleViewProviderId, AccessibleViewType } from '../../../../../platform/accessibility/browser/accessibleView.js';

// IAccessibleViewImplementation 是无障碍视图实现的接口
// 所有无障碍帮助提供者都需要实现这个接口
import { IAccessibleViewImplementation } from '../../../../../platform/accessibility/browser/accessibleViewRegistry.js';

// ContextKeyExpr 用于构建复杂的上下文条件表达式
// 可以组合 and、or、not 等逻辑运算
import { ContextKeyExpr } from '../../../../../platform/contextkey/common/contextkey.js';

// IKeybindingService 是快捷键服务的接口
// 用于查询快捷键绑定，获取快捷键的显示标签
import { IKeybindingService } from '../../../../../platform/keybinding/common/keybinding.js';

// AccessibilityVerbositySettingId 定义了无障碍详细程度的设置 ID
import { AccessibilityVerbositySettingId } from '../../../accessibility/browser/accessibilityConfiguration.js';

// INLINE_CHAT_ID 是内联聊天的贡献点 ID
import { INLINE_CHAT_ID } from '../../../inlineChat/common/inlineChat.js';

// TerminalContribCommandId 包含终端相关命令的 ID
import { TerminalContribCommandId } from '../../../terminal/terminalContribExports.js';

// 聊天相关的上下文键
import { ChatContextKeyExprs, ChatContextKeys } from '../../common/actions/chatContextKeys.js';

// 聊天相关的常量定义
// ChatAgentLocation: 聊天代理的位置（Chat、Notebook、Terminal 等）
// ChatConfiguration: 聊天配置项
// ChatModeKind: 聊天模式类型（Ask、Edit、Agent）
import { ChatAgentLocation, ChatConfiguration, ChatModeKind } from '../../common/constants.js';

// FocusAgentSessionsAction 是聚焦代理会话的操作
import { FocusAgentSessionsAction } from '../agentSessions/agentSessionsActions.js';

// IChatWidgetService 是聊天小部件服务的接口
import { IChatWidgetService } from '../chat.js';

// 聊天编辑相关的操作
import { ChatEditingShowChangesAction, ViewPreviousEditsAction } from '../chatEditing/chatEditingActions.js';

// ============================================================================
// 无障碍帮助提供者类 - Accessibility Help Provider Classes
// ============================================================================

/**
 * PanelChatAccessibilityHelp - 面板聊天的无障碍帮助
 *
 * 【功能说明】
 * 为侧边栏或底部面板中的聊天视图提供无障碍帮助内容。
 * 当用户在面板聊天中按下无障碍帮助快捷键时触发。
 *
 * 【IAccessibleViewImplementation 接口说明】
 * - priority: 优先级，数值越大优先级越高（当多个提供者匹配时）
 * - name: 提供者名称，用于标识和调试
 * - type: 视图类型（Help 表示帮助内容）
 * - when: 触发条件（ContextKeyExpr 表达式）
 * - getProvider(): 返回内容提供者
 */
export class PanelChatAccessibilityHelp implements IAccessibleViewImplementation {
	// priority: 优先级为 107，用于在多个无障碍帮助提供者中排序
	// 数值越大，优先级越高
	readonly priority = 107;

	// name: 提供者的唯一名称标识
	readonly name = 'panelChat';

	// type: 指定这是一个"帮助"类型的无障碍视图
	// Help 类型会显示帮助文本，View 类型会显示实际内容
	readonly type = AccessibleViewType.Help;

	// when: 定义何时显示这个帮助
	// 使用 ContextKeyExpr.and() 组合多个条件，所有条件都满足时才触发
	// - ChatContextKeys.location.isEqualTo(ChatAgentLocation.Chat): 在聊天位置
	// - ChatContextKeys.inQuickChat.negate(): 不在快速聊天中
	// - ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Ask): 在 Ask 模式
	// - ContextKeyExpr.or(...): 在聊天会话中、或聚焦在响应上、或聚焦在请求上
	readonly when = ContextKeyExpr.and(ChatContextKeys.location.isEqualTo(ChatAgentLocation.Chat), ChatContextKeys.inQuickChat.negate(), ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Ask), ContextKeyExpr.or(ChatContextKeys.inChatSession, ChatContextKeys.isResponse, ChatContextKeys.isRequest));

	/**
	 * getProvider() - 获取无障碍内容提供者
	 *
	 * @param accessor - 服务访问器，用于获取依赖
	 * @returns 返回 AccessibleContentProvider 实例
	 */
	getProvider(accessor: ServicesAccessor) {
		return getChatAccessibilityHelpProvider(accessor, undefined, 'panelChat');
	}
}

/**
 * QuickChatAccessibilityHelp - 快速聊天的无障碍帮助
 *
 * 【功能说明】
 * 为快速聊天弹窗（通过快捷键快速打开的临时聊天窗口）提供无障碍帮助。
 * 快速聊天是一个浮动的小窗口，用于快速提问，不需要打开完整的聊天面板。
 */
export class QuickChatAccessibilityHelp implements IAccessibleViewImplementation {
	// 优先级与面板聊天相同
	readonly priority = 107;

	readonly name = 'quickChat';

	readonly type = AccessibleViewType.Help;

	// 触发条件：在快速聊天中，且在聊天会话/响应/请求中
	readonly when = ContextKeyExpr.and(ChatContextKeys.inQuickChat, ContextKeyExpr.or(ChatContextKeys.inChatSession, ChatContextKeys.isResponse, ChatContextKeys.isRequest));

	getProvider(accessor: ServicesAccessor) {
		return getChatAccessibilityHelpProvider(accessor, undefined, 'quickChat');
	}
}

/**
 * EditsChatAccessibilityHelp - 编辑模式聊天的无障碍帮助
 *
 * 【功能说明】
 * 为编辑模式（Edit Mode）提供无障碍帮助。
 * 编辑模式是一种特殊的聊天模式，AI 会直接修改用户的代码文件。
 */
export class EditsChatAccessibilityHelp implements IAccessibleViewImplementation {
	// 优先级 119，高于普通聊天，因为编辑模式需要更高优先级
	readonly priority = 119;

	readonly name = 'editsView';

	readonly type = AccessibleViewType.Help;

	// 触发条件：在编辑模式中，且在聊天输入框中
	readonly when = ContextKeyExpr.and(ChatContextKeyExprs.inEditingMode, ChatContextKeys.inChatInput);

	getProvider(accessor: ServicesAccessor) {
		return getChatAccessibilityHelpProvider(accessor, undefined, 'editsView');
	}
}

/**
 * AgentChatAccessibilityHelp - 代理模式聊天的无障碍帮助
 *
 * 【功能说明】
 * 为代理模式（Agent Mode）提供无障碍帮助。
 * 代理模式是最强大的模式，AI 可以执行多步骤任务、运行命令、修改文件等。
 */
export class AgentChatAccessibilityHelp implements IAccessibleViewImplementation {
	// 优先级 120，是最高的，因为代理模式是最复杂的
	readonly priority = 120;

	readonly name = 'agentView';

	readonly type = AccessibleViewType.Help;

	// 触发条件：聊天模式为 Agent，且在聊天输入框中
	readonly when = ContextKeyExpr.and(ChatContextKeys.chatModeKind.isEqualTo(ChatModeKind.Agent), ChatContextKeys.inChatInput);

	getProvider(accessor: ServicesAccessor) {
		return getChatAccessibilityHelpProvider(accessor, undefined, 'agentView');
	}
}

// ============================================================================
// 帮助文本生成函数 - Help Text Generation Function
// ============================================================================

/**
 * getAccessibilityHelpText() - 生成无障碍帮助文本
 *
 * 【功能说明】
 * 根据聊天类型生成对应的无障碍帮助文本。
 * 这些文本会被屏幕阅读器朗读，帮助视障用户了解可用的操作。
 *
 * 【文本格式说明】
 * 文本中使用 <keybinding:命令ID> 占位符表示快捷键
 * 系统会自动将其替换为实际的快捷键标签
 *
 * @param type - 聊天类型：panelChat/inlineChat/agentView/quickChat/editsView
 * @param keybindingService - 快捷键服务，用于查询快捷键绑定
 * @returns 帮助文本字符串，多行内容用换行符分隔
 */
export function getAccessibilityHelpText(type: 'panelChat' | 'inlineChat' | 'agentView' | 'quickChat' | 'editsView' | 'agentView', keybindingService: IKeybindingService): string {
	// content 数组用于收集所有帮助文本行
	// 最后会用换行符连接成一个字符串
	const content = [];

	// ========== 面板聊天 / 快速聊天 / 代理模式的帮助内容 ==========
	if (type === 'panelChat' || type === 'quickChat' || type === 'agentView') {

		// ---------- 快速聊天特有的说明 ----------
		if (type === 'quickChat') {
			// 说明快速聊天视图的组成部分
			content.push(localize('chat.overview', 'The quick chat view is comprised of an input box and a request/response list. The input box is used to make requests and the list is used to display responses.'));
			// 说明快速聊天与面板聊天的区别
			content.push(localize('chat.differenceQuick', 'The quick chat view is a transient interface for making and viewing requests, while the panel chat view is a persistent interface that also supports navigating suggested follow-up questions.'));
		} else {
			// ---------- 面板聊天和代理模式的说明 ----------
			// 说明面板聊天的特点
			content.push(localize('chat.differencePanel', 'The chat view is a persistent interface that also supports navigating suggested follow-up questions, while the quick chat view is a transient interface for making and viewing requests.'));
			// 新建聊天会话的快捷键
			content.push(localize('workbench.action.chat.newChat', 'To create a new chat session, invoke the New Chat command{0}.', '<keybinding:workbench.action.chat.newChat>'));
			// 查看所有聊天会话的快捷键
			content.push(localize('workbench.action.chat.history', 'To view all chat sessions, invoke the Show Chats command{0}.', '<keybinding:workbench.action.chat.history>'));
			// 聚焦代理会话列表的快捷键
			content.push(localize('workbench.action.chat.focusAgentSessionsViewer', 'You can focus the agent sessions list by invoking the Focus Agent Sessions command{0}.', `<keybinding:${FocusAgentSessionsAction.id}>`));
		}

		// ---------- 通用聊天操作说明 ----------
		// 使用上下箭头浏览请求历史
		content.push(localize('chat.requestHistory', 'In the input box, use up and down arrows to navigate your request history. Edit input and use enter or the submit button to run a new request.'));
		// 删除附件的方法
		content.push(localize('chat.attachments.removal', 'To remove attached contexts, focus an attachment and press Delete or Backspace.'));
		// 在无障碍视图中查看最后的响应
		content.push(localize('chat.inspectResponse', 'In the input box, inspect the last response in the accessible view{0}.', '<keybinding:editor.action.accessibleView>'));
		// 聚焦聊天列表的快捷键
		content.push(localize('workbench.action.chat.focus', 'To focus the chat request and response list, invoke the Focus Chat command{0}. This will move focus to the most recent response, which you can then navigate using the up and down arrow keys.', getChatFocusKeybindingLabel(keybindingService, type, 'last')));
		// 返回上次聚焦的响应
		content.push(localize('workbench.action.chat.focusLastFocusedItem', 'To return to the last chat response you focused, invoke the Focus Last Focused Chat Response command{0}.', getChatFocusKeybindingLabel(keybindingService, type, 'lastFocused')));
		// 聚焦输入框的快捷键
		content.push(localize('workbench.action.chat.focusInput', 'To focus the input box for chat requests, invoke the Focus Chat Input command{0}.', getChatFocusKeybindingLabel(keybindingService, type, 'input')));
		// 进度更新的无障碍提示
		content.push(localize('chat.progressVerbosity', 'As the chat request is being processed, you will hear verbose progress updates if the request takes more than 4 seconds. This includes information like searched text for <search term> with X results, created file <file_name>, or read file <file path>. This can be disabled with accessibility.verboseChatProgressUpdates.'));
		// 响应朗读说明
		content.push(localize('chat.announcement', 'Chat responses will be announced as they come in. A response will indicate the number of code blocks, if any, and then the rest of the response.'));
		// 聚焦下一个代码块
		content.push(localize('workbench.action.chat.nextCodeBlock', 'To focus the next code block within a response, invoke the Chat: Next Code Block command{0}.', '<keybinding:workbench.action.chat.nextCodeBlock>'));
		// 导航到下一个用户提示
		content.push(localize('workbench.action.chat.nextUserPrompt', 'To navigate to the next user prompt in the conversation, invoke the Next User Prompt command{0}.', '<keybinding:workbench.action.chat.nextUserPrompt>'));
		// 导航到上一个用户提示
		content.push(localize('workbench.action.chat.previousUserPrompt', 'To navigate to the previous user prompt in the conversation, invoke the Previous User Prompt command{0}.', '<keybinding:workbench.action.chat.previousUserPrompt>'));
		// 聚焦待确认对话框
		content.push(localize('workbench.action.chat.announceConfirmation', 'To focus pending chat confirmation dialogs, invoke the Focus Chat Confirmation Status command{0}.', '<keybinding:workbench.action.chat.focusConfirmation>'));
		// 查看隐藏的聊天终端
		content.push(localize('chat.showHiddenTerminals', 'If there are any hidden chat terminals, you can view them by invoking the View Hidden Chat Terminals command{0}.', '<keybinding:workbench.action.terminal.chat.viewHiddenChatTerminals>'));
		// 聚焦最近的聊天终端
		content.push(localize('chat.focusMostRecentTerminal', 'To focus the last chat terminal that ran a tool, invoke the Focus Most Recent Chat Terminal command{0}.', `<keybinding:${TerminalContribCommandId.FocusMostRecentChatTerminal}>`));
		// 聚焦最近聊天终端的输出
		content.push(localize('chat.focusMostRecentTerminalOutput', 'To focus the output from the last chat terminal tool, invoke the Focus Most Recent Chat Terminal Output command{0}.', `<keybinding:${TerminalContribCommandId.FocusMostRecentChatTerminalOutput}>`));
	}

	// ========== 编辑模式 / 代理模式的帮助内容 ==========
	if (type === 'editsView' || type === 'agentView') {

		// ---------- 模式概述 ----------
		if (type === 'agentView') {
			// 代理模式的概述：可以跨文件编辑、运行终端命令等
			content.push(localize('chatAgent.overview', 'The chat agent view is used to apply edits across files in your workspace, enable running commands in the terminal, and more.'));
		} else {
			// 编辑模式的概述：用于跨文件应用编辑
			content.push(localize('chatEditing.overview', 'The chat editing view is used to apply edits across files.'));
		}

		// ---------- 界面组成说明 ----------
		// 说明界面由输入框和文件工作集组成
		content.push(localize('chatEditing.format', 'It is comprised of an input box and a file working set (Shift+Tab).'));
		// 说明编辑过程中会有进度指示
		content.push(localize('chatEditing.expectation', 'When a request is made, a progress indicator will play while the edits are being applied.'));
		// 说明编辑完成后会有声音提示
		content.push(localize('chatEditing.review', 'Once the edits are applied, a sound will play to indicate the document has been opened and is ready for review. The sound can be disabled with accessibility.signals.chatEditModifiedFile.'));

		// ---------- 编辑导航说明 ----------
		// 在编辑器中导航编辑的快捷键
		content.push(localize('chatEditing.sections', 'Navigate between edits in the editor with navigate previous{0} and next{1}', '<keybinding:chatEditor.action.navigatePrevious>', '<keybinding:chatEditor.action.navigateNext>'));
		// 接受、撤销、切换差异视图的快捷键
		content.push(localize('chatEditing.acceptHunk', 'In the editor, Keep{0}, Undo{1}, or Toggle the Diff{2} for the current Change.', '<keybinding:chatEditor.action.acceptHunk>', '<keybinding:chatEditor.action.undoHunk>', '<keybinding:chatEditor.action.toggleDiff>'));
		// 接受/撤销更改时的声音提示
		content.push(localize('chatEditing.undoKeepSounds', 'Sounds will play when a change is accepted or undone. The sounds can be disabled with accessibility.signals.editsKept and accessibility.signals.editsUndone.'));

		// ---------- 代理模式特有说明 ----------
		if (type === 'agentView') {
			// 需要用户操作时的提示说明
			content.push(localize('chatAgent.userActionRequired', 'An alert will indicate when user action is required. For example, if the agent wants to run something in the terminal, you will hear Action Required: Run Command in Terminal.'));
			// 执行操作的快捷键
			content.push(localize('chatAgent.runCommand', 'To take the action, use the accept tool command{0}.', '<keybinding:workbench.action.chat.acceptTool>'));
			// 自动批准工具操作的设置
			content.push(localize('chatAgent.autoApprove', 'To automatically approve tool actions without manual confirmation, set {0} to {1} in your settings.', ChatConfiguration.GlobalAutoApprove, 'true'));
			// 接受工具操作的快捷键
			content.push(localize('chatAgent.acceptTool', 'To accept a tool action, use the Accept Tool Confirmation command{0}.', '<keybinding:workbench.action.chat.acceptTool>'));
			// 自动打开编辑文件的设置说明
			content.push(localize('chatAgent.openEditedFilesSetting', 'By default, when edits are made to files, they will be opened. To change this behavior, set accessibility.openChatEditedFiles to false in your settings.'));
		}

		// ---------- 常用命令列表 ----------
		content.push(localize('chatEditing.helpfulCommands', 'Some helpful commands include:'));
		// 撤销编辑
		content.push(localize('workbench.action.chat.undoEdits', '- Undo Edits{0}.', '<keybinding:workbench.action.chat.undoEdits>'));
		// 附加文件
		content.push(localize('workbench.action.chat.editing.attachFiles', '- Attach Files{0}.', '<keybinding:workbench.action.chat.editing.attachFiles>'));
		// 从工作集移除文件
		content.push(localize('chatEditing.removeFileFromWorkingSet', '- Remove File from Working Set{0}.', '<keybinding:chatEditing.removeFileFromWorkingSet>'));
		// 接受/撤销文件编辑
		content.push(localize('chatEditing.acceptFile', '- Keep{0} and Undo File{1}.', '<keybinding:chatEditing.acceptFile>', '<keybinding:chatEditing.discardFile>'));
		// 保存所有文件
		content.push(localize('chatEditing.saveAllFiles', '- Save All Files{0}.', '<keybinding:chatEditing.saveAllFiles>'));
		// 接受所有编辑
		content.push(localize('chatEditing.acceptAllFiles', '- Keep All Edits{0}.', '<keybinding:chatEditing.acceptAllFiles>'));
		// 撤销所有编辑
		content.push(localize('chatEditing.discardAllFiles', '- Undo All Edits{0}.', '<keybinding:chatEditing.discardAllFiles>'));
		// 在差异编辑器中打开文件
		content.push(localize('chatEditing.openFileInDiff', '- Open File in Diff{0}.', '<keybinding:chatEditing.openFileInDiff>'));
		// 查看更改
		content.push(`- ${ChatEditingShowChangesAction.LABEL}<keybinding:chatEditing.viewChanges>`);
		// 查看之前的编辑
		content.push(`- ${ViewPreviousEditsAction.Label}<keybinding:chatEditing.viewPreviousEdits>`);
	}
	// ========== 内联聊天的帮助内容 ==========
	else {
		// 内联聊天概述：在代码编辑器中进行，会考虑当前选择
		content.push(localize('inlineChat.overview', "Inline chat occurs within a code editor and takes into account the current selection. It is useful for making changes to the current editor. For example, fixing diagnostics, documenting or refactoring code. Keep in mind that AI generated code may be incorrect."));
		// 如何激活内联聊天
		content.push(localize('inlineChat.access', "It can be activated via code actions or directly using the command: Inline Chat: Start Inline Chat{0}.", '<keybinding:inlineChat.start>'));
		// 浏览请求历史的快捷键
		content.push(localize('inlineChat.requestHistory', 'In the input box, use Show Previous{0} and Show Next{1} to navigate your request history. Edit input and use enter or the submit button to run a new request.', '<keybinding:history.showPrevious>', '<keybinding:history.showNext>'));
		// 在无障碍视图中查看响应
		content.push(localize('inlineChat.inspectResponse', 'In the input box, inspect the response in the accessible view{0}.', '<keybinding:editor.action.accessibleView>'));
		// 斜杠命令说明
		content.push(localize('inlineChat.contextActions', "Context menu actions may run a request prefixed with a /. Type / to discover such ready-made commands."));
		// 修复操作说明
		content.push(localize('inlineChat.fix', "If a fix action is invoked, a response will indicate the problem with the current code. A diff editor will be rendered and can be reached by tabbing."));
		// 差异编辑器导航说明
		content.push(localize('inlineChat.diff', "Once in the diff editor, enter review mode with{0}. Use up and down arrows to navigate lines with the proposed changes.", AccessibleDiffViewerNext.id));
		// 工具栏导航说明
		content.push(localize('inlineChat.toolbar', "Use tab to reach conditional parts like commands, status, message responses and more."));
	}

	// ========== 通用的无障碍信号设置说明 ==========
	// 说明可以通过设置更改无障碍信号
	content.push(localize('chat.signals', "Accessibility Signals can be changed via settings with a prefix of signals.chat. By default, if a request takes more than 4 seconds, you will hear a sound indicating that progress is still occurring."));

	// 将所有帮助文本用换行符连接成一个字符串返回
	return content.join('\n');
}

// ============================================================================
// 内容提供者工厂函数 - Content Provider Factory Function
// ============================================================================

/**
 * getChatAccessibilityHelpProvider() - 获取聊天无障碍帮助内容提供者
 *
 * 【功能说明】
 * 创建并返回一个 AccessibleContentProvider 实例，
 * 该实例负责提供无障碍帮助内容和管理焦点恢复。
 *
 * 【工作流程】
 * 1. 获取聊天小部件服务和快捷键服务
 * 2. 获取输入编辑器和 DOM 节点
 * 3. 缓存当前光标位置（用于关闭帮助后恢复）
 * 4. 生成帮助文本
 * 5. 创建并返回内容提供者
 *
 * @param accessor - 服务访问器
 * @param editor - 代码编辑器实例（内联聊天时使用）
 * @param type - 聊天类型
 * @returns AccessibleContentProvider 实例，如果无法创建则返回 undefined
 */
export function getChatAccessibilityHelpProvider(accessor: ServicesAccessor, editor: ICodeEditor | undefined, type: 'panelChat' | 'inlineChat' | 'quickChat' | 'editsView' | 'agentView'): AccessibleContentProvider | undefined {
	// 获取聊天小部件服务，用于访问聊天 UI
	const widgetService = accessor.get(IChatWidgetService);
	// 获取快捷键服务，用于查询快捷键绑定
	const keybindingService = accessor.get(IKeybindingService);
	// 获取最后聚焦的聊天小部件的输入编辑器
	const inputEditor: ICodeEditor | undefined = widgetService.lastFocusedWidget?.inputEditor;

	// 如果没有输入编辑器，无法提供帮助
	if (!inputEditor) {
		return;
	}

	// 获取编辑器的 DOM 节点
	const domNode = inputEditor.getDomNode() ?? undefined;
	if (!domNode) {
		return;
	}

	// 缓存当前光标位置
	// 当用户关闭帮助面板时，会恢复到这个位置
	const cachedPosition = inputEditor.getPosition();

	// 获取支持的操作（这个调用似乎是为了触发某些初始化）
	inputEditor.getSupportedActions();

	// 生成帮助文本
	const helpText = getAccessibilityHelpText(type, keybindingService);

	// 创建并返回 AccessibleContentProvider
	// AccessibleContentProvider 是 VS Code 无障碍系统的核心类
	return new AccessibleContentProvider(
		// 第一个参数：提供者 ID
		// 根据聊天类型选择对应的 ID
		type === 'panelChat' ? AccessibleViewProviderId.PanelChat : type === 'inlineChat' ? AccessibleViewProviderId.InlineChat : type === 'agentView' ? AccessibleViewProviderId.AgentChat : AccessibleViewProviderId.QuickChat,

		// 第二个参数：视图选项
		// type: Help 表示这是帮助内容
		{ type: AccessibleViewType.Help },

		// 第三个参数：内容提供函数
		// 返回要显示的帮助文本
		() => helpText,

		// 第四个参数：关闭时的回调函数
		// 当用户关闭无障碍帮助面板时调用
		// 用于恢复焦点到之前的位置
		() => {
			if (type === 'quickChat' || type === 'editsView' || type === 'agentView' || type === 'panelChat') {
				// 恢复光标位置
				if (cachedPosition) {
					inputEditor.setPosition(cachedPosition);
				}
				// 将焦点返回到输入编辑器
				inputEditor.focus();

			} else if (type === 'inlineChat') {
				// 对于内联聊天，需要特殊处理
				// 通过获取编辑器的内联聊天贡献来恢复焦点
				// TODO@jrieken find a better way for this
				const ctrl = <{ focus(): void } | undefined>editor?.getContribution(INLINE_CHAT_ID);
				ctrl?.focus();

			}
		},

		// 第五个参数：详细程度设置 ID
		// 用于控制是否显示详细的无障碍提示
		type === 'inlineChat' ? AccessibilityVerbositySettingId.InlineChat : AccessibilityVerbositySettingId.Chat,
	);
}

// ============================================================================
// 快捷键标签获取函数 - Keybinding Label Getter Function
// ============================================================================

/**
 * getChatFocusKeybindingLabel() - 获取聊天聚焦操作的快捷键标签
 *
 * 【功能说明】
 * 根据聊天类型和聚焦目标，获取对应操作的快捷键显示标签。
 *
 * 【设计原因】
 * 当我们调用无障碍视图时，某些操作的 when 条件可能不满足，
 * 导致无法通过常规方式获取快捷键。
 * 因此需要手动查询并筛选正确的快捷键。
 *
 * 【快捷键设计】
 * - 面板聊天/代理模式：向上箭头聚焦列表，向下箭头聚焦输入
 * - 快速聊天：相反，向下箭头聚焦列表，向上箭头聚焦输入
 *
 * @param keybindingService - 快捷键服务
 * @param type - 聊天类型
 * @param focus - 聚焦目标：'lastFocused'（上次聚焦项）、'last'（最后一项）、'input'（输入框）
 * @returns 快捷键标签字符串，格式为 " (快捷键)"
 */
function getChatFocusKeybindingLabel(keybindingService: IKeybindingService, type: 'agentView' | 'panelChat' | 'inlineChat' | 'quickChat', focus?: 'lastFocused' | 'last' | 'input'): string | undefined {
	// 声明快捷键绑定数组
	let kbs;

	// 默认的回退文本（当没有绑定快捷键时显示）
	const fallback = ' (unassigned keybinding)';

	// 根据聚焦目标查询对应的命令快捷键
	if (focus === 'input') {
		// 聚焦输入框的快捷键
		kbs = keybindingService.lookupKeybindings('workbench.action.chat.focusInput');
	} else if (focus === 'lastFocused') {
		// 聚焦上次聚焦项的快捷键
		kbs = keybindingService.lookupKeybindings('workbench.chat.action.focusLastFocused');
	} else {
		// 聚焦聊天列表的快捷键
		kbs = keybindingService.lookupKeybindings('chat.action.focus');
	}

	// 如果没有找到快捷键绑定，返回回退文本
	if (!kbs?.length) {
		return fallback;
	}

	// 根据聊天类型筛选正确的快捷键
	let kb;
	if (type === 'agentView' || type === 'panelChat') {
		// 面板聊天和代理模式的快捷键逻辑
		if (focus !== 'input') {
			// 聚焦列表：使用包含 UpArrow 的快捷键
			kb = kbs.find(kb => kb.getAriaLabel()?.includes('UpArrow'))?.getAriaLabel();
		} else {
			// 聚焦输入：使用包含 DownArrow 的快捷键
			kb = kbs.find(kb => kb.getAriaLabel()?.includes('DownArrow'))?.getAriaLabel();
		}
	} else {
		// 快速聊天的快捷键逻辑（与面板聊天相反）
		if (focus !== 'input') {
			// 聚焦列表：使用包含 DownArrow 的快捷键
			kb = kbs.find(kb => kb.getAriaLabel()?.includes('DownArrow'))?.getAriaLabel();
		} else {
			// 聚焦输入：使用包含 UpArrow 的快捷键
			kb = kbs.find(kb => kb.getAriaLabel()?.includes('UpArrow'))?.getAriaLabel();
		}
	}

	// 返回格式化的快捷键标签，或回退文本
	return !!kb ? ` (${kb})` : fallback;
}
