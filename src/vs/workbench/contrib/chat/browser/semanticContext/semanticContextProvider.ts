/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { CancellationToken } from '../../../../../base/common/cancellation.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { ISemanticIndexService, ISemanticSearchResult } from '../../../../services/semanticIndex/common/semanticIndexService.js';

/**
 * 语义上下文提供者
 * 根据用户问题检索相关代码片段，注入到 Chat 上下文
 */
export class SemanticContextProvider {

	constructor(
		@ISemanticIndexService private readonly indexService: ISemanticIndexService,
		@ILogService private readonly logService: ILogService,
	) { }

	/**
	 * 获取与查询相关的代码上下文
	 */
	async getRelevantContext(query: string, token: CancellationToken): Promise<string> {
		try {
			const results = await this.indexService.search(query, {
				maxResults: 5,
				minScore: 0.5
			}, token);

			if (results.length === 0) {
				this.logService.info('[SemanticContext] No relevant code found');
				return '';
			}

			this.logService.info(`[SemanticContext] Found ${results.length} relevant code snippets`);
			return this.formatContext(results);

		} catch (e) {
			this.logService.error('[SemanticContext] Failed to get context:', e);
			return '';
		}
	}

	/**
	 * 格式化搜索结果为上下文字符串
	 */
	private formatContext(results: ISemanticSearchResult[]): string {
		let context = '## 项目中相关代码片段\n\n';
		context += '> 以下代码片段与你的问题相关，请参考：\n\n';

		for (const result of results) {
			const { chunk, score } = result;
			const relativePath = chunk.uri.fsPath;
			const languageId = this.getLanguageId(relativePath);

			context += `### ${relativePath}:${chunk.startLine}-${chunk.endLine}`;
			if (chunk.name) {
				context += ` (${chunk.type}: ${chunk.name})`;
			}
			context += ` [相似度: ${(score * 100).toFixed(1)}%]\n`;

			context += '```' + languageId + '\n';
			context += chunk.content + '\n';
			context += '```\n\n';
		}

		return context;
	}

	private getLanguageId(path: string): string {
		const ext = path.substring(path.lastIndexOf('.'));
		const mapping: Record<string, string> = {
			'.ts': 'typescript',
			'.tsx': 'typescript',
			'.js': 'javascript',
			'.jsx': 'javascript',
			'.py': 'python',
			'.java': 'java',
			'.go': 'go',
			'.rs': 'rust',
			'.rb': 'ruby',
			'.php': 'php',
			'.vue': 'vue',
			'.html': 'html',
			'.css': 'css',
			'.scss': 'scss',
			'.json': 'json',
			'.md': 'markdown',
		};
		return mapping[ext] || 'plaintext';
	}
}
