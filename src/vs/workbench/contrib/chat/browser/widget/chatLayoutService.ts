/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * ============================================================================
 * chatLayoutService.ts - 聊天布局服务
 * ============================================================================
 *
 * 【文件用途】
 * 本文件提供聊天界面的布局配置服务。
 * 管理聊天文本的字体和字号设置，使用响应式编程实现配置变更的自动更新。
 *
 * 【核心功能】
 * 1. fontFamily - 提供聊天字体家族的响应式配置
 * 2. fontSize - 提供聊天字号的响应式配置
 *
 * 【配置项】
 * - chat.fontFamily: 聊天字体（默认使用编辑器字体）
 * - chat.fontSize: 聊天字号（默认 13px）
 *
 * 【响应式编程】
 * 使用 VS Code 的 Observable 系统：
 * - observableConfigValue: 将配置项包装为 Observable
 * - derived: 创建派生的 Observable（带转换逻辑）
 *
 * 【学习要点】
 * 1. 如何创建简单的布局服务
 * 2. 如何使用 observableConfigValue 监听配置变化
 * 3. 如何使用 derived 创建派生值
 */

// ============================================================================
// 导入依赖 - Import Dependencies
// ============================================================================

// Disposable: 资源释放基类
import { Disposable } from '../../../../../base/common/lifecycle.js';
// derived: 创建派生 Observable；IObservable: Observable 接口
import { derived, IObservable } from '../../../../../base/common/observable.js';
// IConfigurationService: 配置服务接口
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
// observableConfigValue: 将配置值包装为 Observable
import { observableConfigValue } from '../../../../../platform/observable/common/platformObservableUtils.js';
// IChatLayoutService: 聊天布局服务接口
import { IChatLayoutService } from '../../common/widget/chatLayoutService.js';

// ============================================================================
// 常量定义 - Constants
// ============================================================================

// 默认字体大小（像素）
const FONT_SIZE = 13;

// ============================================================================
// 服务实现 - Service Implementation
// ============================================================================

/**
 * ChatLayoutService - 聊天布局服务
 *
 * 【功能说明】
 * 提供聊天界面的字体配置，支持响应式更新。
 * 当用户在设置中更改字体配置时，UI 会自动更新。
 *
 * 【服务注册】
 * 此服务通过依赖注入系统注册，可在聊天相关组件中使用。
 */
export class ChatLayoutService extends Disposable implements IChatLayoutService {
	// 服务品牌标识（依赖注入系统使用）
	declare readonly _serviceBrand: undefined;

	// 字体家族 Observable（null 表示使用默认字体）
	readonly fontFamily: IObservable<string | null>;
	// 字号 Observable
	readonly fontSize: IObservable<number>;

	/**
	 * 构造函数
	 *
	 * @param configurationService - 配置服务（依赖注入）
	 */
	constructor(@IConfigurationService configurationService: IConfigurationService) {
		super();

		// ---------- 设置字体家族 ----------
		// 从配置中读取 chat.fontFamily，默认值为 'default'
		const chatFontFamily = observableConfigValue<string>('chat.fontFamily', 'default', configurationService);

		// 创建派生 Observable：将 'default' 转换为 null
		// null 表示使用编辑器默认字体
		this.fontFamily = derived(reader => {
			const fontFamily = chatFontFamily.read(reader);
			return fontFamily === 'default' ? null : fontFamily;
		});

		// ---------- 设置字号 ----------
		// 从配置中读取 chat.fontSize，默认值为 13
		this.fontSize = observableConfigValue<number>('chat.fontSize', FONT_SIZE, configurationService);
	}
}
