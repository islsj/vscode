/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天变量条目模块
 *
 * 本文件定义了聊天请求中各种变量条目的类型：
 * - 文件/目录条目 - 引用文件系统资源
 * - 符号条目 - 引用代码符号
 * - 图片条目 - 粘贴或拖拽的图片
 * - 诊断条目 - 引用问题/错误
 * - 工具条目 - 引用AI工具
 * - 终端条目 - 引用终端命令/输出
 * - SCM条目 - 引用版本控制历史
 * - 提示文件条目 - 引用.prompt文件
 *
 * 这些条目通过@符号在聊天输入框中创建
 */

import { Codicon } from '../../../../../base/common/codicons.js';
import { basename } from '../../../../../base/common/resources.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';
import { IRange } from '../../../../../editor/common/core/range.js';
import { IOffsetRange } from '../../../../../editor/common/core/ranges/offsetRange.js';
import { isLocation, Location, SymbolKind } from '../../../../../editor/common/languages.js';
import { localize } from '../../../../../nls.js';
import { MarkerSeverity, IMarker } from '../../../../../platform/markers/common/markers.js';
import { ISCMHistoryItem } from '../../../scm/common/history.js';
import { IChatContentReference } from '../chatService/chatService.js';
import { IChatRequestVariableValue } from './chatVariables.js';
import { IToolData, ToolSet } from '../tools/languageModelToolsService.js';


/**
 * 变量条目基础接口
 * 所有变量条目类型的公共属性
 */
interface IBaseChatRequestVariableEntry {
	/** 条目唯一标识符 */
	readonly id: string;
	/** 完整名称 */
	readonly fullName?: string;
	/** 显示图标 */
	readonly icon?: ThemeIcon;
	/** 显示名称 */
	readonly name: string;
	/** 给模型的描述 */
	readonly modelDescription?: string;

	/**
	 * 在提示中的偏移范围
	 * 表示用户显式输入了此条目
	 */
	readonly range?: IOffsetRange;
	/** 条目的值 */
	readonly value: IChatRequestVariableValue;
	/** 内容引用列表 */
	readonly references?: IChatContentReference[];

	/** 省略状态 */
	omittedState?: OmittedState;
}

/** 通用变量条目 */
export interface IGenericChatRequestVariableEntry extends IBaseChatRequestVariableEntry {
	kind: 'generic';
}

/** 目录变量条目 */
export interface IChatRequestDirectoryEntry extends IBaseChatRequestVariableEntry {
	kind: 'directory';
}

/** 文件变量条目 */
export interface IChatRequestFileEntry extends IBaseChatRequestVariableEntry {
	kind: 'file';
}

/**
 * 省略状态枚举
 * 当内容过长时可能被部分或完全省略
 */
export const enum OmittedState {
	/** 未省略 */
	NotOmitted,
	/** 部分省略 */
	Partial,
	/** 完全省略 */
	Full,
}

/** 工具变量条目 - 引用单个AI工具 */
export interface IChatRequestToolEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'tool';
}

/** 工具集变量条目 - 引用一组AI工具 */
export interface IChatRequestToolSetEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'toolset';
	/** 工具集包含的工具列表 */
	readonly value: IChatRequestToolEntry[];
}

/** 工具引用条目类型 */
export type ChatRequestToolReferenceEntry = IChatRequestToolEntry | IChatRequestToolSetEntry;

/**
 * 字符串上下文值接口
 * 用于表示文本类型的隐式上下文
 */
export interface StringChatContextValue {
	value?: string;
	name: string;
	modelDescription?: string;
	icon: ThemeIcon;
	uri: URI;
}

/**
 * 隐式变量条目
 * 自动添加的上下文（如当前打开的文件）
 */
export interface IChatRequestImplicitVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'implicit';
	readonly isFile: true;
	readonly value: URI | Location | StringChatContextValue | undefined;
	readonly uri: URI | undefined;
	/** 是否为选中内容 */
	readonly isSelection: boolean;
	/** 是否启用 */
	enabled: boolean;
}

/** 字符串变量条目 */
export interface IChatRequestStringVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'string';
	readonly value: string | undefined;
	readonly modelDescription?: string;
	readonly icon: ThemeIcon;
	readonly uri: URI;
}

/** 工作区变量条目 - 引用整个工作区 */
export interface IChatRequestWorkspaceVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'workspace';
	readonly value: string;
	readonly modelDescription?: string;
}


/**
 * 粘贴变量条目
 * 用户粘贴的代码片段
 */
export interface IChatRequestPasteVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'paste';
	/** 粘贴的代码内容 */
	readonly code: string;
	/** 代码语言 */
	readonly language: string;
	/** 粘贴的行数描述 */
	readonly pastedLines: string;

	// 仅用于旧版序列化数据，后续将移除
	readonly fileName: string;

	// 代码的来源位置
	readonly copiedFrom: {
		readonly uri: URI;
		readonly range: IRange;
	} | undefined;
}

/** 符号变量条目 - 引用代码符号（函数、类等） */
export interface ISymbolVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'symbol';
	readonly value: Location;
	/** 符号类型 */
	readonly symbolKind: SymbolKind;
}

/** 命令结果变量条目 */
export interface ICommandResultVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'command';
}

/** 图片变量条目 */
export interface IImageVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'image';
	/** 是否为粘贴的图片 */
	readonly isPasted?: boolean;
	/** 是否为URL图片 */
	readonly isURL?: boolean;
	/** 图片MIME类型 */
	readonly mimeType?: string;
}

/** 笔记本输出变量条目 */
export interface INotebookOutputVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'notebookOutput';
	/** 输出索引 */
	readonly outputIndex?: number;
	/** 输出MIME类型 */
	readonly mimeType?: string;
}

/**
 * 诊断变量过滤数据
 * 用于过滤要引用的问题
 */
export interface IDiagnosticVariableEntryFilterData {
	/** 问题所有者 */
	readonly owner?: string;
	/** 问题消息 */
	readonly problemMessage?: string;
	/** 过滤的文件URI */
	readonly filterUri?: URI;
	/** 过滤的严重性级别 */
	readonly filterSeverity?: MarkerSeverity;
	/** 过滤的代码范围 */
	readonly filterRange?: IRange;
}



/**
 * 诊断变量过滤数据命名空间
 * 提供从标记创建和转换的工具函数
 */
export namespace IDiagnosticVariableEntryFilterData {
	/** 诊断图标 */
	export const icon = Codicon.error;

	/** 从诊断标记创建过滤数据 */
	export function fromMarker(marker: IMarker): IDiagnosticVariableEntryFilterData {
		return {
			filterUri: marker.resource,
			owner: marker.owner,
			problemMessage: marker.message,
			filterRange: { startLineNumber: marker.startLineNumber, endLineNumber: marker.endLineNumber, startColumn: marker.startColumn, endColumn: marker.endColumn }
		};
	}

	/** 将过滤数据转换为变量条目 */
	export function toEntry(data: IDiagnosticVariableEntryFilterData): IDiagnosticVariableEntry {
		return {
			id: id(data),
			name: label(data),
			icon,
			value: data,
			kind: 'diagnostic',
			...data,
		};
	}

	/** 生成唯一ID */
	export function id(data: IDiagnosticVariableEntryFilterData) {
		return [data.filterUri, data.owner, data.filterSeverity, data.filterRange?.startLineNumber, data.filterRange?.startColumn].join(':');
	}

	/** 生成显示标签 */
	export function label(data: IDiagnosticVariableEntryFilterData) {
		const enum TrimThreshold {
			MaxChars = 30,
			MaxSpaceLookback = 10,
		}
		if (data.problemMessage) {
			if (data.problemMessage.length < TrimThreshold.MaxChars) {
				return data.problemMessage;
			}

			// 在空格处截断消息，避免丢失太多数据
			const lastSpace = data.problemMessage.lastIndexOf(' ', TrimThreshold.MaxChars);
			if (lastSpace === -1 || lastSpace + TrimThreshold.MaxSpaceLookback < TrimThreshold.MaxChars) {
				return data.problemMessage.substring(0, TrimThreshold.MaxChars) + '…';
			}
			return data.problemMessage.substring(0, lastSpace) + '…';
		}
		let labelStr = localize('chat.attachment.problems.all', "All Problems");
		if (data.filterUri) {
			labelStr = localize('chat.attachment.problems.inFile', "Problems in {0}", basename(data.filterUri));
		}

		return labelStr;
	}
}

/** 诊断变量条目 - 引用代码问题/错误 */
export interface IDiagnosticVariableEntry extends IBaseChatRequestVariableEntry, IDiagnosticVariableEntryFilterData {
	readonly kind: 'diagnostic';
}

/** 元素变量条目 - 引用DOM元素 */
export interface IElementVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'element';
}

/**
 * 提示文件变量条目
 * 引用.prompt指令文件
 */
export interface IPromptFileVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'promptFile';
	readonly value: URI;
	/** 是否为根指令文件 */
	readonly isRoot: boolean;
	/** 来源标签 */
	readonly originLabel?: string;
	readonly modelDescription: string;
	/** 是否自动添加 */
	readonly automaticallyAdded: boolean;
	/** 关联的工具引用 */
	readonly toolReferences?: readonly ChatRequestToolReferenceEntry[];
}

/**
 * 提示文本变量条目
 * 引用文本形式的提示指令
 */
export interface IPromptTextVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'promptText';
	readonly value: string;
	/** 关联的设置ID */
	readonly settingId?: string;
	readonly modelDescription: string;
	/** 是否自动添加 */
	readonly automaticallyAdded: boolean;
	/** 关联的工具引用 */
	readonly toolReferences?: readonly ChatRequestToolReferenceEntry[];
}

/** SCM历史项变量条目 - 引用版本控制提交 */
export interface ISCMHistoryItemVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'scmHistoryItem';
	readonly value: URI;
	/** 历史项数据 */
	readonly historyItem: ISCMHistoryItem;
}

/** SCM历史项变更变量条目 - 引用提交中的文件变更 */
export interface ISCMHistoryItemChangeVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'scmHistoryItemChange';
	readonly value: URI;
	readonly historyItem: ISCMHistoryItem;
}

/** SCM历史项变更范围变量条目 - 引用多个提交之间的变更 */
export interface ISCMHistoryItemChangeRangeVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'scmHistoryItemChangeRange';
	readonly value: URI;
	/** 起始变更 */
	readonly historyItemChangeStart: {
		readonly uri: URI;
		readonly historyItem: ISCMHistoryItem;
	};
	/** 结束变更 */
	readonly historyItemChangeEnd: {
		readonly uri: URI;
		readonly historyItem: ISCMHistoryItem;
	};
}

/**
 * 终端变量条目
 * 引用终端命令和输出
 */
export interface ITerminalVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'terminalCommand';
	readonly value: string;
	/** 终端资源URI */
	readonly resource: URI;
	/** 执行的命令 */
	readonly command: string;
	/** 命令输出 */
	readonly output?: string;
	/** 退出码 */
	readonly exitCode?: number;
}

/**
 * 调试变量条目
 * 引用调试会话中的变量
 */
export interface IDebugVariableEntry extends IBaseChatRequestVariableEntry {
	readonly kind: 'debugVariable';
	readonly value: string;
	/** 变量表达式 */
	readonly expression: string;
	/** 变量类型 */
	readonly type?: string;
}

/** 所有变量条目类型的联合类型 */
export type IChatRequestVariableEntry = IGenericChatRequestVariableEntry | IChatRequestImplicitVariableEntry | IChatRequestPasteVariableEntry
	| ISymbolVariableEntry | ICommandResultVariableEntry | IDiagnosticVariableEntry | IImageVariableEntry
	| IChatRequestToolEntry | IChatRequestToolSetEntry
	| IChatRequestDirectoryEntry | IChatRequestFileEntry | INotebookOutputVariableEntry | IElementVariableEntry
	| IPromptFileVariableEntry | IPromptTextVariableEntry
	| ISCMHistoryItemVariableEntry | ISCMHistoryItemChangeVariableEntry | ISCMHistoryItemChangeRangeVariableEntry | ITerminalVariableEntry
	| IChatRequestStringVariableEntry | IChatRequestWorkspaceVariableEntry | IDebugVariableEntry;

/** 变量条目工具命名空间 */
export namespace IChatRequestVariableEntry {

	/**
	 * 从变量条目获取URI
	 * @returns 如果条目包含URI则返回，否则返回undefined
	 */
	export function toUri(entry: IChatRequestVariableEntry): URI | undefined {
		return URI.isUri(entry.value)
			? entry.value
			: isLocation(entry.value)
				? entry.value.uri
				: undefined;
	}
}

// ===== 类型守卫函数 =====

/** 检查是否为隐式变量条目 */
export function isImplicitVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestImplicitVariableEntry {
	return obj.kind === 'implicit';
}

/** 检查是否为字符串变量条目 */
export function isStringVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestStringVariableEntry {
	return obj.kind === 'string';
}

/** 检查是否为终端变量条目 */
export function isTerminalVariableEntry(obj: IChatRequestVariableEntry): obj is ITerminalVariableEntry {
	return obj.kind === 'terminalCommand';
}

/** 检查是否为调试变量条目 */
export function isDebugVariableEntry(obj: IChatRequestVariableEntry): obj is IDebugVariableEntry {
	return obj.kind === 'debugVariable';
}

/** 检查是否为粘贴变量条目 */
export function isPasteVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestPasteVariableEntry {
	return obj.kind === 'paste';
}

/** 检查是否为工作区变量条目 */
export function isWorkspaceVariableEntry(obj: IChatRequestVariableEntry): obj is IChatRequestWorkspaceVariableEntry {
	return obj.kind === 'workspace';
}

/** 检查是否为图片变量条目 */
export function isImageVariableEntry(obj: IChatRequestVariableEntry): obj is IImageVariableEntry {
	return obj.kind === 'image';
}

/** 检查是否为笔记本输出变量条目 */
export function isNotebookOutputVariableEntry(obj: IChatRequestVariableEntry): obj is INotebookOutputVariableEntry {
	return obj.kind === 'notebookOutput';
}

/** 检查是否为元素变量条目 */
export function isElementVariableEntry(obj: IChatRequestVariableEntry): obj is IElementVariableEntry {
	return obj.kind === 'element';
}

/** 检查是否为诊断变量条目 */
export function isDiagnosticsVariableEntry(obj: IChatRequestVariableEntry): obj is IDiagnosticVariableEntry {
	return obj.kind === 'diagnostic';
}

/** 检查是否为文件变量条目 */
export function isChatRequestFileEntry(obj: IChatRequestVariableEntry): obj is IChatRequestFileEntry {
	return obj.kind === 'file';
}

/** 检查是否为提示文件变量条目 */
export function isPromptFileVariableEntry(obj: IChatRequestVariableEntry): obj is IPromptFileVariableEntry {
	return obj.kind === 'promptFile';
}

/** 检查是否为提示文本变量条目 */
export function isPromptTextVariableEntry(obj: IChatRequestVariableEntry): obj is IPromptTextVariableEntry {
	return obj.kind === 'promptText';
}

/** 检查对象是否为任意变量条目 */
export function isChatRequestVariableEntry(obj: unknown): obj is IChatRequestVariableEntry {
	const entry = obj as IChatRequestVariableEntry;
	return typeof entry === 'object' &&
		entry !== null &&
		typeof entry.id === 'string' &&
		typeof entry.name === 'string';
}

/** 检查是否为SCM历史项变量条目 */
export function isSCMHistoryItemVariableEntry(obj: IChatRequestVariableEntry): obj is ISCMHistoryItemVariableEntry {
	return obj.kind === 'scmHistoryItem';
}

/** 检查是否为SCM历史项变更变量条目 */
export function isSCMHistoryItemChangeVariableEntry(obj: IChatRequestVariableEntry): obj is ISCMHistoryItemChangeVariableEntry {
	return obj.kind === 'scmHistoryItemChange';
}

/** 检查是否为SCM历史项变更范围变量条目 */
export function isSCMHistoryItemChangeRangeVariableEntry(obj: IChatRequestVariableEntry): obj is ISCMHistoryItemChangeRangeVariableEntry {
	return obj.kind === 'scmHistoryItemChangeRange';
}

/** 检查是否为字符串隐式上下文值 */
export function isStringImplicitContextValue(value: unknown): value is StringChatContextValue {
	const asStringImplicitContextValue = value as Partial<StringChatContextValue>;
	return (
		typeof asStringImplicitContextValue === 'object' &&
		asStringImplicitContextValue !== null &&
		(typeof asStringImplicitContextValue.value === 'string' || typeof asStringImplicitContextValue.value === 'undefined') &&
		typeof asStringImplicitContextValue.name === 'string' &&
		ThemeIcon.isThemeIcon(asStringImplicitContextValue.icon) &&
		URI.isUri(asStringImplicitContextValue.uri)
	);
}

/**
 * 提示文件变量类型枚举
 */
export enum PromptFileVariableKind {
	/** 根指令文件 */
	Instruction = 'vscode.prompt.instructions.root',
	/** 指令引用 */
	InstructionReference = `vscode.prompt.instructions`,
	/** 提示文件 */
	PromptFile = 'vscode.prompt.file'
}

/**
 * 将URI转换为提示文件变量条目
 *
 * 变量ID格式：
 * - `vscode.prompt.instructions__<URI>`: 非根指令引用
 * - `vscode.prompt.instructions.root__<URI>`: 根指令引用
 * - `vscode.prompt.file__<URI>`: 提示文件引用
 *
 * @param uri 指向提示指令文件的资源URI
 * @param kind 提示文件变量类型
 * @param originLabel 来源标签
 * @param automaticallyAdded 是否自动添加
 * @param toolReferences 工具引用
 */
export function toPromptFileVariableEntry(uri: URI, kind: PromptFileVariableKind, originLabel?: string, automaticallyAdded = false, toolReferences?: ChatRequestToolReferenceEntry[]): IPromptFileVariableEntry {
	// ID以固定前缀开始，供Copilot扩展等依赖
	return {
		id: `${kind}__${uri.toString()}`,
		name: `prompt:${basename(uri)}`,
		value: uri,
		kind: 'promptFile',
		modelDescription: 'Prompt instructions file',
		isRoot: kind !== PromptFileVariableKind.InstructionReference,
		originLabel,
		toolReferences,
		automaticallyAdded
	};
}

/** 创建提示文本变量条目 */
export function toPromptTextVariableEntry(content: string, automaticallyAdded = false, toolReferences?: ChatRequestToolReferenceEntry[]): IPromptTextVariableEntry {
	return {
		id: `vscode.prompt.instructions.text`,
		name: `prompt:instructionsList`,
		value: content,
		kind: 'promptText',
		modelDescription: 'Prompt instructions list',
		automaticallyAdded,
		toolReferences
	};
}

/** 创建文件变量条目 */
export function toFileVariableEntry(uri: URI, range?: IRange): IChatRequestFileEntry {
	return {
		kind: 'file',
		value: range ? { uri, range } : uri,
		id: uri.toString() + (range?.toString() ?? ''),
		name: basename(uri),
	};
}

/** 创建工具变量条目 */
export function toToolVariableEntry(entry: IToolData, range?: IOffsetRange): IChatRequestToolEntry {
	return {
		kind: 'tool',
		id: entry.id,
		icon: ThemeIcon.isThemeIcon(entry.icon) ? entry.icon : undefined,
		name: entry.displayName,
		value: undefined,
		range
	};
}

/** 创建工具集变量条目 */
export function toToolSetVariableEntry(entry: ToolSet, range?: IOffsetRange): IChatRequestToolSetEntry {
	return {
		kind: 'toolset',
		id: entry.id,
		icon: entry.icon,
		name: entry.referenceName,
		value: Array.from(entry.getTools()).map(t => toToolVariableEntry(t)),
		range
	};
}

/**
 * 聊天请求变量集合类
 * 管理一组唯一的变量条目
 */
export class ChatRequestVariableSet {
	/** 已添加的ID集合（用于去重） */
	private _ids = new Set<string>();
	/** 变量条目列表 */
	private _entries: IChatRequestVariableEntry[] = [];

	constructor(entries?: IChatRequestVariableEntry[]) {
		if (entries) {
			this.add(...entries);
		}
	}

	/** 添加变量条目（自动去重） */
	public add(...entry: IChatRequestVariableEntry[]): void {
		for (const e of entry) {
			if (!this._ids.has(e.id)) {
				this._ids.add(e.id);
				this._entries.push(e);
			}
		}
	}

	/** 在开头插入变量条目 */
	public insertFirst(entry: IChatRequestVariableEntry): void {
		if (!this._ids.has(entry.id)) {
			this._ids.add(entry.id);
			this._entries.unshift(entry);
		}
	}

	/** 移除变量条目 */
	public remove(entry: IChatRequestVariableEntry): void {
		this._ids.delete(entry.id);
		this._entries = this._entries.filter(e => e.id !== entry.id);
	}

	/** 检查是否包含指定条目 */
	public has(entry: IChatRequestVariableEntry): boolean {
		return this._ids.has(entry.id);
	}

	/** 返回条目数组的副本 */
	public asArray(): IChatRequestVariableEntry[] {
		return this._entries.slice(0);
	}

	/** 获取条目数量 */
	public get length(): number {
		return this._entries.length;
	}
}
