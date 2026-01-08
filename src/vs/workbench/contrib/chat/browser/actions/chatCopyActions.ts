/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatCopyActions.ts - 聊天复制操作模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了聊天内容的复制操作。
 * 用户可以复制单个消息、整个会话或数学公式的源代码。
 *
 * 【核心功能】
 * 1. CopyAllAction - 复制整个聊天会话的所有内容
 * 2. CopyItemAction - 复制单个聊天消息（请求或响应）
 * 3. CopyKatexMathSourceAction - 复制 LaTeX 数学公式的源代码
 *
 * 【菜单位置】
 * 这些操作注册到 MenuId.ChatContext（聊天上下文菜单）
 * 用户右键点击聊天消息时会显示这些选项
 *
 * 【学习要点】
 * 1. 如何实现右键上下文菜单操作
 * 2. 如何使用剪贴板服务
 * 3. 如何处理 DOM 选择和 KaTeX 数学公式
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// dom: DOM 操作工具库
import * as dom from '../../../../../base/browser/dom.js';
// ServicesAccessor: 服务访问器
import { ServicesAccessor } from '../../../../../editor/browser/editorExtensions.js';
// localize2: 国际化函数
import { localize2 } from '../../../../../nls.js';
// Action2/MenuId/registerAction2: 操作系统核心组件
import { Action2, MenuId, registerAction2 } from '../../../../../platform/actions/common/actions.js';
// IClipboardService: 剪贴板服务
import { IClipboardService } from '../../../../../platform/clipboard/common/clipboardService.js';
// KaTeX 容器相关常量（用于数学公式渲染）
import { katexContainerClassName, katexContainerLatexAttributeName } from '../../../markdown/common/markedKatexExtension.js';
// 聊天上下文键
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';
// 聊天视图模型相关类型
import { IChatRequestViewModel, IChatResponseViewModel, isChatTreeItem, isRequestVM, isResponseVM } from '../../common/model/chatViewModel.js';
// 聊天树项和小部件服务
import { ChatTreeItem, IChatWidgetService } from '../chat.js';
// 聊天分类和序列化函数
import { CHAT_CATEGORY, stringifyItem } from './chatActions.js';

// ============================================================================
// 注册函数 - Registration Function
// ============================================================================

/**
 * registerChatCopyActions() - 注册所有聊天复制操作
 *
 * 这个函数在模块初始化时被调用，注册所有复制相关的操作
 */
export function registerChatCopyActions() {

	// ========== CopyAllAction - 复制全部 ==========
	/**
	 * 复制整个聊天会话的所有内容到剪贴板
	 *
	 * 【使用场景】
	 * - 用户想要保存整个对话记录
	 * - 用户想要分享对话内容
	 *
	 * 【实现细节】
	 * - 遍历所有聊天项（请求和响应）
	 * - 过滤掉被安全过滤的响应
	 * - 使用 stringifyItem 将每个项转换为文本
	 * - 用双换行符连接所有内容
	 */
	registerAction2(class CopyAllAction extends Action2 {
		constructor() {
			super({
				// 命令 ID
				id: 'workbench.action.chat.copyAll',
				// 命令标题
				title: localize2('interactive.copyAll.label', "Copy All"),
				// 不在命令面板显示
				f1: false,
				// 命令分类
				category: CHAT_CATEGORY,
				// 菜单配置：添加到聊天上下文菜单
				menu: {
					id: MenuId.ChatContext,
					// 只在响应未被过滤时显示
					when: ChatContextKeys.responseIsFiltered.negate(),
					// 放在 copy 分组
					group: 'copy',
				}
			});
		}

		/**
		 * run() - 执行复制全部操作
		 */
		run(accessor: ServicesAccessor, context?: ChatTreeItem) {
			// 获取剪贴板服务
			const clipboardService = accessor.get(IClipboardService);
			// 获取聊天小部件服务
			const chatWidgetService = accessor.get(IChatWidgetService);

			// 确定要操作的聊天小部件
			// 优先使用上下文中指定的会话，否则使用最后聚焦的小部件
			const widget = (context?.sessionResource && chatWidgetService.getWidgetBySessionResource(context.sessionResource)) || chatWidgetService.lastFocusedWidget;

			if (widget) {
				const viewModel = widget.viewModel;
				// 将所有聊天项转换为文本
				const sessionAsText = viewModel?.getItems()
					// 过滤：只保留请求和未被过滤的响应
					.filter((item): item is (IChatRequestViewModel | IChatResponseViewModel) => isRequestVM(item) || (isResponseVM(item) && !item.errorDetails?.responseIsFiltered))
					// 转换：将每个项序列化为文本
					.map(item => stringifyItem(item))
					// 连接：用双换行符分隔
					.join('\n\n');

				// 写入剪贴板
				if (sessionAsText) {
					clipboardService.writeText(sessionAsText);
				}
			}
		}
	});

	// ========== CopyItemAction - 复制单项 ==========
	/**
	 * 复制单个聊天消息（请求或响应）
	 *
	 * 【智能复制逻辑】
	 * - 如果用户有文本选择，复制选中的文本
	 * - 如果没有选择，复制整个消息
	 */
	registerAction2(class CopyItemAction extends Action2 {
		constructor() {
			super({
				// 命令 ID
				id: 'workbench.action.chat.copyItem',
				// 命令标题
				title: localize2('interactive.copyItem.label', "Copy"),
				// 不在命令面板显示
				f1: false,
				// 命令分类
				category: CHAT_CATEGORY,
				// 菜单配置
				menu: {
					id: MenuId.ChatContext,
					when: ChatContextKeys.responseIsFiltered.negate(),
					group: 'copy',
				}
			});
		}

		/**
		 * run() - 执行复制单项操作
		 */
		async run(accessor: ServicesAccessor, ...args: unknown[]) {
			// 获取服务
			const chatWidgetService = accessor.get(IChatWidgetService);
			const clipboardService = accessor.get(IClipboardService);

			const widget = chatWidgetService.lastFocusedWidget;

			// 确定要复制的项
			let item = args[0] as ChatTreeItem | undefined;
			if (!isChatTreeItem(item)) {
				// 如果参数不是聊天项，获取当前聚焦的项
				item = widget?.getFocus();
				if (!item) {
					return;
				}
			}

			// ---------- 智能复制逻辑 ----------
			// 如果有文本选择，且焦点在小部件内，复制选中的文本
			// 否则，复制整个项的内容
			const nativeSelection = dom.getActiveWindow().getSelection();
			const selectedText = nativeSelection?.toString();

			// 检查是否有选择且焦点在聊天小部件内
			if (widget && selectedText && selectedText.length > 0 && dom.isAncestor(dom.getActiveElement(), widget.domNode)) {
				// 复制选中的文本
				await clipboardService.writeText(selectedText);
				return;
			}

			// 没有选择时，序列化并复制整个项
			const text = stringifyItem(item, false);
			await clipboardService.writeText(text);
		}
	});

	// ========== CopyKatexMathSourceAction - 复制数学公式源码 ==========
	/**
	 * 复制 LaTeX 数学公式的源代码
	 *
	 * 【功能说明】
	 * 当 AI 响应包含数学公式时，VS Code 使用 KaTeX 渲染这些公式。
	 * 用户可能想要复制原始的 LaTeX 源代码，而不是渲染后的显示。
	 *
	 * 【KaTeX 说明】
	 * KaTeX 是一个快速的 LaTeX 数学公式渲染库
	 * 公式的源代码存储在容器元素的 data 属性中
	 */
	registerAction2(class CopyKatexMathSourceAction extends Action2 {
		constructor() {
			super({
				// 命令 ID
				id: 'workbench.action.chat.copyKatexMathSource',
				// 命令标题
				title: localize2('chat.copyKatexMathSource.label', "Copy Math Source"),
				// 不在命令面板显示
				f1: false,
				// 命令分类
				category: CHAT_CATEGORY,
				// 菜单配置：只在 KaTeX 元素上显示
				menu: {
					id: MenuId.ChatContext,
					group: 'copy',
					// 只有当焦点在 KaTeX 数学元素上时才显示
					when: ChatContextKeys.isKatexMathElement,
				}
			});
		}

		/**
		 * run() - 执行复制数学源码操作
		 */
		async run(accessor: ServicesAccessor, ...args: unknown[]) {
			// 获取服务
			const chatWidgetService = accessor.get(IChatWidgetService);
			const clipboardService = accessor.get(IClipboardService);

			const widget = chatWidgetService.lastFocusedWidget;

			// 确定聊天项
			let item = args[0] as ChatTreeItem | undefined;
			if (!isChatTreeItem(item)) {
				item = widget?.getFocus();
				if (!item) {
					return;
				}
			}

			// ---------- 查找 KaTeX 元素 ----------
			// 尝试从选择或活动元素中找到 KaTeX 元素
			let selectedElement: Node | null = null;

			// 如果有选择，且焦点在小部件内，提取内部的 KaTeX 元素
			const activeElement = dom.getActiveElement();
			const nativeSelection = dom.getActiveWindow().getSelection();
			if (widget && nativeSelection && nativeSelection.rangeCount > 0 && dom.isAncestor(activeElement, widget.domNode)) {
				// 获取选择范围
				const range = nativeSelection.getRangeAt(0);
				// 获取选择的公共祖先容器
				selectedElement = range.commonAncestorContainer;

				// 如果是文本节点，获取其父元素
				if (selectedElement.nodeType === Node.TEXT_NODE) {
					selectedElement = selectedElement.parentElement;
				}
			}

			// 如果没有从选择中找到，回退到从活动元素查询
			if (!selectedElement) {
				// eslint-disable-next-line no-restricted-syntax
				selectedElement = activeElement?.querySelector(`.${katexContainerClassName}`) ?? null;
			}

			// ---------- 提取 LaTeX 源代码 ----------
			// 找到最近的 KaTeX 容器元素
			const katexElement = dom.isHTMLElement(selectedElement) ? selectedElement.closest(`.${katexContainerClassName}`) : null;
			// 从容器的 data 属性中获取 LaTeX 源代码
			const latexSource = katexElement?.getAttribute(katexContainerLatexAttributeName) || '';

			// 如果找到源代码，写入剪贴板
			if (latexSource) {
				await clipboardService.writeText(latexSource);
			}
		}
	});
}
