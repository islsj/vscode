/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../base/common/cancellation.js';
import { Emitter, Event } from '../../../../base/common/event.js';
import { Disposable } from '../../../../base/common/lifecycle.js';
import { ExtensionIdentifier } from '../../../../platform/extensions/common/extensions.js';
import { IStorageService, StorageScope, StorageTarget } from '../../../../platform/storage/common/storage.js';
import { IConfigurationService } from '../../../../platform/configuration/common/configuration.js';
import {
	ChatMessageRole,
	IChatMessage,
	IChatMessagePart,
	IChatResponsePart,
	ILanguageModelChatMetadata,
	ILanguageModelChatMetadataAndIdentifier,
	ILanguageModelChatProvider,
	ILanguageModelChatResponse,
} from '../common/languageModels.js';

const CLAUDE_API_KEY_STORAGE_KEY = 'claude.apiKey';
const CLAUDE_API_URL = 'https://api.anthropic.com/v1/messages';

export interface ClaudeModelConfig {
	id: string;
	name: string;
	maxInputTokens: number;
	maxOutputTokens: number;
	supportsVision: boolean;
	supportsTools: boolean;
}

export const CLAUDE_MODELS: ClaudeModelConfig[] = [
	{
		id: 'claude-sonnet-4-20250514',
		name: 'Claude Sonnet 4',
		maxInputTokens: 200000,
		maxOutputTokens: 16000,
		supportsVision: true,
		supportsTools: true,
	},
	{
		id: 'claude-3-5-sonnet-20241022',
		name: 'Claude 3.5 Sonnet',
		maxInputTokens: 200000,
		maxOutputTokens: 8192,
		supportsVision: true,
		supportsTools: true,
	},
	{
		id: 'claude-3-5-haiku-20241022',
		name: 'Claude 3.5 Haiku',
		maxInputTokens: 200000,
		maxOutputTokens: 8192,
		supportsVision: true,
		supportsTools: true,
	},
	{
		id: 'claude-3-opus-20240229',
		name: 'Claude 3 Opus',
		maxInputTokens: 200000,
		maxOutputTokens: 4096,
		supportsVision: true,
		supportsTools: true,
	},
];

interface ClaudeMessageParam {
	role: 'user' | 'assistant';
	content: string | ClaudeContentBlock[];
}

interface ClaudeContentBlock {
	type: 'text' | 'image' | 'tool_use' | 'tool_result';
	text?: string;
	source?: {
		type: 'base64';
		media_type: string;
		data: string;
	};
	id?: string;
	name?: string;
	input?: unknown;
	tool_use_id?: string;
	content?: string;
}

interface ClaudeTool {
	name: string;
	description: string;
	input_schema: unknown;
}

interface ClaudeStreamEvent {
	type: string;
	index?: number;
	delta?: {
		type: string;
		text?: string;
		partial_json?: string;
	};
	content_block?: {
		type: string;
		id?: string;
		name?: string;
		text?: string;
	};
}

export class ClaudeLanguageModelProvider extends Disposable implements ILanguageModelChatProvider {

	private _apiKey: string | null = null;

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	constructor(
		@IStorageService private readonly storageService: IStorageService,
		@IConfigurationService _configurationService: IConfigurationService,
	) {
		super();
		this._loadApiKey();
	}

	private _loadApiKey(): void {
		this._apiKey = this.storageService.get(CLAUDE_API_KEY_STORAGE_KEY, StorageScope.APPLICATION) ?? null;
	}

	async setApiKey(apiKey: string): Promise<void> {
		this._apiKey = apiKey;
		this.storageService.store(CLAUDE_API_KEY_STORAGE_KEY, apiKey, StorageScope.APPLICATION, StorageTarget.MACHINE);
		this._onDidChange.fire();
	}

	getApiKey(): string | null {
		return this._apiKey;
	}

	hasApiKey(): boolean {
		return !!this._apiKey;
	}

	async provideLanguageModelChatInfo(_options: { silent: boolean }, _token: CancellationToken): Promise<ILanguageModelChatMetadataAndIdentifier[]> {
		if (!this._apiKey) {
			return [];
		}

		return CLAUDE_MODELS.map(model => ({
			identifier: model.id,
			metadata: {
				extension: new ExtensionIdentifier('vscode.claude'),
				name: model.name,
				id: model.id,
				vendor: 'claude',
				version: '1.0.0',
				family: 'claude',
				maxInputTokens: model.maxInputTokens,
				maxOutputTokens: model.maxOutputTokens,
				isDefault: model.id === 'claude-sonnet-4-20250514',
				isUserSelectable: true,
				modelPickerCategory: { label: 'Claude', order: 0 },
				auth: {
					providerLabel: 'Anthropic',
					accountLabel: 'API Key',
				},
				capabilities: {
					vision: model.supportsVision,
					toolCalling: model.supportsTools,
					agentMode: true,
				},
			} satisfies ILanguageModelChatMetadata,
		}));
	}

	async sendChatRequest(
		modelId: string,
		messages: IChatMessage[],
		_from: ExtensionIdentifier,
		options: { [name: string]: unknown },
		token: CancellationToken
	): Promise<ILanguageModelChatResponse> {
		if (!this._apiKey) {
			throw new Error('Claude API key not configured');
		}

		const anthropicMessages = this._convertMessages(messages);
		const systemMessage = this._extractSystemMessage(messages);

		const requestBody: Record<string, unknown> = {
			model: modelId,
			max_tokens: (options.maxTokens as number) ?? 8192,
			messages: anthropicMessages,
			stream: true,
		};

		if (systemMessage) {
			requestBody.system = systemMessage;
		}

		if (options.tools) {
			requestBody.tools = this._convertTools(options.tools as unknown[]);
		}

		const response = await fetch(CLAUDE_API_URL, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'x-api-key': this._apiKey,
				'anthropic-version': '2023-06-01',
			},
			body: JSON.stringify(requestBody),
		});

		if (!response.ok) {
			const errorText = await response.text();
			throw new Error(`Claude API error: ${response.status} - ${errorText}`);
		}

		const responseStream = this._createResponseStream(response, token);

		return {
			stream: responseStream,
			result: Promise.resolve({}),
		};
	}

	private _convertMessages(messages: IChatMessage[]): ClaudeMessageParam[] {
		return messages
			.filter(msg => msg.role !== ChatMessageRole.System)
			.map(msg => ({
				role: msg.role === ChatMessageRole.User ? 'user' as const : 'assistant' as const,
				content: this._convertContent(msg.content),
			}));
	}

	private _convertContent(parts: IChatMessagePart[]): string | ClaudeContentBlock[] {
		if (parts.length === 1 && parts[0].type === 'text') {
			return parts[0].value;
		}

		return parts.map(part => {
			if (part.type === 'text') {
				return { type: 'text' as const, text: part.value };
			}
			if (part.type === 'image_url') {
				return {
					type: 'image' as const,
					source: {
						type: 'base64' as const,
						media_type: part.value.mimeType,
						data: part.value.data.toString(),
					},
				};
			}
			if (part.type === 'tool_result') {
				return {
					type: 'tool_result' as const,
					tool_use_id: part.toolCallId,
					content: part.value.map(v => v.type === 'text' ? v.value : '').join(''),
				};
			}
			return { type: 'text' as const, text: '' };
		});
	}

	private _extractSystemMessage(messages: IChatMessage[]): string | undefined {
		const systemMsg = messages.find(msg => msg.role === ChatMessageRole.System);
		if (systemMsg && systemMsg.content.length > 0 && systemMsg.content[0].type === 'text') {
			return systemMsg.content[0].value;
		}
		return undefined;
	}

	private _convertTools(tools: unknown[]): ClaudeTool[] {
		return (tools as Array<{ name: string; description: string; inputSchema?: unknown }>).map(tool => ({
			name: tool.name,
			description: tool.description,
			input_schema: tool.inputSchema ?? { type: 'object', properties: {} },
		}));
	}

	private async *_createResponseStream(
		response: Response,
		token: CancellationToken
	): AsyncIterable<IChatResponsePart | IChatResponsePart[]> {
		const reader = response.body?.getReader();
		if (!reader) {
			return;
		}

		const decoder = new TextDecoder();
		let buffer = '';

		try {
			while (true) {
				if (token.isCancellationRequested) {
					break;
				}

				const { done, value } = await reader.read();
				if (done) {
					break;
				}

				buffer += decoder.decode(value, { stream: true });
				const lines = buffer.split('\n');
				buffer = lines.pop() ?? '';

				for (const line of lines) {
					if (line.startsWith('data: ')) {
						const data = line.slice(6);
						if (data === '[DONE]') {
							return;
						}

						try {
							const event: ClaudeStreamEvent = JSON.parse(data);
							const part = this._parseStreamEvent(event);
							if (part) {
								yield part;
							}
						} catch {
							// Skip invalid JSON
						}
					}
				}
			}
		} finally {
			reader.releaseLock();
		}
	}

	private _parseStreamEvent(event: ClaudeStreamEvent): IChatResponsePart | null {
		if (event.type === 'content_block_delta' && event.delta) {
			if (event.delta.type === 'text_delta' && event.delta.text) {
				return { type: 'text', value: event.delta.text };
			}
			if (event.delta.type === 'thinking_delta' && event.delta.text) {
				return { type: 'thinking', value: event.delta.text };
			}
		}

		if (event.type === 'content_block_start' && event.content_block) {
			if (event.content_block.type === 'tool_use' && event.content_block.id && event.content_block.name) {
				return {
					type: 'tool_use',
					name: event.content_block.name,
					toolCallId: event.content_block.id,
					parameters: {},
				};
			}
		}

		return null;
	}

	async provideTokenCount(_modelId: string, message: string | IChatMessage, _token: CancellationToken): Promise<number> {
		if (typeof message === 'string') {
			return Math.ceil(message.length / 4);
		}

		let totalChars = 0;
		for (const part of message.content) {
			if (part.type === 'text') {
				totalChars += part.value.length;
			}
		}
		return Math.ceil(totalChars / 4);
	}
}
