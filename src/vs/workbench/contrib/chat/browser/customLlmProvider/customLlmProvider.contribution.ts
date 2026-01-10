/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';
import { ILanguageModelsService } from '../../common/languageModels.js';
import { registerSiliconFlowProvider } from './siliconflowProvider.js';

class CustomLlmProviderContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.customLlmProvider';

	constructor(
		@ILanguageModelsService languageModelsService: ILanguageModelsService,
		@IConfigurationService configurationService: IConfigurationService,
		@ILogService logService: ILogService,
	) {
		super();

		logService.info('[CustomLLM] Registering custom LLM providers...');

		// 立即注册，不再延迟
		this._registerProviders(languageModelsService, configurationService, logService);
	}

	private _registerProviders(
		languageModelsService: ILanguageModelsService,
		configurationService: IConfigurationService,
		logService: ILogService
	): void {
		// Register SiliconFlow provider (GLM-4.7)
		const siliconflowApiKey = configurationService.getValue<string>('chat.siliconflow.apiKey');
		logService.info(`[CustomLLM] SiliconFlow API key configured: ${siliconflowApiKey ? 'YES' : 'NO'}`);
		if (siliconflowApiKey) {
			try {
				const disposable = registerSiliconFlowProvider(languageModelsService, configurationService, logService);
				this._register(disposable);
				logService.info('[CustomLLM] SiliconFlow provider registered successfully with models: glm-4.7, glm-4.7-thinking');
			} catch (e) {
				logService.error('[CustomLLM] Failed to register SiliconFlow provider:', e);
			}
		} else {
			logService.warn('[CustomLLM] SiliconFlow API key not configured, skipping provider registration. Please set chat.siliconflow.apiKey in settings.');
		}
	}
}

registerWorkbenchContribution2(CustomLlmProviderContribution.ID, CustomLlmProviderContribution, WorkbenchPhase.Eventually);
