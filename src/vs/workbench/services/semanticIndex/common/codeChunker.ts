/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { ICodeChunk } from './semanticIndexService.js';

/**
 * 代码分块器 - 将代码文件切分成语义块
 */
export class CodeChunker {
	private static readonly MIN_CHUNK_SIZE = 100;   // 最小 100 字符
	private static readonly OVERLAP_LINES = 3;      // 重叠行数

	/**
	 * 将代码文件切分成语义块
	 */
	chunkFile(uri: URI, content: string, languageId: string): ICodeChunk[] {
		switch (languageId) {
			case 'typescript':
			case 'javascript':
			case 'typescriptreact':
			case 'javascriptreact':
				return this.chunkByAST(uri, content, languageId);
			case 'python':
				return this.chunkByIndentation(uri, content);
			default:
				return this.chunkByLines(uri, content);
		}
	}

	/**
	 * 基于 AST 的分块（TypeScript/JavaScript）
	 */
	private chunkByAST(uri: URI, content: string, _lang: string): ICodeChunk[] {
		const chunks: ICodeChunk[] = [];
		const lines = content.split('\n');

		// 匹配函数、类、接口、类型定义
		const patterns = [
			/^(export\s+)?(async\s+)?function\s+(\w+)/,
			/^(export\s+)?class\s+(\w+)/,
			/^(export\s+)?interface\s+(\w+)/,
			/^(export\s+)?type\s+(\w+)/,
			/^(export\s+)?const\s+(\w+)\s*=\s*(async\s+)?\(/,
			/^(export\s+)?const\s+(\w+)\s*=\s*(async\s+)?function/,
		];

		let currentChunk: { startLine: number; endLine: number; name: string; type: ICodeChunk['type'] } | null = null;
		let braceCount = 0;
		let inMultiLineComment = false;

		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const trimmedLine = line.trim();

			// 处理多行注释
			if (trimmedLine.includes('/*') && !trimmedLine.includes('*/')) {
				inMultiLineComment = true;
			}
			if (trimmedLine.includes('*/')) {
				inMultiLineComment = false;
			}
			if (inMultiLineComment) {
				continue;
			}

			// 检查是否是新的代码块开始
			if (currentChunk === null) {
				for (const pattern of patterns) {
					const match = trimmedLine.match(pattern);
					if (match) {
						const name = match[3] || match[2] || 'anonymous';
						const type = trimmedLine.includes('class') ? 'class' :
							trimmedLine.includes('interface') || trimmedLine.includes('type') ? 'block' : 'function';
						currentChunk = { startLine: i + 1, endLine: i + 1, name, type };
						braceCount = 0;
						break;
					}
				}
			}

			// 计算大括号
			if (currentChunk) {
				braceCount += (line.match(/{/g) || []).length;
				braceCount -= (line.match(/}/g) || []).length;

				currentChunk.endLine = i + 1;

				// 代码块结束
				if (braceCount <= 0 && trimmedLine.includes('}')) {
					const chunkContent = lines.slice(currentChunk.startLine - 1, currentChunk.endLine).join('\n');

					if (chunkContent.length >= CodeChunker.MIN_CHUNK_SIZE) {
						chunks.push({
							id: `${uri.toString()}-${currentChunk.startLine}-${currentChunk.endLine}`,
							uri,
							startLine: currentChunk.startLine,
							endLine: currentChunk.endLine,
							content: chunkContent,
							type: currentChunk.type,
							name: currentChunk.name
						});
					}
					currentChunk = null;
					braceCount = 0;
				}
			}
		}

		// 如果没有找到任何块，按行分块
		if (chunks.length === 0) {
			return this.chunkByLines(uri, content);
		}

		return chunks;
	}

	/**
	 * 基于缩进的分块（Python）
	 */
	private chunkByIndentation(uri: URI, content: string): ICodeChunk[] {
		const chunks: ICodeChunk[] = [];
		const lines = content.split('\n');

		const defPattern = /^(async\s+)?def\s+(\w+)|^class\s+(\w+)/;
		let currentChunk: { startLine: number; endLine: number; name: string; type: ICodeChunk['type']; indent: number } | null = null;

		for (let i = 0; i < lines.length; i++) {
			const line = lines[i];
			const trimmedLine = line.trim();
			const indent = line.search(/\S/);

			const match = trimmedLine.match(defPattern);
			if (match) {
				// 保存之前的块
				if (currentChunk) {
					const chunkContent = lines.slice(currentChunk.startLine - 1, currentChunk.endLine).join('\n');
					if (chunkContent.length >= CodeChunker.MIN_CHUNK_SIZE) {
						chunks.push({
							id: `${uri.toString()}-${currentChunk.startLine}-${currentChunk.endLine}`,
							uri,
							startLine: currentChunk.startLine,
							endLine: currentChunk.endLine,
							content: chunkContent,
							type: currentChunk.type,
							name: currentChunk.name
						});
					}
				}

				const name = match[2] || match[3] || 'anonymous';
				const type = trimmedLine.startsWith('class') ? 'class' : 'function';
				currentChunk = { startLine: i + 1, endLine: i + 1, name, type, indent };
			} else if (currentChunk) {
				// 检查是否仍在当前块内
				if (trimmedLine === '' || indent > currentChunk.indent) {
					currentChunk.endLine = i + 1;
				} else if (indent <= currentChunk.indent && trimmedLine !== '') {
					// 块结束
					const chunkContent = lines.slice(currentChunk.startLine - 1, currentChunk.endLine).join('\n');
					if (chunkContent.length >= CodeChunker.MIN_CHUNK_SIZE) {
						chunks.push({
							id: `${uri.toString()}-${currentChunk.startLine}-${currentChunk.endLine}`,
							uri,
							startLine: currentChunk.startLine,
							endLine: currentChunk.endLine,
							content: chunkContent,
							type: currentChunk.type,
							name: currentChunk.name
						});
					}
					currentChunk = null;
				}
			}
		}

		// 处理最后一个块
		if (currentChunk) {
			const chunkContent = lines.slice(currentChunk.startLine - 1, currentChunk.endLine).join('\n');
			if (chunkContent.length >= CodeChunker.MIN_CHUNK_SIZE) {
				chunks.push({
					id: `${uri.toString()}-${currentChunk.startLine}-${currentChunk.endLine}`,
					uri,
					startLine: currentChunk.startLine,
					endLine: currentChunk.endLine,
					content: chunkContent,
					type: currentChunk.type,
					name: currentChunk.name
				});
			}
		}

		if (chunks.length === 0) {
			return this.chunkByLines(uri, content);
		}

		return chunks;
	}

	/**
	 * 按行数分块（通用方案）
	 */
	private chunkByLines(uri: URI, content: string): ICodeChunk[] {
		const chunks: ICodeChunk[] = [];
		const lines = content.split('\n');
		const chunkSize = 50; // 每块 50 行

		for (let i = 0; i < lines.length; i += chunkSize - CodeChunker.OVERLAP_LINES) {
			const startLine = i + 1;
			const endLine = Math.min(i + chunkSize, lines.length);
			const chunkContent = lines.slice(i, endLine).join('\n');

			if (chunkContent.length >= CodeChunker.MIN_CHUNK_SIZE) {
				chunks.push({
					id: `${uri.toString()}-${startLine}-${endLine}`,
					uri,
					startLine,
					endLine,
					content: chunkContent,
					type: 'block',
				});
			}

			if (endLine >= lines.length) {
				break;
			}
		}

		return chunks;
	}
}
