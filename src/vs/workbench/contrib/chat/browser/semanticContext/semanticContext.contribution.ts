/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';

/**
 * 语义索引 Contribution
 * 在工作台启动时初始化语义索引
 */
export class SemanticIndexContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.semanticIndex';

	constructor(
		@IConfigurationService private readonly configService: IConfigurationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		this.initialize();
	}

	private async initialize(): Promise<void> {
		const enabled = this.configService.getValue<boolean>('chat.semanticIndex.enabled');

		if (!enabled) {
			this.logService.info('[SemanticIndex] Disabled by configuration');
			return;
		}

		// 检查 SiliconFlow API Key 是否配置
		const siliconflowApiKey = this.configService.getValue<string>('chat.siliconflow.apiKey');
		if (!siliconflowApiKey) {
			this.logService.info('[SemanticIndex] Skipped - SiliconFlow API key not configured (set chat.siliconflow.apiKey)');
			return;
		}

		// 不再启动时自动索引，索引会在新对话时按需进行
		this.logService.info('[SemanticIndex] Ready - indexing will be triggered on demand');
	}
}

// 注册 Contribution
registerWorkbenchContribution2(
	SemanticIndexContribution.ID,
	SemanticIndexContribution,
	WorkbenchPhase.AfterRestored
);
