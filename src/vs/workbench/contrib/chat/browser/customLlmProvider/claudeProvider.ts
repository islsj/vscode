/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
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

export class ClaudeProvider extends Disposable implements ILanguageModelChatProvider {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly fakeExtension: ExtensionIdentifier = new ExtensionIdentifier('custom-llm-provider.anthropic');

	private readonly models: ILanguageModelChatMetadataAndIdentifier[] = [
		{
			identifier: 'claude-3-5-sonnet-20241022',
			metadata: {
				id: 'claude-3-5-sonnet-20241022',
				name: 'Claude 3.5 Sonnet',
				vendor: 'anthropic',
				family: 'claude',
				version: '3.5',
				maxInputTokens: 200000,
				maxOutputTokens: 8192,
				isUserSelectable: true,
				extension: this.fakeExtension,
				modelPickerCategory: undefined,
			}
		},
		{
			identifier: 'claude-3-opus-20240229',
			metadata: {
				id: 'claude-3-opus-20240229',
				name: 'Claude 3 Opus',
				vendor: 'anthropic',
				family: 'claude',
				version: '3.0',
				maxInputTokens: 200000,
				maxOutputTokens: 4096,
				isUserSelectable: true,
				extension: this.fakeExtension,
				modelPickerCategory: undefined,
			}
		},
		{
			identifier: 'claude-3-haiku-20240307',
			metadata: {
				id: 'claude-3-haiku-20240307',
				name: 'Claude 3 Haiku',
				vendor: 'anthropic',
				family: 'claude',
				version: '3.0',
				maxInputTokens: 200000,
				maxOutputTokens: 4096,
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
		const apiKey = this.configurationService.getValue<string>('chat.anthropic.apiKey');
		const baseUrl = this.configurationService.getValue<string>('chat.anthropic.baseUrl') || 'https://api.anthropic.com';

		if (!apiKey) {
			throw new Error('Claude API key not configured. Please set chat.anthropic.apiKey in settings.');
		}

		this.logService.info(`[Claude] Sending request to model: ${modelId}`);

		const controller = new AbortController();
		token.onCancellationRequested(() => controller.abort());

		// Extract system message
		const systemMessage = messages.find(m => m.role === ChatMessageRole.System);
		const otherMessages = messages.filter(m => m.role !== ChatMessageRole.System);

		const response = await fetch(`${baseUrl}/v1/messages`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': apiKey,
				'anthropic-version': '2023-06-01',
			},
			body: JSON.stringify({
				model: modelId,
				max_tokens: (options.maxTokens as number) || 8192,
				system: systemMessage ? this.getMessageText(systemMessage) : undefined,
				messages: this.convertMessages(otherMessages),
				stream: true,
			}),
			signal: controller.signal,
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`Claude API error: ${response.status} - ${error}`);
		}

		const stream = this.parseSSEStream(response.body!, token);

		return {
			stream,
			result: Promise.resolve({}),
		};
	}

	private convertMessages(messages: IChatMessage[]): Array<{ role: string; content: string }> {
		return messages.map(msg => {
			const role = msg.role === ChatMessageRole.Assistant ? 'assistant' : 'user';
			return { role, content: this.getMessageText(msg) };
		});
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
							if (json.type === 'content_block_delta' && json.delta?.text) {
								yield { type: 'text', value: json.delta.text };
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
}

export function registerClaudeProvider(
	languageModelsService: ILanguageModelsService,
	configurationService: IConfigurationService,
	logService: ILogService
): IDisposable {
	const provider = new ClaudeProvider(configurationService, logService);
	return languageModelsService.registerLanguageModelProvider('anthropic', provider);
}
