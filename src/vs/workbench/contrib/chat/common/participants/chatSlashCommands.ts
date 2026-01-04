/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天斜杠命令模块
 *
 * 本文件定义了聊天斜杠命令系统：
 * - IChatSlashData - 斜杠命令数据接口
 * - IChatSlashCommandService - 斜杠命令服务接口
 * - ChatSlashCommandService - 服务实现
 *
 * 斜杠命令允许用户通过 /command 语法执行特定操作
 */

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, IDisposable, toDisposable } from '../../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IProgress } from '../../../../../platform/progress/common/progress.js';
import { IChatMessage } from '../languageModels.js';
import { IChatFollowup, IChatProgress, IChatResponseProgressFileTreeData } from '../chatService/chatService.js';
import { IExtensionService } from '../../../../services/extensions/common/extensions.js';
import { ChatAgentLocation, ChatModeKind } from '../constants.js';
import { URI } from '../../../../../base/common/uri.js';

//#region 斜杠命令服务

/**
 * 斜杠命令数据接口
 * 描述一个斜杠命令的配置
 */
export interface IChatSlashData {
	/** 命令名称 */
	command: string;
	/** 命令描述 */
	detail: string;
	/** 排序文本 */
	sortText?: string;
	/** 是否输入后立即执行（默认false） */
	executeImmediately?: boolean;
	/** 是否静默执行，不添加到聊天历史（默认false） */
	silent?: boolean;
	/** 支持的位置 */
	locations: ChatAgentLocation[];
	/** 支持的模式 */
	modes?: ChatModeKind[];
}

/** 斜杠命令片段 */
export interface IChatSlashFragment {
	content: string | { treeData: IChatResponseProgressFileTreeData };
}

/** 斜杠命令回调函数类型 */
export type IChatSlashCallback = { (prompt: string, progress: IProgress<IChatProgress>, history: IChatMessage[], location: ChatAgentLocation, sessionResource: URI, token: CancellationToken): Promise<{ followUp: IChatFollowup[] } | void> };

/** 斜杠命令服务装饰器 */
export const IChatSlashCommandService = createDecorator<IChatSlashCommandService>('chatSlashCommandService');

/**
 * 斜杠命令服务接口
 * 目前主要用于驱动 /clear 和 /help 命令
 */
export interface IChatSlashCommandService {
	_serviceBrand: undefined;
	/** 命令变更事件 */
	readonly onDidChangeCommands: Event<void>;
	/** 注册斜杠命令 */
	registerSlashCommand(data: IChatSlashData, command: IChatSlashCallback): IDisposable;
	/** 执行命令 */
	executeCommand(id: string, prompt: string, progress: IProgress<IChatProgress>, history: IChatMessage[], location: ChatAgentLocation, sessionResource: URI, token: CancellationToken): Promise<{ followUp: IChatFollowup[] } | void>;
	/** 获取指定位置和模式的命令列表 */
	getCommands(location: ChatAgentLocation, mode: ChatModeKind): Array<IChatSlashData>;
	/** 检查命令是否存在 */
	hasCommand(id: string): boolean;
}

/** 命令元组类型 */
type Tuple = { data: IChatSlashData; command?: IChatSlashCallback };

/** 斜杠命令服务实现 */
export class ChatSlashCommandService extends Disposable implements IChatSlashCommandService {

	declare _serviceBrand: undefined;

	/** 命令映射表 */
	private readonly _commands = new Map<string, Tuple>();

	private readonly _onDidChangeCommands = this._register(new Emitter<void>());
	readonly onDidChangeCommands: Event<void> = this._onDidChangeCommands.event;

	constructor(@IExtensionService private readonly _extensionService: IExtensionService) {
		super();
	}

	override dispose(): void {
		super.dispose();
		this._commands.clear();
	}

	registerSlashCommand(data: IChatSlashData, command: IChatSlashCallback): IDisposable {
		if (this._commands.has(data.command)) {
			throw new Error(`Already registered a command with id ${data.command}}`);
		}

		this._commands.set(data.command, { data, command });
		this._onDidChangeCommands.fire();

		return toDisposable(() => {
			if (this._commands.delete(data.command)) {
				this._onDidChangeCommands.fire();
			}
		});
	}

	getCommands(location: ChatAgentLocation, mode: ChatModeKind): Array<IChatSlashData> {
		return Array
			.from(this._commands.values(), v => v.data)
			.filter(c => c.locations.includes(location) && (!c.modes || c.modes.includes(mode)));
	}

	hasCommand(id: string): boolean {
		return this._commands.has(id);
	}

	async executeCommand(id: string, prompt: string, progress: IProgress<IChatProgress>, history: IChatMessage[], location: ChatAgentLocation, sessionResource: URI, token: CancellationToken): Promise<{ followUp: IChatFollowup[] } | void> {
		const data = this._commands.get(id);
		if (!data) {
			throw new Error('No command with id ${id} NOT registered');
		}
		if (!data.command) {
			await this._extensionService.activateByEvent(`onSlash:${id}`);
		}
		if (!data.command) {
			throw new Error(`No command with id ${id} NOT resolved`);
		}

		return await data.command(prompt, progress, history, location, sessionResource, token);
	}
}
