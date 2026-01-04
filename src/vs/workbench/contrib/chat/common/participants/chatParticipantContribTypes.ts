/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天参与者贡献类型模块
 *
 * 本文件定义了聊天参与者和命令的贡献点类型：
 * - IRawChatCommandContribution - 原始命令贡献接口
 * - IRawChatParticipantContribution - 原始参与者贡献接口
 *
 * 这些类型用于解析 package.json 中的聊天参与者贡献
 */

import { ChatModeKind, RawChatParticipantLocation } from '../constants.js';

/**
 * 原始聊天命令贡献接口
 * 对应 package.json 中的命令贡献点
 */
export interface IRawChatCommandContribution {
	/** 命令名称 */
	name: string;
	/** 命令描述 */
	description: string;
	/** 示例请求 */
	sampleRequest?: string;
	/** 是否粘性（保持选中状态） */
	isSticky?: boolean;
	/** 启用条件 */
	when?: string;
	/** 消歧义信息 */
	disambiguation?: { category: string; categoryName?: string /** Deprecated */; description: string; examples: string[] }[];
}

/**
 * 原始聊天参与者贡献接口
 * 对应 package.json 中的参与者贡献点
 */
export interface IRawChatParticipantContribution {
	/** 参与者ID */
	id: string;
	/** 参与者名称 */
	name: string;
	/** 完整名称 */
	fullName: string;
	/** 启用条件 */
	when?: string;
	/** 描述 */
	description?: string;
	/** 是否为默认参与者 */
	isDefault?: boolean;
	/** 是否粘性 */
	isSticky?: boolean;
	/** 示例请求 */
	sampleRequest?: string;
	/** 命令列表 */
	commands?: IRawChatCommandContribution[];
	/** 支持的位置 */
	locations?: RawChatParticipantLocation[];
	/** 支持的模式（仅对面板位置的默认参与者有效） */
	modes?: ChatModeKind[];
	/** 消歧义信息 */
	disambiguation?: { category: string; categoryName?: string /** Deprecated */; description: string; examples: string[] }[];
}

/** Claude Assistant 的聊天提供者ID */
export const CHAT_PROVIDER_ID = 'claude';
