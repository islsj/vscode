/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { ILogService } from '../../../../platform/log/common/log.js';

/**
 * 嵌入向量缓存条目
 */
interface CacheEntry {
	embedding: number[];
	contentHash: string;
	timestamp: number;
}

/**
 * 嵌入向量缓存
 * 避免重复计算相同内容的嵌入向量
 */
export class EmbeddingCache {
	private cache: Map<string, CacheEntry> = new Map();
	private readonly maxSize: number;
	private readonly ttlMs: number;

	constructor(
		private readonly logService: ILogService,
		maxSize: number = 10000,
		ttlMs: number = 24 * 60 * 60 * 1000 // 24 小时
	) {
		this.maxSize = maxSize;
		this.ttlMs = ttlMs;
	}

	/**
	 * 生成内容哈希
	 */
	private hashContent(content: string): string {
		let hash = 0;
		for (let i = 0; i < content.length; i++) {
			const char = content.charCodeAt(i);
			hash = ((hash << 5) - hash) + char;
			hash = hash & hash;
		}
		return hash.toString(36);
	}

	/**
	 * 生成缓存键
	 */
	private getCacheKey(uri: URI, startLine: number, endLine: number): string {
		return `${uri.toString()}:${startLine}-${endLine}`;
	}

	/**
	 * 获取缓存的嵌入向量
	 */
	get(uri: URI, startLine: number, endLine: number, content: string): number[] | undefined {
		const key = this.getCacheKey(uri, startLine, endLine);
		const entry = this.cache.get(key);

		if (!entry) {
			return undefined;
		}

		// 检查内容是否变化
		const contentHash = this.hashContent(content);
		if (entry.contentHash !== contentHash) {
			this.cache.delete(key);
			return undefined;
		}

		// 检查是否过期
		if (Date.now() - entry.timestamp > this.ttlMs) {
			this.cache.delete(key);
			return undefined;
		}

		return entry.embedding;
	}

	/**
	 * 设置缓存
	 */
	set(uri: URI, startLine: number, endLine: number, content: string, embedding: number[]): void {
		// 检查缓存大小，必要时清理
		if (this.cache.size >= this.maxSize) {
			this.evictOldest();
		}

		const key = this.getCacheKey(uri, startLine, endLine);
		this.cache.set(key, {
			embedding,
			contentHash: this.hashContent(content),
			timestamp: Date.now()
		});
	}

	/**
	 * 删除文件相关的缓存
	 */
	deleteByUri(uri: URI): void {
		const prefix = uri.toString();
		for (const key of this.cache.keys()) {
			if (key.startsWith(prefix)) {
				this.cache.delete(key);
			}
		}
	}

	/**
	 * 清除过期条目
	 */
	private evictOldest(): void {
		const now = Date.now();
		const toDelete: string[] = [];

		// 首先删除过期的
		for (const [key, entry] of this.cache.entries()) {
			if (now - entry.timestamp > this.ttlMs) {
				toDelete.push(key);
			}
		}

		for (const key of toDelete) {
			this.cache.delete(key);
		}

		// 如果还是太大，删除最旧的 20%
		if (this.cache.size >= this.maxSize) {
			const entries = Array.from(this.cache.entries())
				.sort((a, b) => a[1].timestamp - b[1].timestamp);

			const deleteCount = Math.floor(this.maxSize * 0.2);
			for (let i = 0; i < deleteCount && i < entries.length; i++) {
				this.cache.delete(entries[i][0]);
			}

			this.logService.info(`[EmbeddingCache] Evicted ${deleteCount} oldest entries`);
		}
	}

	/**
	 * 清空缓存
	 */
	clear(): void {
		this.cache.clear();
	}

	/**
	 * 获取缓存统计
	 */
	getStats(): { size: number; maxSize: number } {
		return {
			size: this.cache.size,
			maxSize: this.maxSize
		};
	}
}
