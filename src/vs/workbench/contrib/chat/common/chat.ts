/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Chat模块 - 核心工具函数
 *
 * 本文件提供Chat功能的通用工具函数：
 * 1. checkModeOption - 检查聊天模式选项
 * 2. migrateLegacyTerminalToolSpecificData - 迁移旧版终端工具数据格式
 * 3. awaitStatsForSession - 等待并获取会话统计信息
 */

import { ResourceSet } from '../../../../base/common/map.js';
import { chatEditingSessionIsReady } from './editing/chatEditingService.js';
import { IChatModel } from './model/chatModel.js';
import { isLegacyChatTerminalToolInvocationData, type IChatSessionStats, type IChatTerminalToolInvocationData, type ILegacyChatTerminalToolInvocationData } from './chatService/chatService.js';
import { ChatModeKind } from './constants.js';

/**
 * 检查聊天模式选项
 * 根据当前模式评估选项值
 * @param mode 当前聊天模式（Ask/Edit/Agent）
 * @param option 选项值，可以是布尔值、函数或undefined
 * @returns 评估后的布尔值或undefined
 */
export function checkModeOption(mode: ChatModeKind, option: boolean | ((mode: ChatModeKind) => boolean) | undefined): boolean | undefined {
	if (option === undefined) {
		return undefined;
	}
	if (typeof option === 'function') {
		return option(mode);
	}
	return option;
}

/**
 * 迁移旧版终端工具数据格式
 * 将旧的API数据结构转换为新格式，确保向后兼容
 *
 * @deprecated 这是旧的API格式，我们需要支持一段时间以避免破坏现有的聊天记录
 * @param data 终端工具调用数据（旧版或新版格式）
 * @returns 新版格式的终端工具调用数据
 */
export function migrateLegacyTerminalToolSpecificData(data: IChatTerminalToolInvocationData | ILegacyChatTerminalToolInvocationData): IChatTerminalToolInvocationData {
	if (isLegacyChatTerminalToolInvocationData(data)) {
		data = {
			kind: 'terminal',
			commandLine: {
				original: data.command,
				toolEdited: undefined,
				userEdited: undefined
			},
			language: data.language
		} satisfies IChatTerminalToolInvocationData;
	}
	return data;
}

/**
 * 等待并获取聊天会话的统计信息
 * 统计编辑会话中的文件变更情况（新增行数、删除行数、涉及文件数）
 *
 * @param model 聊天模型实例
 * @returns 会话统计信息，如果没有编辑会话或没有变更则返回undefined
 */
export async function awaitStatsForSession(model: IChatModel): Promise<IChatSessionStats | undefined> {
	// 如果没有编辑会话，直接返回
	if (!model.editingSession) {
		return undefined;
	}

	// 等待编辑会话准备就绪
	await chatEditingSessionIsReady(model.editingSession);
	// 等待所有条目的差异信息计算完成
	await Promise.all(model.editingSession.entries.get().map(entry => entry.getDiffInfo?.()));

	// 获取所有差异条目
	const diffs = model.editingSession.entries.get();
	// 统计所有文件的变更：文件URI集合、新增行数、删除行数
	const reduceResult = diffs.reduce((acc, diff) => {
		acc.fileUris.add(diff.originalURI);           // 记录涉及的文件
		acc.added += diff.linesAdded?.get() ?? 0;     // 累计新增行数
		acc.removed += diff.linesRemoved?.get() ?? 0; // 累计删除行数
		return acc;
	}, { fileUris: new ResourceSet(), added: 0, removed: 0 });

	// 只有当有文件变更且有行数变化时才返回统计信息
	if (reduceResult.fileUris.size > 0 && (reduceResult.added > 0 || reduceResult.removed > 0)) {
		return {
			fileCount: reduceResult.fileUris.size,  // 涉及的文件数量
			added: reduceResult.added,               // 新增的总行数
			removed: reduceResult.removed            // 删除的总行数
		};
	}
	return undefined;
}
