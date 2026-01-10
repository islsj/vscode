/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ISemanticSearchResult } from '../../../../services/semanticIndex/common/semanticIndexService.js';

/**
 * 对话上下文缓存
 * 每个对话的首次消息扫描后缓存，后续消息直接使用
 */
export interface IConversationContext {
	sessionId: string;
	scannedFiles: Map<string, string>;  // uri -> content
	semanticResults: ISemanticSearchResult[];
	isFirstMessage: boolean;
	createdAt: number;
}

/**
 * 对话上下文缓存服务
 */
export class ConversationContextCache extends Disposable {
	private readonly cache: Map<string, IConversationContext> = new Map();
	private readonly maxCacheSize = 10;  // 最多缓存 10 个对话
	private readonly ttlMs = 30 * 60 * 1000;  // 30 分钟过期

	constructor() {
		super();
	}

	/**
	 * 获取或创建对话上下文
	 */
	getOrCreate(sessionId: string): IConversationContext {
		let context = this.cache.get(sessionId);

		if (!context) {
			context = {
				sessionId,
				scannedFiles: new Map(),
				semanticResults: [],
				isFirstMessage: true,
				createdAt: Date.now()
			};
			this.cache.set(sessionId, context);
			this.evictOldest();
		}

		return context;
	}

	/**
	 * 标记首次消息已处理
	 */
	markFirstMessageProcessed(sessionId: string): void {
		const context = this.cache.get(sessionId);
		if (context) {
			context.isFirstMessage = false;
		}
	}

	/**
	 * 缓存语义搜索结果
	 */
	cacheSemanticResults(sessionId: string, results: ISemanticSearchResult[]): void {
		const context = this.cache.get(sessionId);
		if (context) {
			context.semanticResults = results;
		}
	}

	/**
	 * 获取缓存的语义搜索结果
	 */
	getCachedSemanticResults(sessionId: string): ISemanticSearchResult[] | undefined {
		const context = this.cache.get(sessionId);
		if (context && !context.isFirstMessage) {
			return context.semanticResults;
		}
		return undefined;
	}

	/**
	 * 缓存扫描的文件
	 */
	cacheScannedFile(sessionId: string, uri: URI, content: string): void {
		const context = this.cache.get(sessionId);
		if (context) {
			context.scannedFiles.set(uri.toString(), content);
		}
	}

	/**
	 * 获取缓存的文件内容
	 */
	getCachedFile(sessionId: string, uri: URI): string | undefined {
		const context = this.cache.get(sessionId);
		return context?.scannedFiles.get(uri.toString());
	}

	/**
	 * 检查是否是首次消息
	 */
	isFirstMessage(sessionId: string): boolean {
		const context = this.cache.get(sessionId);
		return context?.isFirstMessage ?? true;
	}

	/**
	 * 清理过期和超出限制的缓存
	 */
	private evictOldest(): void {
		const now = Date.now();

		// 删除过期的
		for (const [id, context] of this.cache) {
			if (now - context.createdAt > this.ttlMs) {
				this.cache.delete(id);
			}
		}

		// 如果还是太多，删除最旧的
		if (this.cache.size > this.maxCacheSize) {
			const entries = Array.from(this.cache.entries())
				.sort((a, b) => a[1].createdAt - b[1].createdAt);

			const deleteCount = this.cache.size - this.maxCacheSize;
			for (let i = 0; i < deleteCount; i++) {
				this.cache.delete(entries[i][0]);
			}
		}
	}

	/**
	 * 清空所有缓存
	 */
	clear(): void {
		this.cache.clear();
	}

	/**
	 * 删除特定会话的缓存
	 */
	delete(sessionId: string): void {
		this.cache.delete(sessionId);
	}
}

// 单例实例
export const conversationContextCache = new ConversationContextCache();
