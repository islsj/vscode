/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 语言模型服务模块
 *
 * 本文件定义了与AI语言模型交互的核心接口和服务：
 * 1. 聊天消息相关接口（IChatMessage、IChatMessagePart等）
 * 2. 响应相关接口（IChatResponsePart、ILanguageModelChatResponse等）
 * 3. 语言模型元数据（ILanguageModelChatMetadata）
 * 4. 语言模型服务（ILanguageModelsService）
 * 5. LanguageModelsService实现类
 *
 * 该服务是连接VS Code与各种AI模型提供商（如OpenAI、Claude等）的桥梁
 */

import { SequencerByKey } from '../../../../base/common/async.js';
import { VSBuffer } from '../../../../base/common/buffer.js';
import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Iterable } from '../../../../base/common/iterator.js';
import { IJSONSchema, TypeFromJsonSchema } from '../../../../base/common/jsonSchema.js';
import { DisposableStore, IDisposable, toDisposable } from '../../../../base/common/lifecycle.js';
import { isFalsyOrWhitespace } from '../../../../base/common/strings.js';
import { ThemeIcon } from '../../../../base/common/themables.js';
import { URI } from '../../../../base/common/uri.js';
import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { ContextKeyExpr, IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ChatEntitlement, IChatEntitlementService } from '../../../services/chat/common/chatEntitlementService.js';
import { IExtensionService } from '../../../services/extensions/common/extensions.js';
import { ExtensionsRegistry } from '../../../services/extensions/common/extensionsRegistry.js';
import { ChatContextKeys } from './actions/chatContextKeys.js';

/**
 * 聊天消息角色枚举
 * 定义消息的发送者类型
 */
export const enum ChatMessageRole {
	/** 系统消息 - 用于设置AI行为的指令 */
	System,
	/** 用户消息 - 用户发送的内容 */
	User,
	/** 助手消息 - AI回复的内容 */
	Assistant,
}

/**
 * 语言模型消息部分的受众枚举
 * 控制消息部分对谁可见
 */
export enum LanguageModelPartAudience {
	/** 仅对AI助手可见 */
	Assistant = 0,
	/** 仅对用户可见 */
	User = 1,
	/** 仅对扩展可见 */
	Extension = 2,
}

/**
 * 聊天消息文本部分接口
 * 表示纯文本内容
 */
export interface IChatMessageTextPart {
	type: 'text';
	/** 文本内容 */
	value: string;
	/** 受众列表（可选） */
	audience?: LanguageModelPartAudience[];
}

/**
 * 聊天消息图片部分接口
 * 表示图片内容（用于多模态模型）
 */
export interface IChatMessageImagePart {
	type: 'image_url';
	/** 图片数据 */
	value: IChatImageURLPart;
}

/**
 * 聊天消息思考部分接口
 * 表示AI的思考过程（用于显示推理过程）
 */
export interface IChatMessageThinkingPart {
	type: 'thinking';
	/** 思考内容 */
	value: string | string[];
	/** 思考块ID */
	id?: string;
	/** 元数据 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	metadata?: { readonly [key: string]: any };
}

/**
 * 聊天消息数据部分接口
 * 表示二进制数据内容
 */
export interface IChatMessageDataPart {
	type: 'data';
	/** MIME类型 */
	mimeType: string;
	/** 二进制数据 */
	data: VSBuffer;
	/** 受众列表（可选） */
	audience?: LanguageModelPartAudience[];
}

/**
 * 聊天图片URL部分接口
 * 包含图片的MIME类型和二进制数据
 */
export interface IChatImageURLPart {
	/**
	 * 图片的MIME类型（如"image/png"、"image/jpeg"）
	 */
	mimeType: ChatImageMimeType;

	/**
	 * 图片的原始二进制数据，编码为Uint8Array
	 * 注意：不要使用base64编码。最大图片大小为5MB
	 */
	data: VSBuffer;
}

/**
 * 支持的图片MIME类型枚举
 */
export enum ChatImageMimeType {
	PNG = 'image/png',
	JPEG = 'image/jpeg',
	GIF = 'image/gif',
	WEBP = 'image/webp',
	BMP = 'image/bmp',
}

/**
 * 图片细节级别枚举
 * 控制图片处理的精度
 */
export enum ImageDetailLevel {
	/** 低精度 - 处理速度快，消耗token少 */
	Low = 'low',
	/** 高精度 - 处理更精细，消耗token多 */
	High = 'high'
}


/**
 * 聊天消息工具结果部分接口
 * 表示工具调用的返回结果
 */
export interface IChatMessageToolResultPart {
	type: 'tool_result';
	/** 关联的工具调用ID */
	toolCallId: string;
	/** 工具返回的内容 */
	value: (IChatResponseTextPart | IChatResponsePromptTsxPart | IChatResponseDataPart)[];
	/** 是否为错误结果 */
	isError?: boolean;
}

/**
 * 聊天消息部分联合类型
 * 包含所有可能的消息部分类型
 */
export type IChatMessagePart = IChatMessageTextPart | IChatMessageToolResultPart | IChatResponseToolUsePart | IChatMessageImagePart | IChatMessageDataPart | IChatMessageThinkingPart;

/**
 * 聊天消息接口
 * 表示发送给语言模型的单条消息
 */
export interface IChatMessage {
	/** 消息发送者名称（可选） */
	readonly name?: string | undefined;
	/** 消息角色（System/User/Assistant） */
	readonly role: ChatMessageRole;
	/** 消息内容部分列表 */
	readonly content: IChatMessagePart[];
}

/**
 * 聊天响应文本部分接口
 */
export interface IChatResponseTextPart {
	type: 'text';
	/** 文本内容 */
	value: string;
	/** 受众列表 */
	audience?: LanguageModelPartAudience[];
}

/**
 * 聊天响应PromptTSX部分接口
 * 用于结构化的提示模板
 */
export interface IChatResponsePromptTsxPart {
	type: 'prompt_tsx';
	value: unknown;
}

/**
 * 聊天响应数据部分接口
 */
export interface IChatResponseDataPart {
	type: 'data';
	/** MIME类型 */
	mimeType: string;
	/** 二进制数据 */
	data: VSBuffer;
	/** 受众列表 */
	audience?: LanguageModelPartAudience[];
}

/**
 * 聊天响应工具使用部分接口
 * 表示AI请求调用某个工具
 */
export interface IChatResponseToolUsePart {
	type: 'tool_use';
	/** 工具名称 */
	name: string;
	/** 工具调用ID */
	toolCallId: string;
	/** 工具参数 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	parameters: any;
}

/**
 * 聊天响应思考部分接口
 * 表示AI的推理过程
 */
export interface IChatResponseThinkingPart {
	type: 'thinking';
	/** 思考内容 */
	value: string | string[];
	/** 思考块ID */
	id?: string;
	/** 元数据 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	metadata?: { readonly [key: string]: any };
}

/**
 * 聊天响应Pull Request部分接口
 * 表示创建的PR信息
 */
export interface IChatResponsePullRequestPart {
	type: 'pullRequest';
	/** PR的URI */
	uri: URI;
	/** PR标题 */
	title: string;
	/** PR描述 */
	description: string;
	/** PR作者 */
	author: string;
	/** 链接标签 */
	linkTag: string;
}

/**
 * 聊天响应部分联合类型
 */
export type IChatResponsePart = IChatResponseTextPart | IChatResponseToolUsePart | IChatResponseDataPart | IChatResponseThinkingPart;

/**
 * 扩展的聊天响应部分类型
 */
export type IExtendedChatResponsePart = IChatResponsePullRequestPart;

/**
 * 语言模型聊天元数据接口
 * 描述一个AI语言模型的完整信息
 */
export interface ILanguageModelChatMetadata {
	/** 提供此模型的扩展标识符 */
	readonly extension: ExtensionIdentifier;

	/** 模型显示名称 */
	readonly name: string;
	/** 模型唯一标识符 */
	readonly id: string;
	/** 模型供应商（如openai、anthropic等） */
	readonly vendor: string;
	/** 模型版本 */
	readonly version: string;
	/** 悬停提示文本 */
	readonly tooltip?: string;
	/** 详细描述 */
	readonly detail?: string;
	/** 模型系列（如gpt-4、claude-3等） */
	readonly family: string;
	/** 最大输入token数 */
	readonly maxInputTokens: number;
	/** 最大输出token数 */
	readonly maxOutputTokens: number;

	/** 是否为默认模型 */
	readonly isDefault?: boolean;
	/** 是否允许用户在模型选择器中选择 */
	readonly isUserSelectable?: boolean;
	/** 状态图标 */
	readonly statusIcon?: ThemeIcon;
	/** 模型选择器分类 */
	readonly modelPickerCategory: { label: string; order: number } | undefined;
	/** 认证信息 */
	readonly auth?: {
		/** 提供者标签 */
		readonly providerLabel: string;
		/** 账户标签 */
		readonly accountLabel?: string;
	};
	/** 模型能力配置 */
	readonly capabilities?: {
		/** 是否支持视觉/图像理解 */
		readonly vision?: boolean;
		/** 是否支持工具调用 */
		readonly toolCalling?: boolean;
		/** 是否支持代理模式 */
		readonly agentMode?: boolean;
		/** 支持的编辑工具列表 */
		readonly editTools?: ReadonlyArray<string>;
	};
}

/**
 * ILanguageModelChatMetadata命名空间
 * 提供模型元数据的工具函数
 */
export namespace ILanguageModelChatMetadata {
	/**
	 * 检查模型是否适合代理模式
	 * 需要支持工具调用且未禁用代理模式
	 */
	export function suitableForAgentMode(metadata: ILanguageModelChatMetadata): boolean {
		const supportsToolsAgent = typeof metadata.capabilities?.agentMode === 'undefined' || metadata.capabilities.agentMode;
		return supportsToolsAgent && !!metadata.capabilities?.toolCalling;
	}

	/**
	 * 获取模型的完整限定名称
	 * 格式: "模型名 (供应商)"
	 */
	export function asQualifiedName(metadata: ILanguageModelChatMetadata): string {
		return `${metadata.name} (${metadata.vendor})`;
	}

	/**
	 * 检查名称是否匹配模型
	 * Claude模型特殊处理：只需匹配模型名
	 */
	export function matchesQualifiedName(name: string, metadata: ILanguageModelChatMetadata): boolean {
		if (metadata.vendor === 'claude' && name === metadata.name) {
			return true;
		}
		return name === asQualifiedName(metadata);
	}
}

/**
 * 语言模型聊天响应接口
 * 包含流式输出和最终结果
 */
export interface ILanguageModelChatResponse {
	/** 响应流，异步迭代器 */
	stream: AsyncIterable<IChatResponsePart | IChatResponsePart[]>;
	/** 最终结果Promise */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	result: Promise<any>;
}

/**
 * 语言模型聊天提供者接口
 * 由扩展实现，提供语言模型的访问能力
 */
export interface ILanguageModelChatProvider {
	/** 模型变更事件 */
	readonly onDidChange: Event<void>;
	/** 获取模型信息列表 */
	provideLanguageModelChatInfo(options: { silent: boolean }, token: CancellationToken): Promise<ILanguageModelChatMetadataAndIdentifier[]>;
	/** 发送聊天请求 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	sendChatRequest(modelId: string, messages: IChatMessage[], from: ExtensionIdentifier, options: { [name: string]: any }, token: CancellationToken): Promise<ILanguageModelChatResponse>;
	/** 计算token数量 */
	provideTokenCount(modelId: string, message: string | IChatMessage, token: CancellationToken): Promise<number>;
}

/**
 * 语言模型聊天接口
 * 表示一个可用的语言模型实例
 */
export interface ILanguageModelChat {
	/** 模型元数据 */
	metadata: ILanguageModelChatMetadata;
	/** 发送聊天请求 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	sendChatRequest(messages: IChatMessage[], from: ExtensionIdentifier, options: { [name: string]: any }, token: CancellationToken): Promise<ILanguageModelChatResponse>;
	/** 计算token数量 */
	provideTokenCount(message: string | IChatMessage, token: CancellationToken): Promise<number>;
}

/**
 * 语言模型选择器接口
 * 用于筛选和选择语言模型
 */
export interface ILanguageModelChatSelector {
	/** 按名称筛选 */
	readonly name?: string;
	/** 按ID筛选 */
	readonly id?: string;
	/** 按供应商筛选 */
	readonly vendor?: string;
	/** 按版本筛选 */
	readonly version?: string;
	/** 按模型系列筛选 */
	readonly family?: string;
	/** 按token容量筛选 */
	readonly tokens?: number;
	/** 按扩展筛选 */
	readonly extension?: ExtensionIdentifier;
}


/**
 * 类型守卫：检查值是否为语言模型选择器
 */
export function isILanguageModelChatSelector(value: unknown): value is ILanguageModelChatSelector {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const obj = value as Record<string, unknown>;
	return (
		(obj.name === undefined || typeof obj.name === 'string') &&
		(obj.id === undefined || typeof obj.id === 'string') &&
		(obj.vendor === undefined || typeof obj.vendor === 'string') &&
		(obj.version === undefined || typeof obj.version === 'string') &&
		(obj.family === undefined || typeof obj.family === 'string') &&
		(obj.tokens === undefined || typeof obj.tokens === 'number') &&
		(obj.extension === undefined || typeof obj.extension === 'object')
	);
}

/** 语言模型服务的依赖注入标识符 */
export const ILanguageModelsService = createDecorator<ILanguageModelsService>('ILanguageModelsService');

/**
 * 语言模型元数据和标识符组合接口
 */
export interface ILanguageModelChatMetadataAndIdentifier {
	/** 模型元数据 */
	metadata: ILanguageModelChatMetadata;
	/** 模型标识符 */
	identifier: string;
}

/**
 * 语言模型服务接口
 * 管理所有可用的AI语言模型
 */
export interface ILanguageModelsService {
	/** 服务品牌标识 */
	readonly _serviceBrand: undefined;

	/** 语言模型变更事件（参数为供应商名称） */
	readonly onDidChangeLanguageModels: Event<string>;

	/** 更新模型选择器偏好设置 */
	updateModelPickerPreference(modelIdentifier: string, showInModelPicker: boolean): void;

	/** 获取所有语言模型ID列表 */
	getLanguageModelIds(): string[];

	/** 获取所有供应商信息 */
	getVendors(): IUserFriendlyLanguageModel[];

	/** 查找指定ID的语言模型元数据 */
	lookupLanguageModel(modelId: string): ILanguageModelChatMetadata | undefined;

	/**
	 * 根据选择器筛选语言模型
	 * @param selector 选择器条件，空选择器返回所有模型
	 * @param allowPromptingUser 是否允许提示用户输入API密钥等
	 * @returns 匹配的模型标识符列表
	 */
	selectLanguageModels(selector: ILanguageModelChatSelector, allowPromptingUser?: boolean): Promise<string[]>;

	/** 注册语言模型提供者 */
	registerLanguageModelProvider(vendor: string, provider: ILanguageModelChatProvider): IDisposable;

	/** 发送聊天请求到指定模型 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	sendChatRequest(modelId: string, from: ExtensionIdentifier, messages: IChatMessage[], options: { [name: string]: any }, token: CancellationToken): Promise<ILanguageModelChatResponse>;

	/** 计算消息的token长度 */
	computeTokenLength(modelId: string, message: string | IChatMessage, token: CancellationToken): Promise<number>;
}

/**
 * 语言模型聊天提供者扩展点JSON Schema定义
 * 用于验证扩展贡献的语言模型配置
 */
const languageModelChatProviderType = {
	type: 'object',
	required: ['vendor', 'displayName'],
	properties: {
		vendor: {
			type: 'string',
			description: localize('vscode.extension.contributes.languageModels.vendor', "A globally unique vendor of language model chat provider.")
		},
		displayName: {
			type: 'string',
			description: localize('vscode.extension.contributes.languageModels.displayName', "The display name of the language model chat provider.")
		},
		managementCommand: {
			type: 'string',
			description: localize('vscode.extension.contributes.languageModels.managementCommand', "A command to manage the language model chat provider, e.g. 'Manage Copilot models'. This is used in the chat model picker. If not provided, a gear icon is not rendered during vendor selection.")
		},
		when: {
			type: 'string',
			description: localize('vscode.extension.contributes.languageModels.when', "Condition which must be true to show this language model chat provider in the Manage Models list.")
		}
	}
} as const satisfies IJSONSchema;

/** 用户友好的语言模型类型（从JSON Schema推断） */
export type IUserFriendlyLanguageModel = TypeFromJsonSchema<typeof languageModelChatProviderType>;

/**
 * 语言模型聊天提供者扩展点
 * 允许扩展注册自己的语言模型提供者
 */
export const languageModelChatProviderExtensionPoint = ExtensionsRegistry.registerExtensionPoint<IUserFriendlyLanguageModel | IUserFriendlyLanguageModel[]>({
	extensionPoint: 'languageModelChatProviders',
	jsonSchema: {
		description: localize('vscode.extension.contributes.languageModelChatProviders', "Contribute language model chat providers of a specific vendor."),
		oneOf: [
			languageModelChatProviderType,
			{
				type: 'array',
				items: languageModelChatProviderType
			}
		]
	},
	// 激活事件生成器：为每个供应商生成激活事件
	activationEventsGenerator: function* (contribs: readonly IUserFriendlyLanguageModel[]) {
		for (const contrib of contribs) {
			yield `onLanguageModelChatProvider:${contrib.vendor}`;
		}
	}
});

/**
 * 语言模型服务实现类
 * 负责管理所有AI语言模型的注册、选择和调用
 */
export class LanguageModelsService implements ILanguageModelsService {

	readonly _serviceBrand: undefined;

	/** 可释放资源存储 */
	private readonly _store = new DisposableStore();

	/** 已注册的提供者映射（供应商 -> 提供者） */
	private readonly _providers = new Map<string, ILanguageModelChatProvider>();
	/** 模型缓存映射（模型ID -> 元数据） */
	private readonly _modelCache = new Map<string, ILanguageModelChatMetadata>();
	/** 供应商信息映射 */
	private readonly _vendors = new Map<string, IUserFriendlyLanguageModel>();
	/** 模型解析序列器（防止并发解析） */
	private readonly _resolveLMSequencer = new SequencerByKey<string>();
	/** 用户的模型选择器偏好设置 */
	private _modelPickerUserPreferences: Record<string, boolean> = {};
	/** 是否有用户可选择的模型（上下文键） */
	private readonly _hasUserSelectableModels: IContextKey<boolean>;
	/** 上下文键服务 */
	private readonly _contextKeyService: IContextKeyService;
	/** 语言模型变更事件发射器 */
	private readonly _onLanguageModelChange = this._store.add(new Emitter<string>());
	/** 语言模型变更事件 */
	readonly onDidChangeLanguageModels: Event<string> = this._onLanguageModelChange.event;

	/**
	 * 构造函数
	 * 初始化服务并设置扩展点处理器
	 */
	constructor(
		@IExtensionService private readonly _extensionService: IExtensionService,
		@ILogService private readonly _logService: ILogService,
		@IStorageService private readonly _storageService: IStorageService,
		@IContextKeyService _contextKeyService: IContextKeyService,
		@IConfigurationService private readonly _configurationService: IConfigurationService,
		@IChatEntitlementService private readonly _chatEntitlementService: IChatEntitlementService,
	) {
		// 绑定上下文键，用于跟踪是否有用户可选择的模型
		this._hasUserSelectableModels = ChatContextKeys.languageModelsAreUserSelectable.bindTo(_contextKeyService);
		this._contextKeyService = _contextKeyService;
		// 从存储中加载用户的模型选择器偏好
		this._modelPickerUserPreferences = this._storageService.getObject<Record<string, boolean>>('chatModelPickerPreferences', StorageScope.PROFILE, this._modelPickerUserPreferences);

		// 处理企业/商业用户的权限变更（清理存储状态）
		const entitlementChangeHandler = () => {
			if ((this._chatEntitlementService.entitlement === ChatEntitlement.Business || this._chatEntitlementService.entitlement === ChatEntitlement.Enterprise) && !this._chatEntitlementService.isInternal) {
				this._modelPickerUserPreferences = {};
				this._storageService.store('chatModelPickerPreferences', this._modelPickerUserPreferences, StorageScope.PROFILE, StorageTarget.USER);
			}
		};

		entitlementChangeHandler();
		this._store.add(this._chatEntitlementService.onDidChangeEntitlement(entitlementChangeHandler));

		// 监听模型变更，更新上下文键
		this._store.add(this.onDidChangeLanguageModels(() => {
			this._hasUserSelectableModels.set(this._modelCache.size > 0 && Array.from(this._modelCache.values()).some(model => model.isUserSelectable));
		}));

		// 注册扩展点处理器，处理扩展贡献的语言模型提供者
		this._store.add(languageModelChatProviderExtensionPoint.setHandler((extensions) => {

			this._vendors.clear();

			// 遍历所有扩展贡献
			for (const extension of extensions) {
				for (const item of Iterable.wrap(extension.value)) {
					// 检查供应商是否已注册
					if (this._vendors.has(item.vendor)) {
						extension.collector.error(localize('vscode.extension.contributes.languageModels.vendorAlreadyRegistered', "The vendor '{0}' is already registered and cannot be registered twice", item.vendor));
						continue;
					}
					// 验证供应商名称不为空
					if (isFalsyOrWhitespace(item.vendor)) {
						extension.collector.error(localize('vscode.extension.contributes.languageModels.emptyVendor', "The vendor field cannot be empty."));
						continue;
					}
					// 验证供应商名称没有首尾空格
					if (item.vendor.trim() !== item.vendor) {
						extension.collector.error(localize('vscode.extension.contributes.languageModels.whitespaceVendor', "The vendor field cannot start or end with whitespace."));
						continue;
					}
					this._vendors.set(item.vendor, item);
					// 如果用户之前选择过此供应商的模型，激活对应扩展
					if (this._hasStoredModelForVendor(item.vendor)) {
						this._extensionService.activateByEvent(`onLanguageModelChatProvider:${item.vendor}`);
					}
				}
			}
			// 清理不再有效的提供者
			for (const [vendor, _] of this._providers) {
				if (!this._vendors.has(vendor)) {
					this._providers.delete(vendor);
				}
			}
		}));
	}

	/**
	 * 检查是否有存储的供应商模型偏好
	 * @param vendor 供应商名称
	 */
	private _hasStoredModelForVendor(vendor: string): boolean {
		return Object.keys(this._modelPickerUserPreferences).some(modelId => {
			return modelId.startsWith(vendor);
		});
	}

	/** 释放服务资源 */
	dispose() {
		this._store.dispose();
		this._providers.clear();
	}

	/**
	 * 更新模型选择器偏好设置
	 * @param modelIdentifier 模型标识符
	 * @param showInModelPicker 是否在模型选择器中显示
	 */
	updateModelPickerPreference(modelIdentifier: string, showInModelPicker: boolean): void {
		const model = this._modelCache.get(modelIdentifier);
		if (!model) {
			this._logService.warn(`[LM] Cannot update model picker preference for unknown model ${modelIdentifier}`);
			return;
		}

		this._modelPickerUserPreferences[modelIdentifier] = showInModelPicker;
		// 如果新值与默认值相同，删除偏好设置
		if (showInModelPicker === model.isUserSelectable) {
			delete this._modelPickerUserPreferences[modelIdentifier];
			this._storageService.store('chatModelPickerPreferences', this._modelPickerUserPreferences, StorageScope.PROFILE, StorageTarget.USER);
		} else if (model.isUserSelectable !== showInModelPicker) {
			this._storageService.store('chatModelPickerPreferences', this._modelPickerUserPreferences, StorageScope.PROFILE, StorageTarget.USER);
		}
		this._onLanguageModelChange.fire(model.vendor);
		this._logService.trace(`[LM] Updated model picker preference for ${modelIdentifier} to ${showInModelPicker}`);
	}

	/**
	 * 获取所有可见的供应商列表
	 * 根据when条件过滤
	 */
	getVendors(): IUserFriendlyLanguageModel[] {
		return Array.from(this._vendors.values()).filter(vendor => {
			if (!vendor.when) {
				return true; // 没有when条件表示始终可见
			}
			const whenClause = ContextKeyExpr.deserialize(vendor.when);
			return whenClause ? this._contextKeyService.contextMatchesRules(whenClause) : false;
		});
	}

	/** 获取所有已注册的语言模型ID */
	getLanguageModelIds(): string[] {
		return Array.from(this._modelCache.keys());
	}

	/**
	 * 查找语言模型元数据
	 * @param modelIdentifier 模型标识符
	 * @returns 模型元数据（考虑用户偏好和实验性配置）
	 */
	lookupLanguageModel(modelIdentifier: string): ILanguageModelChatMetadata | undefined {
		const model = this._modelCache.get(modelIdentifier);
		// 实验性配置：显示所有模型
		if (model && this._configurationService.getValue('chat.experimentalShowAllModels')) {
			return { ...model, isUserSelectable: true };
		}
		// 应用用户偏好设置
		if (model && this._modelPickerUserPreferences[modelIdentifier] !== undefined) {
			return { ...model, isUserSelectable: this._modelPickerUserPreferences[modelIdentifier] };
		}
		return model;
	}

	/**
	 * 清除指定供应商的模型缓存
	 * @param vendor 供应商名称
	 */
	private _clearModelCache(vendor: string): void {
		for (const [id, model] of this._modelCache.entries()) {
			if (model.vendor === vendor) {
				this._modelCache.delete(id);
			}
		}
	}

	/**
	 * 解析指定供应商的语言模型
	 * @param vendor 供应商名称
	 * @param silent 是否静默模式（不提示用户）
	 */
	private async _resolveLanguageModels(vendor: string, silent: boolean): Promise<void> {
		// 在解析模型前先激活扩展
		await this._extensionService.activateByEvent(`onLanguageModelChatProvider:${vendor}`);
		const provider = this._providers.get(vendor);
		if (!provider) {
			this._logService.warn(`[LM] No provider registered for vendor ${vendor}`);
			return;
		}
		// 使用序列器确保同一供应商的解析操作串行执行
		return this._resolveLMSequencer.queue(vendor, async () => {
			try {
				let modelsAndIdentifiers = await provider.provideLanguageModelChatInfo({ silent }, CancellationToken.None);
				// 非静默模式下，如果有用户可选择的模型，只显示这些模型
				if (!silent && modelsAndIdentifiers.some(m => m.metadata.isUserSelectable)) {
					modelsAndIdentifiers = modelsAndIdentifiers.filter(m => m.metadata.isUserSelectable || this._modelPickerUserPreferences[m.identifier] === true);
				}
				this._clearModelCache(vendor);
				// 将模型添加到缓存
				for (const modelAndIdentifier of modelsAndIdentifiers) {
					if (this._modelCache.has(modelAndIdentifier.identifier)) {
						this._logService.warn(`[LM] Model ${modelAndIdentifier.identifier} is already registered. Skipping.`);
						continue;
					}
					this._modelCache.set(modelAndIdentifier.identifier, modelAndIdentifier.metadata);
				}
				this._logService.trace(`[LM] Resolved language models for vendor ${vendor}`, modelsAndIdentifiers);
			} catch (error) {
				this._logService.error(`[LM] Error resolving language models for vendor ${vendor}:`, error);
			}
			this._onLanguageModelChange.fire(vendor);
		});
	}

	/**
	 * 根据选择器筛选语言模型
	 * @param selector 选择器条件
	 * @param allowPromptingUser 是否允许提示用户
	 * @returns 匹配的模型标识符列表
	 */
	async selectLanguageModels(selector: ILanguageModelChatSelector, allowPromptingUser?: boolean): Promise<string[]> {

		// 解析模型：如果指定了供应商则只解析该供应商，否则解析所有供应商
		if (selector.vendor) {
			await this._resolveLanguageModels(selector.vendor, !allowPromptingUser);
		} else {
			const allVendors = Array.from(this._vendors.keys());
			await Promise.all(allVendors.map(vendor => this._resolveLanguageModels(vendor, !allowPromptingUser)));
		}

		const result: string[] = [];

		// 根据选择器条件筛选模型
		for (const [internalModelIdentifier, model] of this._modelCache) {
			if ((selector.vendor === undefined || model.vendor === selector.vendor)
				&& (selector.family === undefined || model.family === selector.family)
				&& (selector.version === undefined || model.version === selector.version)
				&& (selector.id === undefined || model.id === selector.id)) {
				result.push(internalModelIdentifier);
			}
		}

		this._logService.trace('[LM] selected language models', selector, result);

		return result;
	}

	/**
	 * 注册语言模型提供者
	 * @param vendor 供应商名称
	 * @param provider 提供者实例
	 * @returns 用于注销的Disposable
	 */
	registerLanguageModelProvider(vendor: string, provider: ILanguageModelChatProvider): IDisposable {
		this._logService.trace('[LM] registering language model provider', vendor, provider);

		// 验证供应商是否已通过扩展点注册
		if (!this._vendors.has(vendor)) {
			throw new Error(`Chat model provider uses UNKNOWN vendor ${vendor}.`);
		}
		// 检查是否重复注册
		if (this._providers.has(vendor)) {
			throw new Error(`Chat model provider for vendor ${vendor} is already registered.`);
		}

		this._providers.set(vendor, provider);

		// 如果用户之前选择过此供应商的模型，立即解析
		if (this._hasStoredModelForVendor(vendor)) {
			this._resolveLanguageModels(vendor, true);
		}

		// 监听提供者的变更事件
		const modelChangeListener = provider.onDidChange(async () => {
			await this._resolveLanguageModels(vendor, true);
		});

		// 返回注销函数
		return toDisposable(() => {
			this._logService.trace('[LM] UNregistered language model provider', vendor);
			this._clearModelCache(vendor);
			this._providers.delete(vendor);
			modelChangeListener.dispose();
		});
	}

	/**
	 * 发送聊天请求到指定模型
	 * @param modelId 模型ID
	 * @param from 调用方扩展标识符
	 * @param messages 消息列表
	 * @param options 请求选项
	 * @param token 取消令牌
	 */
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	async sendChatRequest(modelId: string, from: ExtensionIdentifier, messages: IChatMessage[], options: { [name: string]: any }, token: CancellationToken): Promise<ILanguageModelChatResponse> {
		const provider = this._providers.get(this._modelCache.get(modelId)?.vendor || '');
		if (!provider) {
			throw new Error(`Chat provider for model ${modelId} is not registered.`);
		}
		return provider.sendChatRequest(modelId, messages, from, options, token);
	}

	/**
	 * 计算消息的token长度
	 * @param modelId 模型ID
	 * @param message 要计算的消息
	 * @param token 取消令牌
	 */
	computeTokenLength(modelId: string, message: string | IChatMessage, token: CancellationToken): Promise<number> {
		const model = this._modelCache.get(modelId);
		if (!model) {
			throw new Error(`Chat model ${modelId} could not be found.`);
		}
		const provider = this._providers.get(model.vendor);
		if (!provider) {
			throw new Error(`Chat provider for model ${modelId} is not registered.`);
		}
		return provider.provideTokenCount(modelId, message, token);
	}
}
