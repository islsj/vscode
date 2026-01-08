/*---------------------------------------------------------------------------------------------
 *  Custom LLM Provider Registration
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IWorkbenchContribution, registerWorkbenchContribution2, WorkbenchPhase } from '../../../../common/contributions.js';
import { ILanguageModelsService } from '../../common/languageModels.js';
import { registerDeepSeekProvider } from './deepseekProvider.js';
import { registerClaudeProvider } from './claudeProvider.js';

class CustomLlmProviderContribution extends Disposable implements IWorkbenchContribution {

	static readonly ID = 'workbench.contrib.customLlmProvider';

	constructor(
		@ILanguageModelsService languageModelsService: ILanguageModelsService,
		@IConfigurationService configurationService: IConfigurationService,
		@ILogService logService: ILogService,
	) {
		super();

		logService.info('[CustomLLM] Registering custom LLM providers...');

		// Delay registration to ensure vendors are registered first
		setTimeout(() => {
			this._registerProviders(languageModelsService, configurationService, logService);
		}, 1000);
	}

	private _registerProviders(
		languageModelsService: ILanguageModelsService,
		configurationService: IConfigurationService,
		logService: ILogService
	): void {
		// Register DeepSeek provider (always register, API key has default)
		try {
			this._register(registerDeepSeekProvider(languageModelsService, configurationService, logService));
			logService.info('[CustomLLM] DeepSeek provider registered successfully');
		} catch (e) {
			logService.error('[CustomLLM] Failed to register DeepSeek provider:', e);
		}

		// Register Claude provider only if API key is configured
		const claudeApiKey = configurationService.getValue<string>('chat.anthropic.apiKey');
		if (claudeApiKey) {
			try {
				this._register(registerClaudeProvider(languageModelsService, configurationService, logService));
				logService.info('[CustomLLM] Claude provider registered successfully');
			} catch (e) {
				logService.error('[CustomLLM] Failed to register Claude provider:', e);
			}
		}
	}
}

registerWorkbenchContribution2(CustomLlmProviderContribution.ID, CustomLlmProviderContribution, WorkbenchPhase.Eventually);
