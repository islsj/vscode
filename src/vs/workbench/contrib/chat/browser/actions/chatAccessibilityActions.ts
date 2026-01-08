/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatAccessibilityActions.ts - 聊天无障碍操作模块
 * ============================================================================
 *
 * 【文件用途】
 * 本文件定义了 Chat 功能的无障碍（Accessibility）相关操作。
 * 主要为使用屏幕阅读器的用户提供支持，让他们能够通过键盘操作聊天确认对话框。
 *
 * 【核心功能】
 * - AnnounceChatConfirmationAction: 聚焦到聊天确认对话框的操作
 *
 * 【VS Code Action 系统基础知识】
 * 在 VS Code 中，用户的操作（如菜单点击、快捷键）都会触发 Action。
 * Action2 是定义这些操作的基类，包含：
 * - id: 操作的唯一标识符
 * - title: 显示给用户的标题
 * - keybinding: 快捷键绑定
 * - precondition: 操作可用的前提条件
 * - run(): 执行操作的逻辑
 *
 * 【学习要点】
 * 1. 如何创建一个 VS Code Action
 * 2. 如何使用 ARIA alert 进行屏幕阅读器通知
 * 3. 如何通过 ContextKey 控制操作的可用性
 * 4. 如何查询 DOM 元素并聚焦
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// alert() 函数用于向屏幕阅读器发送通知消息
// 这是 ARIA (Accessible Rich Internet Applications) 规范的一部分
// 当调用 alert() 时，屏幕阅读器会立即朗读传入的文本
import { alert } from '../../../../../base/browser/ui/aria/aria.js';

// localize() 函数用于国际化（i18n）
// 它会根据用户的语言设置返回对应的翻译文本
// 参数1: 翻译键名（用于在翻译文件中查找）
// 参数2: 默认的英文文本（当找不到翻译时使用）
import { localize } from '../../../../../nls.js';

// Action2 是 VS Code 中定义命令/操作的基类
// registerAction2() 用于将 Action 注册到系统中，使其可以被调用
import { Action2, registerAction2 } from '../../../../../platform/actions/common/actions.js';

// ServicesAccessor 是依赖注入（DI）的访问器
// 通过它可以获取 VS Code 的各种服务（Service）
// 这是 VS Code 实现控制反转（IoC）的核心机制
import { ServicesAccessor } from '../../../../../platform/instantiation/common/instantiation.js';

// KeybindingWeight 定义快捷键的优先级权重
// 当多个快捷键冲突时，权重高的优先执行
// WorkbenchContrib 表示这是工作区贡献级别的权重
import { KeybindingWeight } from '../../../../../platform/keybinding/common/keybindingsRegistry.js';

// KeyCode 和 KeyMod 用于定义快捷键
// KeyCode: 具体的按键（如 KeyA, KeyB, Enter 等）
// KeyMod: 修饰键（如 Ctrl, Shift, Alt, Cmd）
import { KeyCode, KeyMod } from '../../../../../base/common/keyCodes.js';

// IChatWidgetService 是聊天小部件的服务接口
// 通过它可以获取当前活跃的聊天小部件、管理聊天会话等
import { IChatWidgetService } from '../chat.js';

// ChatContextKeys 定义了聊天功能相关的上下文键
// 上下文键用于控制 UI 元素的显示/隐藏和命令的可用性
import { ChatContextKeys } from '../../common/actions/chatContextKeys.js';

// isResponseVM() 是一个类型守卫函数
// 用于判断一个聊天项是否是 AI 的响应（而不是用户的请求）
import { isResponseVM } from '../../common/model/chatViewModel.js';

// CONTEXT_ACCESSIBILITY_MODE_ENABLED 是一个上下文键
// 当用户启用了无障碍模式时，这个键的值为 true
import { CONTEXT_ACCESSIBILITY_MODE_ENABLED } from '../../../../../platform/accessibility/common/accessibility.js';

// ============================================================================
// 常量定义 - Constants
// ============================================================================

/**
 * 操作 ID：聚焦聊天确认对话框
 *
 * 【命名规范】
 * VS Code 的 Action ID 通常遵循以下格式：
 * workbench.action.<功能模块>.<操作名称>
 *
 * 这个 ID 会在以下场景中使用：
 * 1. 用户通过命令面板（Ctrl+Shift+P）搜索命令
 * 2. 通过 keybindings.json 自定义快捷键
 * 3. 扩展通过 API 调用命令
 */
export const ACTION_ID_FOCUS_CHAT_CONFIRMATION = 'workbench.action.chat.focusConfirmation';

// ============================================================================
// Action 定义 - Action Definition
// ============================================================================

/**
 * AnnounceChatConfirmationAction - 聚焦聊天确认对话框的操作
 *
 * 【功能说明】
 * 当 AI 助手需要用户确认某个操作时（比如执行危险命令），
 * 会弹出一个确认对话框。对于使用屏幕阅读器的用户来说，
 * 他们可能无法直观地看到这个对话框。
 *
 * 这个 Action 的作用是：
 * 1. 查找当前是否有需要确认的对话框
 * 2. 如果有，将焦点移动到该对话框上
 * 3. 如果没有，通过屏幕阅读器通知用户
 *
 * 【继承关系】
 * AnnounceChatConfirmationAction extends Action2
 * Action2 是所有命令/操作的基类
 */
class AnnounceChatConfirmationAction extends Action2 {

	/**
	 * 构造函数 - 配置 Action 的元数据
	 *
	 * 【设计模式】
	 * VS Code 使用声明式配置，在构造函数中通过 super() 传递配置对象。
	 * 这种模式的好处是：
	 * 1. 配置集中管理，易于阅读
	 * 2. 支持静态分析和类型检查
	 * 3. 便于序列化和反序列化
	 */
	constructor() {
		super({
			// ========== 基本信息 ==========

			// id: 操作的唯一标识符
			// 用于命令面板搜索、快捷键绑定、API 调用等
			id: ACTION_ID_FOCUS_CHAT_CONFIRMATION,

			// title: 操作的显示标题
			// value: 本地化后的文本（会根据用户语言显示）
			// original: 原始英文文本（用于调试和日志）
			title: { value: localize('focusChatConfirmation', 'Focus Chat Confirmation'), original: 'Focus Chat Confirmation' },

			// category: 命令所属的分类
			// 在命令面板中，命令会按分类分组显示
			// 例如：Chat: Focus Chat Confirmation
			category: { value: localize('chat.category', 'Chat'), original: 'Chat' },

			// ========== 可用性控制 ==========

			// precondition: 前提条件
			// 只有当这个条件为 true 时，操作才可用
			// ChatContextKeys.enabled 表示聊天功能已启用
			precondition: ChatContextKeys.enabled,

			// f1: 是否在命令面板（F1/Ctrl+Shift+P）中显示
			// true 表示用户可以通过命令面板找到并执行这个操作
			f1: true,

			// ========== 快捷键配置 ==========

			// keybinding: 快捷键绑定配置
			keybinding: {
				// weight: 快捷键权重
				// 当多个命令绑定到同一个快捷键时，权重高的优先
				// KeybindingWeight.WorkbenchContrib 是工作区贡献级别（较高优先级）
				weight: KeybindingWeight.WorkbenchContrib,

				// primary: 主快捷键
				// KeyMod.CtrlCmd: Ctrl (Windows/Linux) 或 Cmd (Mac)
				// KeyMod.Shift: Shift 键
				// KeyCode.KeyA: A 键
				// 组合起来就是 Ctrl+Shift+A (Windows) 或 Cmd+Shift+A (Mac)
				primary: KeyMod.CtrlCmd | KeyCode.KeyA | KeyMod.Shift,

				// when: 快捷键生效的条件
				// CONTEXT_ACCESSIBILITY_MODE_ENABLED: 只在无障碍模式启用时生效
				// 这避免了与其他快捷键冲突（如全选 Ctrl+A）
				when: CONTEXT_ACCESSIBILITY_MODE_ENABLED
			}
		});
	}

	/**
	 * run() - 执行操作的核心逻辑
	 *
	 * 【参数说明】
	 * @param accessor - ServicesAccessor，用于获取 VS Code 服务
	 *                   这是依赖注入的关键，通过它可以访问任何已注册的服务
	 *
	 * 【执行流程】
	 * 1. 获取 ChatWidgetService
	 * 2. 查找需要用户输入的聊天小部件
	 * 3. 在小部件中查找确认对话框
	 * 4. 聚焦对话框或通知用户没有待确认项
	 */
	async run(accessor: ServicesAccessor): Promise<void> {
		// ========== 步骤1: 获取服务 ==========
		// accessor.get() 是依赖注入的核心方法
		// 传入服务的接口标识符（如 IChatWidgetService），返回服务实例
		const chatWidgetService = accessor.get(IChatWidgetService);

		// ========== 步骤2: 查找需要输入的聊天小部件 ==========
		// getAllWidgets() 返回所有活跃的聊天小部件
		// find() 查找第一个满足条件的小部件
		// requestNeedsInput.get() 检查是否有待处理的用户输入请求
		const pendingWidget = chatWidgetService.getAllWidgets().find(widget => widget.viewModel?.model.requestNeedsInput.get());

		// ========== 步骤3: 处理没有活跃会话的情况 ==========
		// 如果没有找到需要输入的小部件，通知用户
		if (!pendingWidget) {
			// alert() 会触发屏幕阅读器朗读这段文本
			// 这是无障碍功能的关键 - 让视障用户知道当前状态
			alert(localize('noChatSession', 'No active chat session found.'));
			return; // 提前返回，不继续执行
		}

		// ========== 步骤4: 获取 ViewModel ==========
		// ViewModel 是 MVVM 模式中的视图模型
		// 它包含了 UI 展示所需的数据和状态
		const viewModel = pendingWidget.viewModel;
		if (!viewModel) {
			// 如果 ViewModel 不存在，说明界面还没准备好
			alert(localize('chatNotReady', 'Chat interface not ready.'));
			return;
		}

		// ========== 步骤5: 查找确认对话框元素 ==========
		// 声明一个变量来存储找到的确认对话框元素
		let firstConfirmationElement: HTMLElement | undefined;

		// 获取聊天列表中的最后一项（通常是最新的 AI 响应）
		const lastResponse = viewModel.getItems()[viewModel.getItems().length - 1];

		// 使用类型守卫检查是否是响应类型
		// isResponseVM() 是一个类型守卫函数，用于类型收窄
		if (isResponseVM(lastResponse)) {
			// eslint-disable-next-line no-restricted-syntax
			// 在 DOM 中查找所有确认对话框容器
			// querySelectorAll() 返回所有匹配 CSS 选择器的元素
			// '.chat-confirmation-widget-container' 是确认对话框的 CSS 类名
			const confirmationWidgets = pendingWidget.domNode.querySelectorAll('.chat-confirmation-widget-container');

			// 如果找到了确认对话框
			if (confirmationWidgets.length > 0) {
				// 取第一个确认对话框（可能有多个）
				// 类型断言为 HTMLElement，因为我们需要调用 focus() 方法
				firstConfirmationElement = confirmationWidgets[0] as HTMLElement;
			}
		}

		// ========== 步骤6: 聚焦或通知 ==========
		if (firstConfirmationElement) {
			// 如果找到了确认对话框，将焦点移动到它上面
			// focus() 是 HTMLElement 的原生方法
			// 这样屏幕阅读器就会开始朗读对话框的内容
			firstConfirmationElement.focus();
		} else {
			// 如果没有找到确认对话框，通知用户
			alert(localize('noConfirmationRequired', 'No chat confirmation required'));
		}
	}
}

// ============================================================================
// 注册函数 - Registration Function
// ============================================================================

/**
 * registerChatAccessibilityActions() - 注册所有聊天无障碍操作
 *
 * 【设计模式】
 * VS Code 使用"注册函数"模式来组织代码：
 * 1. 每个模块定义自己的 Action
 * 2. 导出一个 register 函数
 * 3. 在模块加载时调用 register 函数
 *
 * 这种模式的好处：
 * - 懒加载：只有在需要时才注册
 * - 可测试：可以单独测试注册逻辑
 * - 可扩展：易于添加新的 Action
 *
 * 【调用时机】
 * 这个函数会在 chat.contribution.ts 中被调用
 * contribution.ts 是 VS Code 扩展点的入口文件
 */
export function registerChatAccessibilityActions(): void {
	// registerAction2() 将 Action 类注册到 VS Code 的命令系统中
	// 注册后，用户就可以通过命令面板、快捷键等方式触发这个操作
	registerAction2(AnnounceChatConfirmationAction);
}
