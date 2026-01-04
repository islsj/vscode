/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天上下文模块
 *
 * 本文件定义了聊天上下文提供者的接口：
 * - IChatContextItem - 上下文项接口
 * - IChatContextSupport - 上下文支持能力接口
 * - IChatContextProvider - 上下文提供者接口
 *
 * 上下文提供者允许扩展向聊天提供额外的上下文信息
 */

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { ThemeIcon } from '../../../../../base/common/themables.js';
import { URI } from '../../../../../base/common/uri.js';

/** 聊天上下文项接口 */
export interface IChatContextItem {
	/** 图标 */
	icon: ThemeIcon;
	/** 标签 */
	label: string;
	/** 模型描述 */
	modelDescription?: string;
	/** 句柄 */
	handle: number;
	/** 值 */
	value?: string;
}

/** 上下文支持能力接口 */
export interface IChatContextSupport {
	/** 是否支持资源 */
	supportsResource: boolean;
	/** 是否支持解析 */
	supportsResolve: boolean;
}

/** 聊天上下文提供者接口 */
export interface IChatContextProvider {
	/** 提供聊天上下文 */
	provideChatContext(options: {}, token: CancellationToken): Promise<IChatContextItem[]>;
	/** 为资源提供聊天上下文 */
	provideChatContextForResource?(resource: URI, withValue: boolean, token: CancellationToken): Promise<IChatContextItem | undefined>;
	/** 解析聊天上下文 */
	resolveChatContext?(context: IChatContextItem, token: CancellationToken): Promise<IChatContextItem>;
}
