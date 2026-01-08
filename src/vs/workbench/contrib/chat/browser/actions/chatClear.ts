/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatClear.ts - 清空聊天编辑器模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件提供了清空聊天编辑器的功能。
 * 当用户想要开始一个新的聊天会话时，可以使用此功能清空当前的聊天内容。
 *
 * 【核心功能】
 * - clearChatEditor(): 清空聊天编辑器，创建新的聊天会话
 *
 * 【使用场景】
 * 1. 用户点击"新建聊天"按钮
 * 2. 用户执行"清空聊天"命令
 * 3. 程序化地重置聊天状态
 *
 * 【VS Code 编辑器系统简介】
 * VS Code 的编辑器系统基于以下概念：
 * - EditorInput: 编辑器的数据模型，描述"打开的是什么"
 * - Editor: 编辑器的 UI 组件，负责渲染
 * - EditorService: 管理编辑器的打开、关闭、替换等操作
 *
 * ChatEditorInput 是聊天编辑器的输入类型，
 * 它继承了 VS Code 的编辑器系统，使聊天可以像文件一样在编辑器中打开。
 *
 * 【学习要点】
 * 1. 如何使用 EditorService 替换编辑器
 * 2. 如何处理不同的 URI scheme
 * 3. 如何生成唯一标识符（UUID）
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// Schemas: 定义了 VS Code 中各种 URI scheme 的常量
// 例如：file, untitled, vscode, vscode-remote 等
// vscodeLocalChatSession 是本地聊天会话的 scheme
import { Schemas } from '../../../../../base/common/network.js';

// generateUuid: 生成通用唯一标识符（UUID）
// UUID 是一个 128 位的数字，用于唯一标识资源
// 格式：xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
import { generateUuid } from '../../../../../base/common/uuid.js';

// ServicesAccessor: 服务访问器，用于依赖注入
// 通过它可以获取 VS Code 的各种服务
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';

// IEditorService: 编辑器服务接口
// 提供编辑器的打开、关闭、替换、查找等功能
// 这是 VS Code 编辑器系统的核心服务之一
import { IEditorService } from '../../../../services/editor/common/editorService.js';

// IChatEditorOptions: 聊天编辑器选项接口
// 定义了打开聊天编辑器时可以传递的选项
import { IChatEditorOptions } from '../widgetHosts/editor/chatEditor.js';

// ChatEditorInput: 聊天编辑器输入类
// 是 EditorInput 的子类，专门用于聊天编辑器
// 包含聊天会话的资源 URI、会话 ID 等信息
import { ChatEditorInput } from '../widgetHosts/editor/chatEditorInput.js';

// ============================================================================
// 导出函数 - Exported Function
// ============================================================================

/**
 * clearChatEditor() - 清空聊天编辑器
 *
 * 【功能说明】
 * 此函数用于清空当前的聊天编辑器，创建一个新的空白聊天会话。
 * 它通过替换编辑器输入来实现"清空"效果，而不是直接修改现有会话。
 *
 * 【设计思路】
 * 为什么用"替换"而不是"清空"？
 * 1. 保持聊天历史的完整性（旧会话不会丢失）
 * 2. 支持"撤销"操作（可以通过历史记录找回）
 * 3. 符合 VS Code 的编辑器模型（每个会话是独立的输入）
 *
 * 【执行流程】
 * 1. 获取编辑器服务
 * 2. 确定要清空的聊天编辑器输入
 * 3. 根据会话类型生成新的资源 URI
 * 4. 使用编辑器服务替换当前编辑器
 *
 * @param accessor - 服务访问器，用于获取 EditorService
 * @param chatEditorInput - 可选，要清空的聊天编辑器输入
 *                          如果不提供，会使用当前活动的聊天编辑器
 */
export async function clearChatEditor(accessor: ServicesAccessor, chatEditorInput?: ChatEditorInput): Promise<void> {
	// ========== 步骤1: 获取编辑器服务 ==========
	// IEditorService 是 VS Code 编辑器系统的核心服务
	// 它管理所有打开的编辑器，提供打开、关闭、替换等操作
	const editorService = accessor.get(IEditorService);

	// ========== 步骤2: 确定要清空的编辑器输入 ==========
	// 如果没有传入 chatEditorInput，尝试获取当前活动的编辑器
	if (!chatEditorInput) {
		// activeEditor 返回当前聚焦的编辑器输入
		const editorInput = editorService.activeEditor;
		// 使用 instanceof 检查是否是聊天编辑器
		// 如果是，转换类型；如果不是，设为 undefined
		chatEditorInput = editorInput instanceof ChatEditorInput ? editorInput : undefined;
	}

	// ========== 步骤3: 执行清空操作 ==========
	// 只有当输入是 ChatEditorInput 时才执行
	if (chatEditorInput instanceof ChatEditorInput) {

		// ---------- 生成新的资源 URI ----------
		// 根据当前会话的类型决定如何生成新 URI
		//
		// 情况1: 贡献的会话（contributed session）
		//   - sessionResource 存在
		//   - scheme 不是 vscodeLocalChatSession
		//   - 这种情况下，保持 scheme 不变，只更改路径
		//   - 例如：从 vscode-chat:/session/abc 变为 vscode-chat:/untitled-<uuid>
		//
		// 情况2: 本地会话
		//   - sessionResource 不存在，或 scheme 是 vscodeLocalChatSession
		//   - 使用 ChatEditorInput.getNewEditorUri() 生成标准的新 URI
		const resource = chatEditorInput.sessionResource && chatEditorInput.sessionResource.scheme !== Schemas.vscodeLocalChatSession
			? chatEditorInput.sessionResource.with({ path: `/untitled-${generateUuid()}` })
			: ChatEditorInput.getNewEditorUri();

		// ---------- 查找编辑器所在的组 ----------
		// VS Code 支持多编辑器组（分割视图）
		// 同一个编辑器只能在一个组中打开
		// findEditors 返回所有匹配的编辑器标识符（包含 groupId）
		const identifier = editorService.findEditors(chatEditorInput.resource)[0];

		// ---------- 替换编辑器 ----------
		// replaceEditors 是批量替换操作
		// 参数1: 替换配置数组
		//   - editor: 要被替换的编辑器
		//   - replacement: 新编辑器的配置
		//     - resource: 新资源的 URI
		//     - options: 编辑器选项
		//       - pinned: true 表示固定标签页（不会被其他标签页替换）
		// 参数2: 目标编辑器组的 ID
		await editorService.replaceEditors([{
			editor: chatEditorInput,
			replacement: { resource, options: { pinned: true } satisfies IChatEditorOptions }
		}], identifier.groupId);
	}
}
