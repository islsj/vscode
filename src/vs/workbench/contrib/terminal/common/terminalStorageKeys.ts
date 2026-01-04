/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 终端存储键模块
 *
 * 本文件定义了终端数据持久化使用的存储键
 */

/** 终端存储键枚举 */
export const enum TerminalStorageKeys {
	/** 建议的渲染器类型 */
	SuggestedRendererType = 'terminal.integrated.suggestedRendererType',
	/** 标签列表水平宽度 */
	TabsListWidthHorizontal = 'tabs-list-width-horizontal',
	/** 标签列表垂直宽度 */
	TabsListWidthVertical = 'tabs-list-width-vertical',
	/** 是否显示详细标签 */
	TabsShowDetailed = 'terminal.integrated.tabs.showDetailed',
	/** 已弃用的环境变量集合 */
	DeprecatedEnvironmentVariableCollections = 'terminal.integrated.environmentVariableCollections',
	/** 环境变量集合V2 */
	EnvironmentVariableCollections = 'terminal.integrated.environmentVariableCollectionsV2',
	/** 终端缓冲区状态 */
	TerminalBufferState = 'terminal.integrated.bufferState',
	/** 终端布局信息 */
	TerminalLayoutInfo = 'terminal.integrated.layoutInfo',
	/** 固定的最近命令前缀 */
	PinnedRecentCommandsPrefix = 'terminal.pinnedRecentCommands',
	/** 终端建议大小 */
	TerminalSuggestSize = 'terminal.integrated.suggestSize',
}
