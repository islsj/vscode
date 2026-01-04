/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天模式服务模块
 *
 * 本文件定义了聊天模式的管理服务：
 * 1. IChatModeService - 模式服务接口
 * 2. ChatModeService - 模式服务实现
 * 3. IChatMode - 聊天模式接口
 * 4. BuiltinChatMode - 内置模式类
 * 5. CustomChatMode - 自定义模式类
 *
 * 聊天模式包括：
 * - Ask（询问模式）：探索和理解代码
 * - Edit（编辑模式）：编辑或重构选中的代码
 * - Agent（代理模式）：描述下一步要构建的内容
 * - 自定义模式：用户定义的模式
 */

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { constObservable, IObservable, ISettableObservable, observableValue, transaction } from '../../../../base/common/observable.js';
import { URI } from '../../../../base/common/uri.js';
import { IOffsetRange } from '../../../../editor/common/core/ranges/offsetRange.js';
import { localize } from '../../../../nls.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import { IContextKey, IContextKeyService } from '../../../../platform/contextkey/common/contextkey.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IChatAgentService } from './participants/chatAgents.js';
import { ChatContextKeys } from './actions/chatContextKeys.js';
import { ChatConfiguration, ChatModeKind } from './constants.js';
import { IHandOff } from './promptSyntax/promptFileParser.js';
import { ExtensionAgentSourceType, IAgentSource, ICustomAgent, IPromptsService, PromptsStorage } from './promptSyntax/service/promptsService.js';

/** 聊天模式服务的依赖注入标识符 */
export const IChatModeService = createDecorator<IChatModeService>('chatModeService');

/**
 * 聊天模式服务接口
 * 管理内置和自定义聊天模式
 */
export interface IChatModeService {
	readonly _serviceBrand: undefined;

	/** 模式变更事件 */
	readonly onDidChangeChatModes: Event<void>;
	/** 获取所有模式（内置和自定义） */
	getModes(): { builtin: readonly IChatMode[]; custom: readonly IChatMode[] };
	/** 根据ID查找模式 */
	findModeById(id: string): IChatMode | undefined;
	/** 根据名称查找模式 */
	findModeByName(name: string): IChatMode | undefined;
}

/**
 * 聊天模式服务实现类
 * 管理内置模式和自定义模式的生命周期
 */
export class ChatModeService extends Disposable implements IChatModeService {
	declare readonly _serviceBrand: undefined;

	/** 自定义模式存储键 */
	private static readonly CUSTOM_MODES_STORAGE_KEY = 'chat.customModes';

	/** 是否存在自定义模式的上下文键 */
	private readonly hasCustomModes: IContextKey<boolean>;
	/** 代理模式是否被策略禁用的上下文键 */
	private readonly agentModeDisabledByPolicy: IContextKey<boolean>;
	/** 自定义模式实例映射（URI -> 模式实例） */
	private readonly _customModeInstances = new Map<string, CustomChatMode>();

	/** 模式变更事件发射器 */
	private readonly _onDidChangeChatModes = new Emitter<void>();
	/** 模式变更事件 */
	public readonly onDidChangeChatModes = this._onDidChangeChatModes.event;

	/**
	 * 构造函数
	 * 初始化模式服务，加载缓存的自定义模式
	 */
	constructor(
		@IPromptsService private readonly promptsService: IPromptsService,
		@IChatAgentService private readonly chatAgentService: IChatAgentService,
		@IContextKeyService contextKeyService: IContextKeyService,
		@ILogService private readonly logService: ILogService,
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService private readonly configurationService: IConfigurationService
	) {
		super();

		// 绑定上下文键
		this.hasCustomModes = ChatContextKeys.Modes.hasCustomChatModes.bindTo(contextKeyService);
		this.agentModeDisabledByPolicy = ChatContextKeys.Modes.agentModeDisabledByPolicy.bindTo(contextKeyService);

		// 初始化策略上下文键
		this.updateAgentModePolicyContextKey();

		// 首先从存储加载缓存的模式
		this.loadCachedModes();

		// 刷新自定义提示模式
		void this.refreshCustomPromptModes(true);
		this._register(this.promptsService.onDidChangeCustomAgents(() => {
			void this.refreshCustomPromptModes(true);
		}));
		// 保存状态时缓存模式
		this._register(this.storageService.onWillSaveState(() => this.saveCachedModes()));

		// 监听影响代理模式策略的配置变更
		this._register(this.configurationService.onDidChangeConfiguration(e => {
			if (e.affectsConfiguration(ChatConfiguration.AgentEnabled)) {
				this.updateAgentModePolicyContextKey();
				this._onDidChangeChatModes.fire();
			}
		}));

		// 监听代理变更以更新模式可用性
		let didHaveToolsAgent = this.chatAgentService.hasToolsAgent;
		this._register(this.chatAgentService.onDidChangeAgents(() => {
			if (didHaveToolsAgent !== this.chatAgentService.hasToolsAgent) {
				didHaveToolsAgent = this.chatAgentService.hasToolsAgent;
				this._onDidChangeChatModes.fire();
			}
		}));
	}

	/** 从存储加载缓存的自定义模式 */
	private loadCachedModes(): void {
		try {
			const cachedCustomModes = this.storageService.getObject(ChatModeService.CUSTOM_MODES_STORAGE_KEY, StorageScope.WORKSPACE);
			if (cachedCustomModes) {
				this.deserializeCachedModes(cachedCustomModes);
			}
		} catch (error) {
			this.logService.error(error, 'Failed to load cached custom agents');
		}
	}

	/** 反序列化缓存的模式数据 */
	private deserializeCachedModes(cachedCustomModes: unknown): void {
		if (!Array.isArray(cachedCustomModes)) {
			this.logService.error('Invalid cached custom modes data: expected array');
			return;
		}

		for (const cachedMode of cachedCustomModes) {
			if (isCachedChatModeData(cachedMode) && cachedMode.uri) {
				try {
					const uri = URI.revive(cachedMode.uri);
					const customChatMode: ICustomAgent = {
						uri,
						name: cachedMode.name,
						description: cachedMode.description,
						tools: cachedMode.customTools,
						model: cachedMode.model,
						argumentHint: cachedMode.argumentHint,
						agentInstructions: cachedMode.modeInstructions ?? { content: cachedMode.body ?? '', toolReferences: [] },
						handOffs: cachedMode.handOffs,
						target: cachedMode.target,
						infer: cachedMode.infer,
						source: reviveChatModeSource(cachedMode.source) ?? { storage: PromptsStorage.local }
					};
					const instance = new CustomChatMode(customChatMode);
					this._customModeInstances.set(uri.toString(), instance);
				} catch (error) {
					this.logService.error(error, 'Failed to revive cached custom agent');
				}
			}
		}

		this.hasCustomModes.set(this._customModeInstances.size > 0);
	}

	/** 保存自定义模式到缓存 */
	private saveCachedModes(): void {
		try {
			const modesToCache = Array.from(this._customModeInstances.values());
			this.storageService.store(ChatModeService.CUSTOM_MODES_STORAGE_KEY, modesToCache, StorageScope.WORKSPACE, StorageTarget.MACHINE);
		} catch (error) {
			this.logService.warn('Failed to save cached custom agents', error);
		}
	}

	/**
	 * 刷新自定义提示模式
	 * @param fireChangeEvent 是否触发变更事件
	 */
	private async refreshCustomPromptModes(fireChangeEvent?: boolean): Promise<void> {
		try {
			const customModes = await this.promptsService.getCustomAgents(CancellationToken.None);

			// Create a new set of mode instances, reusing existing ones where possible
			const seenUris = new Set<string>();

			for (const customMode of customModes) {
				const uriString = customMode.uri.toString();
				seenUris.add(uriString);

				let modeInstance = this._customModeInstances.get(uriString);
				if (modeInstance) {
					// Update existing instance with new data
					modeInstance.updateData(customMode);
				} else {
					// Create new instance
					modeInstance = new CustomChatMode(customMode);
					this._customModeInstances.set(uriString, modeInstance);
				}
			}

			// Clean up instances for modes that no longer exist
			for (const [uriString] of this._customModeInstances.entries()) {
				if (!seenUris.has(uriString)) {
					this._customModeInstances.delete(uriString);
				}
			}

			this.hasCustomModes.set(this._customModeInstances.size > 0);
		} catch (error) {
			this.logService.error(error, 'Failed to load custom agents');
			this._customModeInstances.clear();
			this.hasCustomModes.set(false);
		}
		if (fireChangeEvent) {
			this._onDidChangeChatModes.fire();
		}
	}

	/** 获取所有模式（内置和自定义） */
	getModes(): { builtin: readonly IChatMode[]; custom: readonly IChatMode[] } {
		return {
			builtin: this.getBuiltinModes(),
			custom: this.getCustomModes(),
		};
	}

	/** 根据ID查找模式 */
	findModeById(id: string | ChatModeKind): IChatMode | undefined {
		return this.getBuiltinModes().find(mode => mode.id === id) ?? this._customModeInstances.get(id);
	}

	/** 根据名称查找模式 */
	findModeByName(name: string): IChatMode | undefined {
		return this.getBuiltinModes().find(mode => mode.name.get() === name) ?? this.getCustomModes().find(mode => mode.name.get() === name);
	}

	/**
	 * 获取内置模式列表
	 * 根据代理可用性和策略决定显示哪些模式
	 */
	private getBuiltinModes(): IChatMode[] {
		const builtinModes: IChatMode[] = [
			ChatMode.Ask,
		];

		// 包含代理模式的条件：
		// - 已启用（hasToolsAgent为true），或
		// - 被策略禁用（显示带锁图标）
		// 但如果用户通过设置手动禁用则隐藏
		if (this.chatAgentService.hasToolsAgent || this.isAgentModeDisabledByPolicy()) {
			builtinModes.unshift(ChatMode.Agent);
		}
		builtinModes.push(ChatMode.Edit);
		return builtinModes;
	}

	/** 获取自定义模式列表 */
	private getCustomModes(): IChatMode[] {
		// 当代理模式启用或被策略禁用时显示自定义模式
		return this.chatAgentService.hasToolsAgent || this.isAgentModeDisabledByPolicy() ? Array.from(this._customModeInstances.values()) : [];
	}

	/** 更新代理模式策略上下文键 */
	private updateAgentModePolicyContextKey(): void {
		this.agentModeDisabledByPolicy.set(this.isAgentModeDisabledByPolicy());
	}

	/** 检查代理模式是否被策略禁用 */
	private isAgentModeDisabledByPolicy(): boolean {
		return this.configurationService.inspect<boolean>(ChatConfiguration.AgentEnabled).policyValue === false;
	}
}

/**
 * 聊天模式数据接口
 * 用于序列化和存储模式信息
 */
export interface IChatModeData {
	/** 模式唯一标识符 */
	readonly id: string;
	/** 模式名称 */
	readonly name: string;
	/** 模式描述 */
	readonly description?: string;
	/** 模式类型（Ask/Edit/Agent） */
	readonly kind: ChatModeKind;
	/** 自定义工具列表 */
	readonly customTools?: readonly string[];
	/** 指定的模型 */
	readonly model?: string;
	/** 参数提示 */
	readonly argumentHint?: string;
	/** 模式指令 */
	readonly modeInstructions?: IChatModeInstructions;
	/** @deprecated 使用modeInstructions替代 */
	readonly body?: string;
	/** 移交配置 */
	readonly handOffs?: readonly IHandOff[];
	/** 模式定义文件URI */
	readonly uri?: URI;
	/** 来源信息 */
	readonly source?: IChatModeSourceData;
	/** 目标 */
	readonly target?: string;
	/** 是否推断 */
	readonly infer?: boolean;
}

/**
 * 聊天模式接口
 * 定义聊天模式的运行时表示
 */
export interface IChatMode {
	/** 模式唯一标识符 */
	readonly id: string;
	/** 模式名称（可观察） */
	readonly name: IObservable<string>;
	/** 模式标签（可观察） */
	readonly label: IObservable<string>;
	/** 模式描述（可观察） */
	readonly description: IObservable<string | undefined>;
	/** 是否为内置模式 */
	readonly isBuiltin: boolean;
	/** 模式类型 */
	readonly kind: ChatModeKind;
	/** 自定义工具列表（可观察） */
	readonly customTools?: IObservable<readonly string[] | undefined>;
	/** 移交配置（可观察） */
	readonly handOffs?: IObservable<readonly IHandOff[] | undefined>;
	/** 指定的模型（可观察） */
	readonly model?: IObservable<string | undefined>;
	/** 参数提示（可观察） */
	readonly argumentHint?: IObservable<string | undefined>;
	/** 模式指令（可观察） */
	readonly modeInstructions?: IObservable<IChatModeInstructions>;
	/** 模式定义文件URI（可观察） */
	readonly uri?: IObservable<URI>;
	/** 来源信息 */
	readonly source?: IAgentSource;
	/** 目标（可观察） */
	readonly target?: IObservable<string | undefined>;
	/** 是否推断（可观察） */
	readonly infer?: IObservable<boolean | undefined>;
}

/**
 * 变量引用接口
 * 表示指令中的变量引用
 */
export interface IVariableReference {
	/** 变量名称 */
	readonly name: string;
	/** 变量在文本中的范围 */
	readonly range: IOffsetRange;
}

/**
 * 聊天模式指令接口
 * 包含模式的系统指令和工具引用
 */
export interface IChatModeInstructions {
	/** 指令内容 */
	readonly content: string;
	/** 工具引用列表 */
	readonly toolReferences: readonly IVariableReference[];
	/** 元数据 */
	readonly metadata?: Record<string, boolean | string | number>;
}

/**
 * 类型守卫：检查数据是否为有效的缓存模式数据
 */
function isCachedChatModeData(data: unknown): data is IChatModeData {
	if (typeof data !== 'object' || data === null) {
		return false;
	}

	const mode = data as IChatModeData;
	return typeof mode.id === 'string' &&
		typeof mode.name === 'string' &&
		typeof mode.kind === 'string' &&
		(mode.description === undefined || typeof mode.description === 'string') &&
		(mode.customTools === undefined || Array.isArray(mode.customTools)) &&
		(mode.modeInstructions === undefined || (typeof mode.modeInstructions === 'object' && mode.modeInstructions !== null)) &&
		(mode.model === undefined || typeof mode.model === 'string') &&
		(mode.argumentHint === undefined || typeof mode.argumentHint === 'string') &&
		(mode.handOffs === undefined || Array.isArray(mode.handOffs)) &&
		(mode.uri === undefined || (typeof mode.uri === 'object' && mode.uri !== null)) &&
		(mode.source === undefined || isChatModeSourceData(mode.source)) &&
		(mode.target === undefined || typeof mode.target === 'string') &&
		(mode.infer === undefined || typeof mode.infer === 'boolean');
}

/**
 * 自定义聊天模式类
 * 表示用户通过.prompt文件定义的自定义模式
 */
export class CustomChatMode implements IChatMode {
	private readonly _nameObservable: ISettableObservable<string>;
	private readonly _descriptionObservable: ISettableObservable<string | undefined>;
	private readonly _customToolsObservable: ISettableObservable<readonly string[] | undefined>;
	private readonly _modeInstructions: ISettableObservable<IChatModeInstructions>;
	private readonly _uriObservable: ISettableObservable<URI>;
	private readonly _modelObservable: ISettableObservable<string | undefined>;
	private readonly _argumentHintObservable: ISettableObservable<string | undefined>;
	private readonly _handoffsObservable: ISettableObservable<readonly IHandOff[] | undefined>;
	private readonly _targetObservable: ISettableObservable<string | undefined>;
	private readonly _inferObservable: ISettableObservable<boolean | undefined>;
	private _source: IAgentSource;

	public readonly id: string;

	get name(): IObservable<string> {
		return this._nameObservable;
	}

	get description(): IObservable<string | undefined> {
		return this._descriptionObservable;
	}

	public get isBuiltin(): boolean {
		return isBuiltinChatMode(this);
	}

	get customTools(): IObservable<readonly string[] | undefined> {
		return this._customToolsObservable;
	}

	get model(): IObservable<string | undefined> {
		return this._modelObservable;
	}

	get argumentHint(): IObservable<string | undefined> {
		return this._argumentHintObservable;
	}

	get modeInstructions(): IObservable<IChatModeInstructions> {
		return this._modeInstructions;
	}

	get uri(): IObservable<URI> {
		return this._uriObservable;
	}

	get label(): IObservable<string> {
		return this.name;
	}

	get handOffs(): IObservable<readonly IHandOff[] | undefined> {
		return this._handoffsObservable;
	}

	get source(): IAgentSource {
		return this._source;
	}

	get target(): IObservable<string | undefined> {
		return this._targetObservable;
	}

	get infer(): IObservable<boolean | undefined> {
		return this._inferObservable;
	}

	public readonly kind = ChatModeKind.Agent;

	constructor(
		customChatMode: ICustomAgent
	) {
		this.id = customChatMode.uri.toString();
		this._nameObservable = observableValue('name', customChatMode.name);
		this._descriptionObservable = observableValue('description', customChatMode.description);
		this._customToolsObservable = observableValue('customTools', customChatMode.tools);
		this._modelObservable = observableValue('model', customChatMode.model);
		this._argumentHintObservable = observableValue('argumentHint', customChatMode.argumentHint);
		this._handoffsObservable = observableValue('handOffs', customChatMode.handOffs);
		this._targetObservable = observableValue('target', customChatMode.target);
		this._inferObservable = observableValue('infer', customChatMode.infer);
		this._modeInstructions = observableValue('_modeInstructions', customChatMode.agentInstructions);
		this._uriObservable = observableValue('uri', customChatMode.uri);
		this._source = customChatMode.source;
	}

	/**
	 * Updates the underlying data and triggers observable changes
	 */
	updateData(newData: ICustomAgent): void {
		transaction(tx => {
			this._nameObservable.set(newData.name, tx);
			this._descriptionObservable.set(newData.description, tx);
			this._customToolsObservable.set(newData.tools, tx);
			this._modelObservable.set(newData.model, tx);
			this._argumentHintObservable.set(newData.argumentHint, tx);
			this._handoffsObservable.set(newData.handOffs, tx);
			this._targetObservable.set(newData.target, tx);
			this._inferObservable.set(newData.infer, tx);
			this._modeInstructions.set(newData.agentInstructions, tx);
			this._uriObservable.set(newData.uri, tx);
			this._source = newData.source;
		});
	}

	toJSON(): IChatModeData {
		return {
			id: this.id,
			name: this.name.get(),
			description: this.description.get(),
			kind: this.kind,
			customTools: this.customTools.get(),
			model: this.model.get(),
			argumentHint: this.argumentHint.get(),
			modeInstructions: this.modeInstructions.get(),
			uri: this.uri.get(),
			handOffs: this.handOffs.get(),
			source: serializeChatModeSource(this._source),
			target: this.target.get(),
			infer: this.infer.get()
		};
	}
}

type IChatModeSourceData =
	| { readonly storage: PromptsStorage.extension; readonly extensionId: string; type?: ExtensionAgentSourceType }
	| { readonly storage: PromptsStorage.local | PromptsStorage.user };

function isChatModeSourceData(value: unknown): value is IChatModeSourceData {
	if (typeof value !== 'object' || value === null) {
		return false;
	}
	const data = value as { storage?: unknown; extensionId?: unknown };
	if (data.storage === PromptsStorage.extension) {
		return typeof data.extensionId === 'string';
	}
	return data.storage === PromptsStorage.local || data.storage === PromptsStorage.user;
}

function serializeChatModeSource(source: IAgentSource | undefined): IChatModeSourceData | undefined {
	if (!source) {
		return undefined;
	}
	if (source.storage === PromptsStorage.extension) {
		return { storage: PromptsStorage.extension, extensionId: source.extensionId.value, type: source.type };
	}
	return { storage: source.storage };
}

function reviveChatModeSource(data: IChatModeSourceData | undefined): IAgentSource | undefined {
	if (!data) {
		return undefined;
	}
	if (data.storage === PromptsStorage.extension) {
		return { storage: PromptsStorage.extension, extensionId: new ExtensionIdentifier(data.extensionId), type: data.type ?? ExtensionAgentSourceType.contribution };
	}
	return { storage: data.storage };
}

/**
 * 内置聊天模式类
 * 表示系统预定义的模式（Ask、Edit、Agent）
 */
export class BuiltinChatMode implements IChatMode {
	/** 模式名称 */
	public readonly name: IObservable<string>;
	/** 模式标签 */
	public readonly label: IObservable<string>;
	/** 模式描述 */
	public readonly description: IObservable<string>;

	/**
	 * 构造函数
	 * @param kind 模式类型
	 * @param label 显示标签
	 * @param description 描述文本
	 */
	constructor(
		public readonly kind: ChatModeKind,
		label: string,
		description: string
	) {
		this.name = constObservable(kind);
		this.label = constObservable(label);
		this.description = observableValue('description', description);
	}

	/** 是否为内置模式 */
	public get isBuiltin(): boolean {
		return isBuiltinChatMode(this);
	}

	/** 模式ID（等同于kind） */
	get id(): string {
		return this.kind;
	}

	/** 目标（内置模式返回undefined） */
	get target(): IObservable<string | undefined> {
		return observableValue('target', undefined);
	}

	/** 序列化为JSON（getter不会被JSON.stringify处理） */
	toJSON(): IChatModeData {
		return {
			id: this.id,
			name: this.name.get(),
			description: this.description.get(),
			kind: this.kind
		};
	}
}

/**
 * ChatMode命名空间
 * 包含所有内置聊天模式的单例实例
 */
export namespace ChatMode {
	/** 询问模式：探索和理解代码 */
	export const Ask = new BuiltinChatMode(ChatModeKind.Ask, 'Ask', localize('chatDescription', "Explore and understand your code"));
	/** 编辑模式：编辑或重构选中的代码 */
	export const Edit = new BuiltinChatMode(ChatModeKind.Edit, 'Edit', localize('editsDescription', "Edit or refactor selected code"));
	/** 代理模式：描述下一步要构建的内容 */
	export const Agent = new BuiltinChatMode(ChatModeKind.Agent, 'Agent', localize('agentDescription', "Describe what to build next"));
}

/**
 * 检查模式是否为内置模式
 * @param mode 要检查的模式
 * @returns 是否为Ask、Edit或Agent模式
 */
export function isBuiltinChatMode(mode: IChatMode): boolean {
	return mode.id === ChatMode.Ask.id ||
		mode.id === ChatMode.Edit.id ||
		mode.id === ChatMode.Agent.id;
}
