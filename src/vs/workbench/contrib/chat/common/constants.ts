/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat模块 - 常量定义
 *
 * 本文件定义了Chat功能的所有常量：
 * 1. ChatConfiguration - 聊天相关的配置项键名
 * 2. ChatModeKind - 聊天模式枚举（Ask/Edit/Agent）
 * 3. ThinkingDisplayMode - 思考过程显示模式
 * 4. ChatAgentLocation - 聊天代理位置枚举
 * 5. 各种工具函数和上下文键
 */

import { Schemas } from '../../../../base/common/network.js';
import { IChatSessionsService } from './chatSessionsService.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { RawContextKey } from '../../../../platform/contextkey/common/contextkey.js';

/**
 * 聊天配置项枚举
 * 定义了所有与聊天功能相关的设置项键名
 * 这些键名对应用户设置中的chat.*配置
 */
export enum ChatConfiguration {
	/** Agent模式是否启用 */
	AgentEnabled = 'chat.agent.enabled',
	/** Edits2功能是否启用 */
	Edits2Enabled = 'chat.edits2.enabled',
	/** 扩展工具是否启用 */
	ExtensionToolsEnabled = 'chat.extensionTools.enabled',
	/** 编辑请求配置 */
	EditRequests = 'chat.editRequests',
	/** 全局自动批准工具调用 */
	GlobalAutoApprove = 'chat.tools.global.autoApprove',
	/** 自动批准编辑操作 */
	AutoApproveEdits = 'chat.tools.edits.autoApprove',
	/** 自动批准的URL列表 */
	AutoApprovedUrls = 'chat.tools.urls.autoApprove',
	/** 符合自动批准条件的工具 */
	EligibleForAutoApproval = 'chat.tools.eligibleForAutoApproval',
	/** 启用数学公式渲染 */
	EnableMath = 'chat.math.enabled',
	/** 启用检查点功能 */
	CheckpointsEnabled = 'chat.checkpoints.enabled',
	/** 思考过程显示风格 */
	ThinkingStyle = 'chat.agent.thinkingStyle',
	/** 思考过程是否生成标题 */
	ThinkingGenerateTitles = 'chat.agent.thinking.generateTitles',
	/** 显示待办事项小部件 */
	TodosShowWidget = 'chat.tools.todos.showWidget',
	/** 收到响应时通知窗口 */
	NotifyWindowOnResponseReceived = 'chat.notifyWindowOnResponseReceived',
	/** 启用聊天视图会话列表 */
	ChatViewSessionsEnabled = 'chat.viewSessions.enabled',
	/** 聊天视图会话列表方向 */
	ChatViewSessionsOrientation = 'chat.viewSessions.orientation',
	/** 启用聊天视图标题 */
	ChatViewTitleEnabled = 'chat.viewTitle.enabled',
	/** 启用聊天欢迎页面 */
	ChatViewWelcomeEnabled = 'chat.viewWelcome.enabled',
	/** 子代理工具中的自定义代理 */
	SubagentToolCustomAgents = 'chat.customAgentInSubagent.enabled',
	/** 显示代码块进度动画 */
	ShowCodeBlockProgressAnimation = 'chat.agent.codeBlockProgress',
	/** 恢复上次面板会话 */
	RestoreLastPanelSession = 'chat.restoreLastPanelSession',
	/** 委托后退出 */
	ExitAfterDelegation = 'chat.exitAfterDelegation',
	/** 暂停节流 */
	SuspendThrottling = 'chat.suspendThrottling',
}

/**
 * 聊天模式类型枚举
 * 定义了自定义代理的三种工作模式
 */
export enum ChatModeKind {
	/** 问答模式 - 只回答问题，不修改代码 */
	Ask = 'ask',
	/** 编辑模式 - 可以修改代码 */
	Edit = 'edit',
	/** 代理模式 - 完整的AI代理，可以执行多步骤任务 */
	Agent = 'agent'
}

/**
 * 验证聊天模式
 * @param mode 待验证的模式值
 * @returns 有效的ChatModeKind或undefined
 */
export function validateChatMode(mode: unknown): ChatModeKind | undefined {
	switch (mode) {
		case ChatModeKind.Ask:
		case ChatModeKind.Edit:
		case ChatModeKind.Agent:
			return mode as ChatModeKind;
		default:
			return undefined;
	}
}

/**
 * 类型守卫：检查是否为有效的聊天模式
 * @param mode 待检查的值
 * @returns 是否为ChatModeKind类型
 */
export function isChatMode(mode: unknown): mode is ChatModeKind {
	return !!validateChatMode(mode);
}

/**
 * 思考过程显示模式枚举
 * 控制AI思考过程在界面上的显示方式
 */
export enum ThinkingDisplayMode {
	/** 折叠状态 - 完全隐藏思考过程 */
	Collapsed = 'collapsed',
	/** 折叠预览 - 显示思考过程的摘要 */
	CollapsedPreview = 'collapsedPreview',
	/** 固定滚动 - 显示完整思考过程，支持滚动 */
	FixedScrolling = 'fixedScrolling',
}

/**
 * 折叠工具显示模式枚举
 * 控制工具调用在界面上的显示方式
 */
export enum CollapsedToolsDisplayMode {
	/** 关闭 - 不显示工具调用 */
	Off = 'off',
	/** 与思考一起 - 仅在显示思考过程时显示 */
	WithThinking = 'withThinking',
	/** 始终显示 */
	Always = 'always',
}

/**
 * 原始聊天参与者位置类型
 * 定义聊天可以出现的位置
 */
export type RawChatParticipantLocation = 'panel' | 'terminal' | 'notebook' | 'editing-session';

/**
 * 聊天代理位置枚举
 * 定义聊天代理可以运行的不同位置
 */
export enum ChatAgentLocation {
	/**
	 * 聊天面板位置
	 * 包括侧边栏、聊天编辑器或快速聊天
	 * 保持原有值以兼容存储的数据
	 */
	Chat = 'panel',
	/** 终端位置 - 在终端中的聊天 */
	Terminal = 'terminal',
	/** 笔记本位置 - 在Jupyter笔记本中的聊天 */
	Notebook = 'notebook',
	/**
	 * 编辑器内联位置
	 * 在文本编辑器中的内联聊天（Cmd+I）
	 */
	EditorInline = 'editor',
}

/**
 * ChatAgentLocation命名空间
 * 提供位置转换的工具函数
 */
export namespace ChatAgentLocation {
	/**
	 * 从原始字符串转换为ChatAgentLocation枚举
	 * @param value 原始位置字符串
	 * @returns 对应的ChatAgentLocation枚举值
	 */
	export function fromRaw(value: RawChatParticipantLocation | string): ChatAgentLocation {
		switch (value) {
			case 'panel': return ChatAgentLocation.Chat;
			case 'terminal': return ChatAgentLocation.Terminal;
			case 'notebook': return ChatAgentLocation.Notebook;
			case 'editor': return ChatAgentLocation.EditorInline;
		}
		return ChatAgentLocation.Chat;
	}
}

/**
 * 聊天功能中始终不支持的文件协议集合
 * 这些协议的文件不能作为聊天上下文使用
 */
const chatAlwaysUnsupportedFileSchemes = new Set([
	Schemas.vscodeChatEditor,        // 聊天编辑器协议
	Schemas.walkThrough,             // 演练/教程协议
	Schemas.vscodeLocalChatSession,  // 本地聊天会话协议
	Schemas.vscodeSettings,          // 设置协议
	Schemas.webviewPanel,            // Webview面板协议
	Schemas.vscodeUserData,          // 用户数据协议
	Schemas.extension,               // 扩展协议
	'ccreq',                         // 代码完成请求协议
	'openai-codex',                  // Codex会话自定义编辑器协议
]);

/**
 * 检查文件协议是否支持用于聊天
 * @param accessor 服务访问器
 * @param scheme 文件协议
 * @returns 是否支持该协议
 */
export function isSupportedChatFileScheme(accessor: ServicesAccessor, scheme: string): boolean {
	const chatService = accessor.get(IChatSessionsService);

	// 排除已知不支持的协议
	if (chatAlwaysUnsupportedFileSchemes.has(scheme)) {
		return false;
	}

	// 排除内容提供者使用的协议
	if (chatService.getContentProviderSchemes().includes(scheme)) {
		return false;
	}

	// 其他协议都支持
	return true;
}

/** 管理聊天命令ID */
export const MANAGE_CHAT_COMMAND_ID = 'workbench.action.chat.manage';
/** 聊天编辑器标题最大长度 */
export const ChatEditorTitleMaxLength = 30;

/** 终端输出预览最大行数 */
export const CHAT_TERMINAL_OUTPUT_MAX_PREVIEW_LINES = 1000;
/** 上下文键：是否在模型编辑器中 */
export const CONTEXT_MODELS_EDITOR = new RawContextKey<boolean>('inModelsEditor', false);
/** 上下文键：模型搜索是否获得焦点 */
export const CONTEXT_MODELS_SEARCH_FOCUS = new RawContextKey<boolean>('inModelsSearch', false);
