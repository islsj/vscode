/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 聊天操作上下文模块
 *
 * 本文件定义了聊天视图标题栏操作的上下文接口：
 * - IChatViewTitleActionContext - 标题栏操作上下文
 * - isChatViewTitleActionContext - 类型守卫函数
 *
 * 用于在标题栏菜单操作中传递聊天会话信息
 */

import { MarshalledId } from '../../../../../base/common/marshallingIds.js';
import { URI } from '../../../../../base/common/uri.js';

/**
 * 聊天视图标题栏操作上下文接口
 * 用于在菜单操作中标识当前聊天会话
 */
export interface IChatViewTitleActionContext {
	/** 序列化标识符 */
	readonly $mid: MarshalledId.ChatViewContext;
	/** 会话资源URI */
	readonly sessionResource: URI;
}

/**
 * 类型守卫：检查对象是否为聊天视图标题操作上下文
 * @param obj 待检查对象
 */
export function isChatViewTitleActionContext(obj: unknown): obj is IChatViewTitleActionContext {
	return !!obj &&
		URI.isUri((obj as IChatViewTitleActionContext).sessionResource)
		&& (obj as IChatViewTitleActionContext).$mid === MarshalledId.ChatViewContext;
}
