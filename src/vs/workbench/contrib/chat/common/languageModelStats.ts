/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 语言模型统计服务模块
 *
 * 本文件定义了语言模型使用统计服务：
 * - ILanguageModelStatsService - 统计服务接口
 * - LanguageModelStatsService - 服务实现
 *
 * 用途：
 * - 跟踪语言模型的使用情况
 * - 记录token消耗统计
 * - 管理扩展对Copilot功能的访问
 */

import { Disposable } from '../../../../base/common/lifecycle.js';
import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { Extensions, IExtensionFeaturesManagementService, IExtensionFeaturesRegistry } from '../../../services/extensionManagement/common/extensionFeatures.js';
import { Registry } from '../../../../platform/registry/common/platform.js';
import { localize } from '../../../../nls.js';
import { Codicon } from '../../../../base/common/codicons.js';

/** 语言模型统计服务的依赖注入标识符 */
export const ILanguageModelStatsService = createDecorator<ILanguageModelStatsService>('ILanguageModelStatsService');

/**
 * 语言模型统计服务接口
 */
export interface ILanguageModelStatsService {
	readonly _serviceBrand: undefined;

	/**
	 * 更新使用统计
	 * @param model 模型名称
	 * @param extensionId 扩展标识符
	 * @param agent 代理名称（可选）
	 * @param tokenCount token数量（可选）
	 */
	update(model: string, extensionId: ExtensionIdentifier, agent: string | undefined, tokenCount: number | undefined): Promise<void>;
}

/**
 * 语言模型统计服务实现
 * 跟踪和记录语言模型的使用情况
 */
export class LanguageModelStatsService extends Disposable implements ILanguageModelStatsService {

	declare _serviceBrand: undefined;

	constructor(
		@IExtensionFeaturesManagementService private readonly extensionFeaturesManagementService: IExtensionFeaturesManagementService,
		@IStorageService storageService: IStorageService,
	) {
		super();
		// 清理旧的存储键（迁移代码，稍后移除）
		for (const key in storageService.keys(StorageScope.APPLICATION, StorageTarget.USER)) {
			if (key.startsWith('languageModelStats.') || key.startsWith('languageModelAccess.')) {
				storageService.remove(key, StorageScope.APPLICATION);
			}
		}
	}

	/**
	 * 更新使用统计
	 * 记录扩展对Copilot功能的访问
	 */
	async update(model: string, extensionId: ExtensionIdentifier, agent: string | undefined, tokenCount: number | undefined): Promise<void> {
		await this.extensionFeaturesManagementService.getAccess(extensionId, CopilotUsageExtensionFeatureId);
	}

}

/** Copilot使用扩展功能ID */
export const CopilotUsageExtensionFeatureId = 'copilot';

// 注册Copilot扩展功能
Registry.as<IExtensionFeaturesRegistry>(Extensions.ExtensionFeaturesRegistry).registerExtensionFeature({
	id: CopilotUsageExtensionFeatureId,
	label: localize('Language Models', "Copilot"),
	description: localize('languageModels', "Language models usage statistics of this extension."),
	icon: Codicon.copilot,
	access: {
		canToggle: false  // 不允许用户切换此功能
	},
	accessDataLabel: localize('chat', "chat"),
});
