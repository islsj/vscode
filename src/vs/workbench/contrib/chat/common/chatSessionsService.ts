/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat会话服务模块
 *
 * 本文件定义了聊天会话管理的核心接口：
 * 1. IChatSessionsService - 会话服务主接口，管理所有聊天会话
 * 2. IChatSession - 单个聊天会话接口
 * 3. IChatSessionItem - 会话列表项接口
 * 4. 各种会话相关的数据结构和提供者接口
 *
 * 会话服务负责：
 * - 管理会话的生命周期（创建、存储、恢复）
 * - 提供会话列表给UI显示
 * - 管理会话选项（如模型选择、子代理等）
 * - 协调内容提供者
 */

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Event } from '../../../../base/common/event.js';
import { IMarkdownString } from '../../../../base/common/htmlContent.js';
import { IDisposable } from '../../../../base/common/lifecycle.js';
import { IObservable } from '../../../../base/common/observable.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IChatAgentAttachmentCapabilities, IChatAgentRequest } from './participants/chatAgents.js';
import { IChatEditingSession } from './editing/chatEditingService.js';
import { IChatModel, IChatRequestVariableData, ISerializableChatModelInputState } from './model/chatModel.js';
import { IChatProgress, IChatService } from './chatService/chatService.js';

/**
 * 聊天会话状态枚举
 * 表示会话当前的执行状态
 */
export const enum ChatSessionStatus {
	/** 失败 - 会话执行出错 */
	Failed = 0,
	/** 完成 - 会话正常结束 */
	Completed = 1,
	/** 进行中 - 会话正在执行 */
	InProgress = 2,
	/** 需要输入 - 等待用户输入 */
	NeedsInput = 3
}

/**
 * 会话命令贡献接口
 * 定义可以在会话中使用的斜杠命令
 */
export interface IChatSessionCommandContribution {
	/** 命令名称（不含斜杠） */
	name: string;
	/** 命令描述 */
	description: string;
	/** 可选的条件表达式，控制命令何时可用 */
	when?: string;
}

/**
 * 会话提供者选项项接口
 * 表示下拉选项中的单个可选项（如具体的模型）
 */
export interface IChatSessionProviderOptionItem {
	/** 选项唯一标识 */
	id: string;
	/** 选项显示名称 */
	name: string;
	/** 选项描述（可选） */
	description?: string;
	/** 是否锁定（不可更改） */
	locked?: boolean;
	/** 选项图标 */
	icon?: ThemeIcon;
}

/**
 * 会话提供者选项组接口
 * 表示一组相关的选项（如"模型"组包含多个模型选项）
 */
export interface IChatSessionProviderOptionGroup {
	/** 组唯一标识（如'models', 'subagents'） */
	id: string;
	/** 组显示名称 */
	name: string;
	/** 组描述（可选） */
	description?: string;
	/** 组内的选项列表 */
	items: IChatSessionProviderOptionItem[];
}

/**
 * 会话扩展点接口
 * 定义通过扩展注册的聊天会话类型
 */
export interface IChatSessionsExtensionPoint {
	/** 会话类型标识 */
	readonly type: string;
	/** 内部名称 */
	readonly name: string;
	/** 显示名称 */
	readonly displayName: string;
	/** 描述文本 */
	readonly description: string;
	/** 可选的显示条件 */
	readonly when?: string;
	/** 图标（可以是字符串路径或明暗主题对象） */
	readonly icon?: string | { light: string; dark: string };
	/** 排序权重 */
	readonly order?: number;
	/** 替代ID列表（用于兼容性） */
	readonly alternativeIds?: string[];
	/** 欢迎页面标题 */
	readonly welcomeTitle?: string;
	/** 欢迎消息 */
	readonly welcomeMessage?: string;
	/** 欢迎提示 */
	readonly welcomeTips?: string;
	/** 输入框占位符文本 */
	readonly inputPlaceholder?: string;
	/** 附件能力配置 */
	readonly capabilities?: IChatAgentAttachmentCapabilities;
	/** 支持的命令列表 */
	readonly commands?: IChatSessionCommandContribution[];
	/** 是否可以委托给其他代理 */
	readonly canDelegate?: boolean;
}

/**
 * 会话列表项接口
 * 表示在会话列表中显示的单个会话
 */
export interface IChatSessionItem {
	/** 会话资源URI */
	resource: URI;
	/** 会话标签/标题 */
	label: string;
	/** 图标路径 */
	iconPath?: ThemeIcon;
	/** 徽章文本 */
	badge?: string | IMarkdownString;
	/** 描述文本 */
	description?: string | IMarkdownString;
	/** 会话状态 */
	status?: ChatSessionStatus;
	/** 悬停提示 */
	tooltip?: string | IMarkdownString;
	/** 时间信息 */
	timing: {
		/** 开始时间戳 */
		startTime: number;
		/** 结束时间戳（可选） */
		endTime?: number;
	};
	/** 变更统计（文件数、新增行、删除行） */
	changes?: {
		files: number;
		insertions: number;
		deletions: number;
	} | readonly IChatSessionFileChange[];
	/** 是否已归档 */
	archived?: boolean;
}

/**
 * 会话文件变更接口
 * 表示单个文件的变更信息
 */
export interface IChatSessionFileChange {
	/** 修改后的文件URI */
	modifiedUri: URI;
	/** 原始文件URI（可选） */
	originalUri?: URI;
	/** 新增行数 */
	insertions: number;
	/** 删除行数 */
	deletions: number;
}

/**
 * 会话历史项类型
 * 可以是用户请求或AI响应
 */
export type IChatSessionHistoryItem = {
	/** 请求ID（可选） */
	id?: string;
	/** 类型：用户请求 */
	type: 'request';
	/** 用户输入的提示文本 */
	prompt: string;
	/** 处理请求的参与者ID */
	participant: string;
	/** 使用的命令（可选） */
	command?: string;
	/** 变量数据（可选） */
	variableData?: IChatRequestVariableData;
} | {
	/** 类型：AI响应 */
	type: 'response';
	/** 响应内容部分列表 */
	parts: IChatProgress[];
	/** 生成响应的参与者ID */
	participant: string;
};

/**
 * 本地代理聊天会话类型标识
 * 用于标识本地运行的AI代理会话
 */
export const localChatSessionType = 'local';

/**
 * 聊天会话接口
 * 表示一个完整的聊天会话实例
 */
export interface IChatSession extends IDisposable {
	/** 会话即将销毁时触发的事件 */
	readonly onWillDispose: Event<void>;

	/** 会话资源URI，唯一标识此会话 */
	readonly sessionResource: URI;

	/** 会话历史记录（请求和响应的列表） */
	readonly history: readonly IChatSessionHistoryItem[];

	/**
	 * 会话选项键值对
	 * 键对应选项组ID（如'models', 'subagents'）
	 * 值是选中的选项ID（字符串）或完整的选项对象（用于锁定状态）
	 */
	readonly options?: Record<string, string | IChatSessionProviderOptionItem>;

	/** 进度可观察对象（用于显示响应进度） */
	readonly progressObs?: IObservable<IChatProgress[]>;
	/** 完成状态可观察对象 */
	readonly isCompleteObs?: IObservable<boolean>;
	/** 中断活动响应的回调函数 */
	readonly interruptActiveResponseCallback?: () => Promise<boolean>;

	/**
	 * 从之前未命名的聊天会话转移过来的状态
	 * 在`onDidCommitChatSessionItem`中设置
	 */
	transferredState?: {
		/** 编辑会话 */
		editingSession: IChatEditingSession | undefined;
		/** 输入状态 */
		inputState: ISerializableChatModelInputState | undefined;
	};

	/**
	 * 请求处理函数
	 * @param request 聊天代理请求
	 * @param progress 进度回调函数
	 * @param history 历史记录
	 * @param token 取消令牌
	 */
	requestHandler?: (
		request: IChatAgentRequest,
		progress: (progress: IChatProgress[]) => void,
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		history: any[], // TODO: Nail down types
		token: CancellationToken
	) => Promise<void>;
}

/**
 * 会话列表项提供者接口
 * 为特定会话类型提供会话列表
 */
export interface IChatSessionItemProvider {
	/** 此提供者处理的会话类型 */
	readonly chatSessionType: string;
	/** 会话列表变更时触发的事件 */
	readonly onDidChangeChatSessionItems: Event<void>;
	/**
	 * 提供会话列表项
	 * @param token 取消令牌
	 * @returns 会话列表项数组
	 */
	provideChatSessionItems(token: CancellationToken): Promise<IChatSessionItem[]>;
}

/**
 * 会话内容提供者接口
 * 为特定URI协议提供会话内容
 */
export interface IChatSessionContentProvider {
	/**
	 * 提供会话内容
	 * @param sessionResource 会话资源URI
	 * @param token 取消令牌
	 * @returns 聊天会话实例
	 */
	provideChatSessionContent(sessionResource: URI, token: CancellationToken): Promise<IChatSession>;
}

/**
 * 会话选项变更回调类型
 * 当会话选项发生变化时调用
 */
export type SessionOptionsChangedCallback = (sessionResource: URI, updates: ReadonlyArray<{
	optionId: string;
	value: string | IChatSessionProviderOptionItem;
}>) => Promise<void>;

/**
 * 聊天会话服务主接口
 * 管理所有聊天会话的核心服务
 */
export interface IChatSessionsService {
	/** 服务品牌标识，用于依赖注入 */
	readonly _serviceBrand: undefined;

	// #region 会话列表项提供者支持
	/** 列表项提供者变更事件 */
	readonly onDidChangeItemsProviders: Event<IChatSessionItemProvider>;
	/** 会话列表项变更事件 */
	readonly onDidChangeSessionItems: Event<string>;
	/** 可用性变更事件 */
	readonly onDidChangeAvailability: Event<void>;
	/** 进行中状态变更事件 */
	readonly onDidChangeInProgress: Event<void>;

	/** 获取指定类型的会话贡献配置 */
	getChatSessionContribution(chatSessionType: string): IChatSessionsExtensionPoint | undefined;

	/** 注册会话列表项提供者 */
	registerChatSessionItemProvider(provider: IChatSessionItemProvider): IDisposable;
	/** 激活指定类型的会话列表项提供者 */
	activateChatSessionItemProvider(chatSessionType: string): Promise<IChatSessionItemProvider | undefined>;
	/** 获取所有会话列表项提供者 */
	getAllChatSessionItemProviders(): IChatSessionItemProvider[];

	/** 获取所有会话贡献配置 */
	getAllChatSessionContributions(): IChatSessionsExtensionPoint[];
	/** 获取指定会话类型的图标 */
	getIconForSessionType(chatSessionType: string): ThemeIcon | URI | undefined;
	/** 获取指定会话类型的欢迎标题 */
	getWelcomeTitleForSessionType(chatSessionType: string): string | undefined;
	/** 获取指定会话类型的欢迎消息 */
	getWelcomeMessageForSessionType(chatSessionType: string): string | undefined;
	/** 获取指定会话类型的输入占位符 */
	getInputPlaceholderForSessionType(chatSessionType: string): string | undefined;

	/**
	 * 获取按会话类型分组的所有会话列表项
	 * @param token 取消令牌
	 * @returns 分组后的会话列表
	 */
	getAllChatSessionItems(token: CancellationToken): Promise<Array<{ readonly chatSessionType: string; readonly items: IChatSessionItem[] }>>;

	/** 报告进行中的会话数量 */
	reportInProgress(chatSessionType: string, count: number): void;
	/** 获取所有进行中的会话统计 */
	getInProgress(): { displayName: string; count: number }[];

	/** 通知提供者会话列表项已变更 */
	notifySessionItemsChanged(chatSessionType: string): void;
	// #endregion

	// #region 内容提供者支持
	/** 内容提供者协议变更事件 */
	readonly onDidChangeContentProviderSchemes: Event<{ readonly added: string[]; readonly removed: string[] }>;

	/** 获取所有内容提供者支持的协议 */
	getContentProviderSchemes(): string[];

	/** 注册会话内容提供者 */
	registerChatSessionContentProvider(scheme: string, provider: IChatSessionContentProvider): IDisposable;
	/** 检查是否可以解析指定的会话 */
	canResolveChatSession(sessionResource: URI): Promise<boolean>;
	/** 获取或创建聊天会话 */
	getOrCreateChatSession(sessionResource: URI, token: CancellationToken): Promise<IChatSession>;

	/** 检查会话是否有任何选项 */
	hasAnySessionOptions(sessionResource: URI): boolean;
	/** 获取会话选项值 */
	getSessionOption(sessionResource: URI, optionId: string): string | IChatSessionProviderOptionItem | undefined;
	/** 设置会话选项值 */
	setSessionOption(sessionResource: URI, optionId: string, value: string | IChatSessionProviderOptionItem): boolean;

	/** 会话选项变更时触发的事件 */
	onDidChangeSessionOptions: Event<URI>;

	/** 获取指定会话类型的能力配置 */
	getCapabilitiesForSessionType(chatSessionType: string): IChatAgentAttachmentCapabilities | undefined;
	/** 选项组变更事件 */
	onDidChangeOptionGroups: Event<string>;

	/** 获取指定会话类型的选项组 */
	getOptionGroupsForSessionType(chatSessionType: string): IChatSessionProviderOptionGroup[] | undefined;
	/** 设置指定会话类型的选项组 */
	setOptionGroupsForSessionType(chatSessionType: string, handle: number, optionGroups?: IChatSessionProviderOptionGroup[]): void;
	/** 设置选项变更回调 */
	setOptionsChangeCallback(callback: SessionOptionsChangedCallback): void;
	/** 通知会话选项变更 */
	notifySessionOptionsChange(sessionResource: URI, updates: ReadonlyArray<{ optionId: string; value: string | IChatSessionProviderOptionItem }>): Promise<void>;

	/** 注册聊天模型变更监听器 */
	registerChatModelChangeListeners(chatService: IChatService, chatSessionType: string, onChange: () => void): IDisposable;
	/** 获取进行中会话的描述 */
	getInProgressSessionDescription(chatModel: IChatModel): string | undefined;
}

/**
 * 检查会话状态是否为进行中
 * @param state 会话状态
 * @returns 是否为进行中状态（InProgress或NeedsInput）
 */
export function isSessionInProgressStatus(state: ChatSessionStatus): boolean {
	return state === ChatSessionStatus.InProgress || state === ChatSessionStatus.NeedsInput;
}

/** 聊天会话服务的依赖注入标识符 */
export const IChatSessionsService = createDecorator<IChatSessionsService>('chatSessionsService');
