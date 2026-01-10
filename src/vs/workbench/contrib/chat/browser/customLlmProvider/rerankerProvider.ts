/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { IConfigurationService } from '../../../../../platform/configuration/common/configuration.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IRequestService, asJson } from '../../../../../platform/request/common/request.js';

/**
 * Reranker 结果
 */
export interface IRerankerResult {
	readonly index: number;
	readonly relevanceScore: number;
	readonly document?: string;
}

/**
 * Reranker Provider
 * 使用 Qwen3-Reranker-8B 对搜索结果进行重排序
 */
export class RerankerProvider {

	constructor(
		private readonly configService: IConfigurationService,
		private readonly logService: ILogService,
		private readonly requestService: IRequestService,
	) { }

	/**
	 * 对文档进行重排序
	 * @param query 查询文本
	 * @param documents 待排序的文档列表
	 * @param topN 返回前 N 个结果
	 */
	async rerank(
		query: string,
		documents: string[],
		topN: number = 5,
		token: CancellationToken
	): Promise<IRerankerResult[]> {
		// 使用 SiliconFlow 配置
		const apiKey = this.configService.getValue<string>('chat.siliconflow.apiKey');
		const baseUrl = this.configService.getValue<string>('chat.siliconflow.baseUrl')
			|| 'https://api.siliconflow.cn';

		if (!apiKey) {
			this.logService.warn('[Reranker] API key not configured, skipping rerank');
			return documents.slice(0, topN).map((doc, index) => ({
				index,
				relevanceScore: 1 - index * 0.1,
				document: doc,
			}));
		}

		if (token.isCancellationRequested) {
			throw new Error('Rerank request cancelled');
		}

		const model = this.configService.getValue<string>('chat.siliconflow.rerankerModel')
			|| 'Qwen/Qwen3-Reranker-8B';

		const url = `${baseUrl}/v1/rerank`;
		const body = JSON.stringify({
			model,
			query,
			documents,
			top_n: topN,
			return_documents: true,
		});

		try {
			this.logService.debug(`[Reranker] Requesting ${url} with model ${model}`);

			const context = await this.requestService.request({
				type: 'POST',
				url,
				headers: {
					'Content-Type': 'application/json',
					'Authorization': `Bearer ${apiKey}`,
				},
				data: body,
			}, CancellationToken.None);

			const data = await asJson<{
				results: Array<{
					index: number;
					relevance_score: number;
					document?: { text: string };
				}>;
			}>(context);

			if (!data?.results || !Array.isArray(data.results)) {
				throw new Error('Invalid response format from Reranker API');
			}

			return data.results.map(item => ({
				index: item.index,
				relevanceScore: item.relevance_score,
				document: item.document?.text,
			}));

		} catch (error) {
			this.logService.error('[Reranker] Request failed:', error);
			// 失败时返回原始顺序
			return documents.slice(0, topN).map((doc, index) => ({
				index,
				relevanceScore: 1 - index * 0.1,
				document: doc,
			}));
		}
	}
}
