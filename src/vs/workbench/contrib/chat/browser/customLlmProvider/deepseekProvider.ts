/*---------------------------------------------------------------------------------------------
 *  Custom LLM Provider - DeepSeek Implementation
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { Disposable, IDisposable } from '../../../../../base/common/lifecycle.js';
import { ExtensionIdentifier } from '../../../../../platform/extensions/common/extensions.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import {
	IChatMessage,
	IChatResponsePart,
	ILanguageModelChatMetadataAndIdentifier,
	ILanguageModelChatProvider,
	ILanguageModelChatResponse,
	ILanguageModelsService,
	ChatMessageRole
} from '../../common/languageModels.js';

export class DeepSeekProvider extends Disposable implements ILanguageModelChatProvider {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly fakeExtension: ExtensionIdentifier = new ExtensionIdentifier('custom-llm-provider.deepseek');

	private readonly models: ILanguageModelChatMetadataAndIdentifier[] = [
		{
			identifier: 'deepseek-chat',
			metadata: {
				id: 'deepseek-chat',
				name: 'DeepSeek Chat',
				vendor: 'deepseek',
				family: 'deepseek',
				version: '1.0',
				maxInputTokens: 64000,
				maxOutputTokens: 8192,
				isUserSelectable: true,
				extension: this.fakeExtension,
				modelPickerCategory: undefined,
			}
		},
		{
			identifier: 'deepseek-coder',
			metadata: {
				id: 'deepseek-coder',
				name: 'DeepSeek Coder',
				vendor: 'deepseek',
				family: 'deepseek',
				version: '1.0',
				maxInputTokens: 64000,
				maxOutputTokens: 8192,
				isUserSelectable: true,
				extension: this.fakeExtension,
				modelPickerCategory: undefined,
			}
		}
	];

	constructor(
		@IConfigurationService private readonly configurationService: IConfigurationService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	async provideLanguageModelChatInfo(_options: { silent: boolean }, _token: CancellationToken): Promise<ILanguageModelChatMetadataAndIdentifier[]> {
		return this.models;
	}

	async sendChatRequest(
		modelId: string,
		messages: IChatMessage[],
		_from: ExtensionIdentifier,
		options: { [name: string]: unknown },
		token: CancellationToken
	): Promise<ILanguageModelChatResponse> {
		const apiKey = this.configurationService.getValue<string>('chat.deepseek.apiKey') || 'sk-0b8ad4cb9df043e385cd1a845724c790';
		const baseUrl = this.configurationService.getValue<string>('chat.deepseek.baseUrl') || 'https://api.deepseek.com';

		this.logService.info(`[DeepSeek] Sending request to model: ${modelId}`);

		const controller = new AbortController();
		token.onCancellationRequested(() => controller.abort());

		const response = await fetch(`${baseUrl}/v1/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${apiKey}`,
			},
			body: JSON.stringify({
				model: modelId,
				messages: this.convertMessages(messages),
				stream: true,
				max_tokens: (options.maxTokens as number) || 8192,
				temperature: (options.temperature as number) || 0.7,
			}),
			signal: controller.signal,
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`DeepSeek API error: ${response.status} - ${error}`);
		}

		const stream = this.parseSSEStream(response.body!, token);

		return {
			stream,
			result: Promise.resolve({}),
		};
	}

	private convertMessages(messages: IChatMessage[]): Array<{ role: string; content: string }> {
		return messages.map(msg => {
			let role: string;
			switch (msg.role) {
				case ChatMessageRole.System:
					role = 'system';
					break;
				case ChatMessageRole.User:
					role = 'user';
					break;
				case ChatMessageRole.Assistant:
					role = 'assistant';
					break;
				default:
					role = 'user';
			}

			// Convert content parts to string
			let content = '';
			for (const part of msg.content) {
				if (part.type === 'text') {
					content += part.value;
				}
			}

			return { role, content };
		});
	}

	private async *parseSSEStream(body: ReadableStream<Uint8Array>, token: CancellationToken): AsyncIterable<IChatResponsePart | IChatResponsePart[]> {
		const reader = body.getReader();
		const decoder = new TextDecoder();
		let buffer = '';

		try {
			while (!token.isCancellationRequested) {
				const { done, value } = await reader.read();
				if (done) break;

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() || '';

				for (const line of lines) {
					if (line.startsWith('data: ')) {
						const data = line.slice(6);
						if (data === '[DONE]') return;

						try {
							const json = JSON.parse(data);
							const content = json.choices?.[0]?.delta?.content;
							if (content) {
								yield { type: 'text', value: content };
							}
						} catch {
							// Ignore parse errors
						}
					}
				}
			}
		} finally {
			reader.releaseLock();
		}
	}

	async provideTokenCount(_modelId: string, message: string | IChatMessage, _token: CancellationToken): Promise<number> {
		// Simple estimation: ~4 characters per token
		const text = typeof message === 'string' ? message : this.getMessageText(message);
		return Math.ceil(text.length / 4);
	}

	private getMessageText(message: IChatMessage): string {
		let text = '';
		for (const part of message.content) {
			if (part.type === 'text') {
				text += part.value;
			}
		}
		return text;
	}
}

export function registerDeepSeekProvider(
	languageModelsService: ILanguageModelsService,
	configurationService: IConfigurationService,
	logService: ILogService
): IDisposable {
	const provider = new DeepSeekProvider(configurationService, logService);
	return languageModelsService.registerLanguageModelProvider('deepseek', provider);
}
