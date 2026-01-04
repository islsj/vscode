/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天变量服务模块
 *
 * 本文件定义了聊天中使用的变量系统：
 * - IChatVariableData - 变量元数据
 * - IChatVariablesService - 变量服务接口
 * - IDynamicVariable - 动态变量（如@file、@workspace等）
 *
 * 变量允许用户在聊天中引用：
 * - 文件和目录
 * - 代码位置
 * - 诊断问题
 * - 自定义上下文
 */

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { Location } from '../../../../../editor/common/languages.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { IChatModel } from '../model/chatModel.js';
import { IChatContentReference, IChatProgressMessage } from '../chatService/chatService.js';
import { IDiagnosticVariableEntryFilterData, StringChatContextValue } from './chatVariableEntries.js';
import { IToolAndToolSetEnablementMap } from '../tools/languageModelToolsService.js';

/**
 * 聊天变量数据接口
 * 描述可在聊天中使用的变量
 */
export interface IChatVariableData {
	/** 变量唯一标识符 */
	id: string;
	/** 变量名称（显示在补全列表中） */
	name: string;
	/** 变量图标 */
	icon?: ThemeIcon;
	/** 完整名称 */
	fullName?: string;
	/** 变量描述 */
	description: string;
	/** 给模型的描述 */
	modelDescription?: string;
	/** 是否可接受参数 */
	canTakeArgument?: boolean;
}

/**
 * 问题变量接口
 * 用于引用诊断问题
 */
export interface IChatRequestProblemsVariable {
	id: 'vscode.problems';
	/** 问题过滤条件 */
	filter: IDiagnosticVariableEntryFilterData;
}

/** 类型守卫：检查是否为问题变量 */
export const isIChatRequestProblemsVariable = (obj: unknown): obj is IChatRequestProblemsVariable =>
	typeof obj === 'object' && obj !== null && 'id' in obj && (obj as IChatRequestProblemsVariable).id === 'vscode.problems';

/** 聊天请求变量值类型 - 支持多种数据格式 */
export type IChatRequestVariableValue = string | URI | Location | Uint8Array | IChatRequestProblemsVariable | StringChatContextValue | unknown;

/** 变量解析进度类型 */
export type IChatVariableResolverProgress =
	| IChatContentReference
	| IChatProgressMessage;

/**
 * 变量解析器函数类型
 * 负责将变量引用解析为实际值
 */
export interface IChatVariableResolver {
	(messageText: string, arg: string | undefined, model: IChatModel, progress: (part: IChatVariableResolverProgress) => void, token: CancellationToken): Promise<IChatRequestVariableValue | undefined>;
}

/** 聊天变量服务的依赖注入标识符 */
export const IChatVariablesService = createDecorator<IChatVariablesService>('IChatVariablesService');

/**
 * 聊天变量服务接口
 */
export interface IChatVariablesService {
	_serviceBrand: undefined;
	/** 获取会话中的动态变量 */
	getDynamicVariables(sessionResource: URI): ReadonlyArray<IDynamicVariable>;
	/** 获取选中的工具和工具集 */
	getSelectedToolAndToolSets(sessionResource: URI): IToolAndToolSetEnablementMap;
}

/**
 * 动态变量接口
 * 表示在输入框中通过@符号引用的变量
 */
export interface IDynamicVariable {
	/** 变量在输入框中的文本范围 */
	range: IRange;
	/** 变量标识符 */
	id: string;
	/** 完整名称 */
	fullName?: string;
	/** 变量图标 */
	icon?: ThemeIcon;
	/** 给模型的描述 */
	modelDescription?: string;
	/** 是否为文件 */
	isFile?: boolean;
	/** 是否为目录 */
	isDirectory?: boolean;
	/** 变量解析后的数据 */
	data: IChatRequestVariableValue;
}
