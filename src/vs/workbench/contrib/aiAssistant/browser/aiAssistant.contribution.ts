/*---------------------------------------------------------------------------------------------
 *  AI Code Editor - AI Assistant Contribution
 *  AI助手贡献模块
 *
 *  本文件负责注册AI助手的核心功能到VS Code工作台：
 *  1. 注册AI助手视图容器（显示在辅助侧边栏）
 *  2. 注册快捷键命令：
 *     - Cmd+L: 聚焦AI面板
 *     - Cmd+K: 内联编辑
 *     - Cmd+Shift+L: 将选中代码添加到聊天
 *--------------------------------------------------------------------------------------------*/

import { Registry } from '../../../../platform/registry/common/platform.js';
import { Extensions as ViewContainerExtensions, IViewContainersRegistry, ViewContainerLocation } from '../../../common/views.js';
import { SyncDescriptor } from '../../../../platform/instantiation/common/descriptors.js';
import { ViewPaneContainer } from '../../../browser/parts/views/viewPaneContainer.js';
import { registerAction2, Action2 } from '../../../../platform/actions/common/actions.js';
import { ServicesAccessor } from '../../../../platform/instantiation/common/instantiation.js';
import { KeyMod, KeyCode } from '../../../../base/common/keyCodes.js';
import { KeybindingWeight } from '../../../../platform/keybinding/common/keybindingsRegistry.js';
import * as nls from '../../../../nls.js';
import { Codicon } from '../../../../base/common/codicons.js';

/**
 * AI助手视图容器的唯一标识符
 * 用于在工作台中标识和引用AI助手面板
 */
export const AI_ASSISTANT_VIEW_CONTAINER_ID = 'workbench.view.aiAssistant';

/**
 * 获取视图容器注册表
 * 用于将AI助手视图容器注册到VS Code的视图系统中
 */
const viewContainerRegistry = Registry.as<IViewContainersRegistry>(ViewContainerExtensions.ViewContainersRegistry);

/**
 * 注册AI助手视图容器
 * - id: 容器唯一标识
 * - title: 显示标题（支持国际化）
 * - icon: 使用sparkle图标（✨）
 * - order: 排序权重，数字越小越靠前
 * - ctorDescriptor: 视图容器的构造器描述符
 * - storageId: 用于持久化视图状态的存储键
 * - hideIfEmpty: false表示即使没有内容也显示容器
 * - ViewContainerLocation.AuxiliaryBar: 放置在辅助侧边栏（右侧）
 */
viewContainerRegistry.registerViewContainer({
    id: AI_ASSISTANT_VIEW_CONTAINER_ID,
    title: { value: nls.localize('aiAssistant', "AI Assistant"), original: 'AI Assistant' },
    icon: Codicon.sparkle,
    order: 10,
    ctorDescriptor: new SyncDescriptor(ViewPaneContainer, [AI_ASSISTANT_VIEW_CONTAINER_ID, { mergeViewWithContainerWhenSingleView: true }]),
    storageId: 'workbench.view.aiAssistant.state',
    hideIfEmpty: false,
}, ViewContainerLocation.AuxiliaryBar, { isDefault: true });

/**
 * 注册聚焦AI面板命令 (Cmd+L / Ctrl+L)
 * 当用户按下快捷键时，焦点会切换到AI助手面板
 */
registerAction2(class extends Action2 {
    constructor() {
        super({
            id: 'aiAssistant.focus',
            title: { value: nls.localize('focusAIAssistant', "Focus AI Assistant"), original: 'Focus AI Assistant' },
            category: { value: nls.localize('aiAssistant', "AI Assistant"), original: 'AI Assistant' },
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyMod.CtrlCmd | KeyCode.KeyL,
            }
        });
    }
    /**
     * 执行聚焦AI面板的操作
     * @param accessor 服务访问器，用于获取各种VS Code服务
     */
    run(accessor: ServicesAccessor): void {
        // 实现：将焦点切换到AI面板
        console.log('AI Assistant focused');
    }
});

/**
 * 注册内联编辑命令 (Cmd+K / Ctrl+K)
 * 在编辑器中显示内联编辑输入框，用户可以输入指令让AI修改选中的代码
 */
registerAction2(class extends Action2 {
    constructor() {
        super({
            id: 'aiAssistant.inlineEdit',
            title: { value: nls.localize('inlineEdit', "Inline Edit"), original: 'Inline Edit' },
            category: { value: nls.localize('aiAssistant', "AI Assistant"), original: 'AI Assistant' },
            f1: true,
            keybinding: {
                weight: KeybindingWeight.EditorContrib,
                primary: KeyMod.CtrlCmd | KeyCode.KeyK,
            }
        });
    }
    /**
     * 执行内联编辑操作
     * @param accessor 服务访问器
     */
    run(accessor: ServicesAccessor): void {
        // 实现：显示内联编辑输入框
        console.log('Inline Edit triggered');
    }
});

/**
 * 注册添加选中代码到聊天命令 (Cmd+Shift+L / Ctrl+Shift+L)
 * 将编辑器中选中的代码片段添加到AI聊天面板，方便用户询问相关问题
 */
registerAction2(class extends Action2 {
    constructor() {
        super({
            id: 'aiAssistant.addToChat',
            title: { value: nls.localize('addToChat', "Add Selection to Chat"), original: 'Add Selection to Chat' },
            category: { value: nls.localize('aiAssistant', "AI Assistant"), original: 'AI Assistant' },
            f1: true,
            keybinding: {
                weight: KeybindingWeight.WorkbenchContrib,
                primary: KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyL,
            }
        });
    }
    /**
     * 执行添加选中代码到聊天的操作
     * @param accessor 服务访问器
     */
    run(accessor: ServicesAccessor): void {
        // 实现：将选中的代码添加到聊天面板
        console.log('Add to Chat triggered');
    }
});

// 模块加载完成日志
console.log('AI Assistant contribution registered');
