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

const SILICONFLOW_EXTENSION_ID = new ExtensionIdentifier('custom-llm-provider.siliconflow');

export class SiliconFlowProvider extends Disposable implements ILanguageModelChatProvider {

	private readonly _onDidChange = this._register(new Emitter<void>());
	readonly onDidChange: Event<void> = this._onDidChange.event;

	private readonly models: ILanguageModelChatMetadataAndIdentifier[] = [
		{
			identifier: 'glm-4.7',
			metadata: {
				id: 'glm-4.7',
				name: 'GLM-4.7',
				vendor: 'siliconflow',
				family: 'glm',
				version: '4.7',
				maxInputTokens: 150000,
				maxOutputTokens: 131072,
				isDefault: true,
				isUserSelectable: true,
				extension: SILICONFLOW_EXTENSION_ID,
				modelPickerCategory: undefined,
				capabilities: {
					toolCalling: true,
					agentMode: true,
					vision: false,
				},
			}
		},
		{
			identifier: 'glm-4.7-thinking',
			metadata: {
				id: 'glm-4.7-thinking',
				name: 'GLM-4.7 Thinking',
				vendor: 'siliconflow',
				family: 'glm',
				version: '4.7-thinking',
				maxInputTokens: 150000,
				maxOutputTokens: 131072,
				isUserSelectable: true,
				extension: SILICONFLOW_EXTENSION_ID,
				modelPickerCategory: undefined,
				capabilities: {
					toolCalling: true,
					agentMode: true,
					vision: false,
				},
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
		this.logService.info(`[SiliconFlow] provideLanguageModelChatInfo called, returning ${this.models.length} models`);
		return this.models;
	}

	async sendChatRequest(
		modelId: string,
		messages: IChatMessage[],
		_from: ExtensionIdentifier,
		options: { [name: string]: unknown },
		token: CancellationToken
	): Promise<ILanguageModelChatResponse> {
		const apiKey = this.configurationService.getValue<string>('chat.siliconflow.apiKey');
		const baseUrl = this.configurationService.getValue<string>('chat.siliconflow.baseUrl') || 'https://api.siliconflow.cn';

		if (!apiKey) {
			throw new Error('SiliconFlow API key not configured. Please set chat.siliconflow.apiKey in settings.');
		}

		// 根据 modelId 确定实际的模型名称和是否启用思考
		let actualModel = 'Pro/zai-org/GLM-4.7';
		let enableThinking = false;

		if (modelId === 'glm-4.7-thinking') {
			enableThinking = true;
		}

		this.logService.info(`[SiliconFlow] Sending request to model: ${actualModel}, thinking: ${enableThinking}`);

		const controller = new AbortController();
		token.onCancellationRequested(() => controller.abort());

		// Build request body
		const requestBody: Record<string, unknown> = {
			model: actualModel,
			messages: this.convertMessages(messages),
			stream: true,
			max_tokens: (options.maxTokens as number) || 8192,
			temperature: (options.temperature as number) || 0.7,
			enable_thinking: enableThinking,
		};

		// 如果启用思考模式，添加思考相关参数
		if (enableThinking) {
			requestBody.thinking_budget = 4096;
		}

		// Add tools if provided
		const tools = options.tools as Array<{ name: string; description?: string; inputSchema?: unknown }> | undefined;
		if (tools && tools.length > 0) {
			this.logService.info(`[SiliconFlow] Adding ${tools.length} tools to request`);
			const formattedTools = tools.map(tool => ({
				type: 'function',
				function: {
					name: tool.name,
					description: tool.description || '',
					parameters: tool.inputSchema || { type: 'object', properties: {} }
				}
			}));
			requestBody.tools = formattedTools;
			requestBody.tool_choice = 'auto';
			// 记录工具名称用于调试
			this.logService.info(`[SiliconFlow] Tool names: ${tools.map(t => t.name).join(', ')}`);
		} else {
			this.logService.info(`[SiliconFlow] No tools provided in options`);
		}

		const response = await fetch(`${baseUrl}/v1/chat/completions`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				'Authorization': `Bearer ${apiKey}`,
			},
			body: JSON.stringify(requestBody),
			signal: controller.signal,
		});

		if (!response.ok) {
			const error = await response.text();
			throw new Error(`SiliconFlow API error: ${response.status} - ${error}`);
		}

		const stream = this.parseSSEStream(response.body!, token, enableThinking);

		return {
			stream,
			result: Promise.resolve({}),
		};
	}

	private convertMessages(messages: IChatMessage[]): Array<Record<string, unknown>> {
		const result: Array<Record<string, unknown>> = [];

		for (const msg of messages) {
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

			// Check for tool_result messages
			const toolResultPart = msg.content.find(part => part.type === 'tool_result');
			if (toolResultPart) {
				const tr = toolResultPart as unknown as { type: 'tool_result'; toolCallId: string; value: Array<{ type: string; value: string }> };
				let resultContent = '';
				if (Array.isArray(tr.value)) {
					for (const v of tr.value) {
						if (v.type === 'text') {
							resultContent += v.value;
						}
					}
				}
				result.push({
					role: 'tool',
					tool_call_id: tr.toolCallId,
					content: resultContent || 'Tool executed'
				});
				continue;
			}

			// Check for tool_use in assistant messages
			const toolUseParts = msg.content.filter(part => part.type === 'tool_use');
			if (toolUseParts.length > 0 && role === 'assistant') {
				const textParts = msg.content.filter(part => part.type === 'text');
				let textContent = '';
				for (const tp of textParts) {
					textContent += (tp as { type: 'text'; value: string }).value;
				}

				const toolCalls = toolUseParts.map(tc => {
					const toolCall = tc as unknown as { type: 'tool_use'; toolCallId: string; name: string; parameters: unknown };
					return {
						id: toolCall.toolCallId,
						type: 'function',
						function: {
							name: toolCall.name,
							arguments: JSON.stringify(toolCall.parameters)
						}
					};
				});

				result.push({
					role: 'assistant',
					content: textContent || null,
					tool_calls: toolCalls
				});
				continue;
			}

			// Check if message contains images
			const hasImages = msg.content.some(part => part.type === 'image_url');

			if (hasImages) {
				const contentArray: Array<{ type: string; text?: string; image_url?: { url: string } }> = [];
				for (const part of msg.content) {
					if (part.type === 'text') {
						contentArray.push({ type: 'text', text: (part as unknown as { type: 'text'; value: string }).value });
					} else if (part.type === 'image_url') {
						const imagePart = part as unknown as { type: 'image_url'; data: Uint8Array; mimeType?: string };
						const base64 = this.uint8ArrayToBase64(imagePart.data);
						const mimeType = imagePart.mimeType || 'image/png';
						contentArray.push({
							type: 'image_url',
							image_url: { url: `data:${mimeType};base64,${base64}` }
						});
					}
				}
				result.push({ role, content: contentArray });
			} else {
				let content = '';
				for (const part of msg.content) {
					if (part.type === 'text') {
						content += (part as { type: 'text'; value: string }).value;
					}
				}
				result.push({ role, content });
			}
		}

		return result;
	}

	private uint8ArrayToBase64(bytes: Uint8Array): string {
		let binary = '';
		for (let i = 0; i < bytes.byteLength; i++) {
			binary += String.fromCharCode(bytes[i]);
		}
		return btoa(binary);
	}

	private async *parseSSEStream(body: ReadableStream<Uint8Array>, token: CancellationToken, enableThinking: boolean): AsyncIterable<IChatResponsePart | IChatResponsePart[]> {
		const reader = body.getReader();
		const decoder = new TextDecoder();
		let buffer = '';

		const pendingToolCalls: Map<number, { id: string; name: string; arguments: string }> = new Map();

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
						if (data === '[DONE]') {
							for (const [, toolCall] of pendingToolCalls) {
								try {
									const parameters = JSON.parse(toolCall.arguments || '{}');
									this.logService.info(`[SiliconFlow] Emitting tool call: ${toolCall.name}`);
									yield {
										type: 'tool_use',
										name: toolCall.name,
										toolCallId: toolCall.id,
										parameters
									} as IChatResponsePart;
								} catch (e) {
									this.logService.error(`[SiliconFlow] Failed to parse tool arguments: ${e}`);
								}
							}
							return;
						}

						try {
							const json = JSON.parse(data);
							const delta = json.choices?.[0]?.delta;

							// Handle reasoning content (思考过程) - 输出为 thinking 类型
							if (enableThinking && delta?.reasoning_content) {
								this.logService.debug(`[SiliconFlow] Thinking: ${delta.reasoning_content}`);
								yield { type: 'thinking', value: delta.reasoning_content } as IChatResponsePart;
							}

							// Handle text content
							if (delta?.content) {
								yield { type: 'text', value: delta.content } as IChatResponsePart;
							}

							// Handle tool calls
							if (delta?.tool_calls) {
								for (const toolCall of delta.tool_calls) {
									const index = toolCall.index ?? 0;

									if (!pendingToolCalls.has(index)) {
										pendingToolCalls.set(index, {
											id: toolCall.id || `call_${Date.now()}_${index}`,
											name: toolCall.function?.name || '',
											arguments: toolCall.function?.arguments || ''
										});
									} else {
										const pending = pendingToolCalls.get(index)!;
										if (toolCall.id) pending.id = toolCall.id;
										if (toolCall.function?.name) pending.name = toolCall.function.name;
										if (toolCall.function?.arguments) pending.arguments += toolCall.function.arguments;
									}
								}
							}

							const finishReason = json.choices?.[0]?.finish_reason;
							if (finishReason === 'tool_calls') {
								for (const [, toolCall] of pendingToolCalls) {
									try {
										const parameters = JSON.parse(toolCall.arguments || '{}');
										this.logService.info(`[SiliconFlow] Tool call complete: ${toolCall.name}`);
										yield {
											type: 'tool_use',
											name: toolCall.name,
											toolCallId: toolCall.id,
											parameters
										} as IChatResponsePart;
									} catch (e) {
										this.logService.error(`[SiliconFlow] Failed to parse tool arguments: ${e}`);
									}
								}
								pendingToolCalls.clear();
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

export function registerSiliconFlowProvider(
	languageModelsService: ILanguageModelsService,
	configurationService: IConfigurationService,
	logService: ILogService
): IDisposable {
	const provider = new SiliconFlowProvider(configurationService, logService);
	return languageModelsService.registerLanguageModelProvider('siliconflow', provider);
}
