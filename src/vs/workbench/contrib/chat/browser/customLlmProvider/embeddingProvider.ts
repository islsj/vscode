/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';

/**
 * 通用 Embedding Provider
 * 支持 OpenAI 兼容的 embedding API（SiliconFlow、OpenAI、阿里云等）
 * 使用 fetch 发送请求（与 SiliconFlowProvider 保持一致）
 */
export class EmbeddingProvider {

	constructor(
		private readonly configService: IConfigurationService,
		private readonly logService: ILogService,
	) { }

	/**
	 * 生成文本嵌入向量
	 */
	// SiliconFlow embedding API 最大 token 限制约 8192，按字符估算约 32000
	private readonly MAX_TEXT_LENGTH = 8000;

	async getEmbeddings(texts: string[], token: CancellationToken): Promise<number[][]> {
		// 使用 SiliconFlow 配置
		const apiKey = this.configService.getValue<string>('chat.siliconflow.apiKey');
		const baseUrl = this.configService.getValue<string>('chat.siliconflow.baseUrl')
			|| 'https://api.siliconflow.cn';

		if (!apiKey) {
			this.logService.error('[Embedding] API key not configured');
			throw new Error('Embedding API key not configured. Please set chat.siliconflow.apiKey in settings.');
		}

		// 预处理：截断过长文本
		const processedTexts = texts.map(text => {
			if (text.length > this.MAX_TEXT_LENGTH) {
				this.logService.debug(`[Embedding] Truncating text from ${text.length} to ${this.MAX_TEXT_LENGTH} chars`);
				return text.substring(0, this.MAX_TEXT_LENGTH);
			}
			return text;
		});

		// 批量处理，每批最多 10 个文本（减少批次大小以避免超限）
		const batchSize = 10;
		const allEmbeddings: number[][] = [];

		for (let i = 0; i < processedTexts.length; i += batchSize) {
			if (token.isCancellationRequested) {
				throw new Error('Embedding request cancelled');
			}

			const batch = processedTexts.slice(i, i + batchSize);
			try {
				const embeddings = await this.requestEmbeddings(batch, apiKey, baseUrl);
				allEmbeddings.push(...embeddings);
			} catch (error) {
				this.logService.error(`[Embedding] Batch ${i / batchSize + 1} failed, returning zero vectors`);
				// 失败时返回零向量，避免整个索引失败
				for (let j = 0; j < batch.length; j++) {
					allEmbeddings.push(new Array(1024).fill(0));
				}
			}
		}

		return allEmbeddings;
	}

	/**
	 * 生成单个文本的嵌入向量
	 */
	async getEmbedding(text: string, token: CancellationToken): Promise<number[]> {
		const embeddings = await this.getEmbeddings([text], token);
		return embeddings[0] || [];
	}

	private async requestEmbeddings(texts: string[], apiKey: string, baseUrl: string): Promise<number[][]> {
		const url = `${baseUrl}/v1/embeddings`;
		// 使用 SiliconFlow embedding 模型配置
		const model = this.configService.getValue<string>('chat.siliconflow.embeddingModel')
			|| 'Qwen/Qwen3-Embedding-8B';

		// SiliconFlow embedding API 要求 input 为字符串或字符串数组
		const requestBody = {
			model,
			input: texts,
			encoding_format: 'float',
		};

		try {
			this.logService.debug(`[Embedding] Requesting ${url} with model ${model}, texts count: ${texts.length}`);

			// 使用 fetch（与 SiliconFlowProvider 保持一致）
			const response = await fetch(url, {
				method: 'POST',
				headers: {
					'Content-Type': 'application/json',
					'Authorization': `Bearer ${apiKey}`,
				},
				body: JSON.stringify(requestBody),
			});

			if (!response.ok) {
				const error = await response.text();
				throw new Error(`Embedding API error: ${response.status} - ${error}`);
			}

			const data = await response.json() as { data?: Array<{ index: number; embedding: number[] }>; error?: { message: string } };

			if (!data?.data || !Array.isArray(data.data)) {
				throw new Error('Invalid response format from Embedding API');
			}

			this.logService.debug(`[Embedding] Successfully got ${data.data.length} embeddings`);
			const sorted = data.data.sort((a, b) => a.index - b.index);
			return sorted.map(item => item.embedding);

		} catch (error) {
			this.logService.error('[Embedding] Request failed:', error);
			throw error;
		}
	}
}
