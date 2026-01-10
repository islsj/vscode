/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { ICodeChunk, ISemanticSearchResult } from './semanticIndexService.js';

/**
 * 向量存储接口
 */
export interface IVectorStore {
	upsert(chunks: ICodeChunk[]): Promise<void>;
	delete(uri: URI): Promise<void>;
	search(queryEmbedding: number[], topK: number, minScore: number): Promise<ISemanticSearchResult[]>;
	clear(): Promise<void>;
	getStats(): Promise<{ totalChunks: number; totalFiles: number }>;
}

/**
 * 计算余弦相似度
 */
function cosineSimilarity(a: number[], b: number[]): number {
	if (a.length !== b.length) {
		return 0;
	}

	let dotProduct = 0;
	let normA = 0;
	let normB = 0;

	for (let i = 0; i < a.length; i++) {
		dotProduct += a[i] * b[i];
		normA += a[i] * a[i];
		normB += b[i] * b[i];
	}

	const magnitude = Math.sqrt(normA) * Math.sqrt(normB);
	if (magnitude === 0) {
		return 0;
	}

	return dotProduct / magnitude;
}

/**
 * 内存向量存储实现
 */
export class InMemoryVectorStore implements IVectorStore {
	private chunks: Map<string, ICodeChunk> = new Map();
	private fileIndex: Map<string, Set<string>> = new Map(); // uri -> chunk ids

	async upsert(chunks: ICodeChunk[]): Promise<void> {
		for (const chunk of chunks) {
			if (!chunk.embedding) {
				continue;
			}

			this.chunks.set(chunk.id, chunk);

			// 更新文件索引
			const uriKey = chunk.uri.toString();
			if (!this.fileIndex.has(uriKey)) {
				this.fileIndex.set(uriKey, new Set());
			}
			this.fileIndex.get(uriKey)!.add(chunk.id);
		}
	}

	async delete(uri: URI): Promise<void> {
		const uriKey = uri.toString();
		const chunkIds = this.fileIndex.get(uriKey);

		if (chunkIds) {
			for (const id of chunkIds) {
				this.chunks.delete(id);
			}
			this.fileIndex.delete(uriKey);
		}
	}

	async search(queryEmbedding: number[], topK: number, minScore: number): Promise<ISemanticSearchResult[]> {
		const results: ISemanticSearchResult[] = [];

		for (const chunk of this.chunks.values()) {
			if (!chunk.embedding) {
				continue;
			}

			const score = cosineSimilarity(queryEmbedding, chunk.embedding);
			if (score >= minScore) {
				results.push({ chunk, score });
			}
		}

		// 按分数降序排序
		results.sort((a, b) => b.score - a.score);

		return results.slice(0, topK);
	}

	async clear(): Promise<void> {
		this.chunks.clear();
		this.fileIndex.clear();
	}

	async getStats(): Promise<{ totalChunks: number; totalFiles: number }> {
		return {
			totalChunks: this.chunks.size,
			totalFiles: this.fileIndex.size
		};
	}
}

/**
 * IndexedDB 向量存储实现（浏览器端）
 */
export class IndexedDBVectorStore implements IVectorStore {
	private dbName = 'vscode-semantic-index';
	private storeName = 'chunks';
	private db: IDBDatabase | null = null;

	private async getDB(): Promise<IDBDatabase> {
		if (this.db) {
			return this.db;
		}

		return new Promise((resolve, reject) => {
			const request = indexedDB.open(this.dbName, 1);

			request.onerror = () => reject(request.error);

			request.onsuccess = () => {
				this.db = request.result;
				resolve(this.db);
			};

			request.onupgradeneeded = (event) => {
				const db = (event.target as IDBOpenDBRequest).result;
				if (!db.objectStoreNames.contains(this.storeName)) {
					const store = db.createObjectStore(this.storeName, { keyPath: 'id' });
					store.createIndex('uri', 'uriString', { unique: false });
				}
			};
		});
	}

	async upsert(chunks: ICodeChunk[]): Promise<void> {
		const db = await this.getDB();
		const transaction = db.transaction(this.storeName, 'readwrite');
		const store = transaction.objectStore(this.storeName);

		for (const chunk of chunks) {
			if (!chunk.embedding) {
				continue;
			}

			const record = {
				...chunk,
				uriString: chunk.uri.toString()
			};
			store.put(record);
		}

		return new Promise((resolve, reject) => {
			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		});
	}

	async delete(uri: URI): Promise<void> {
		const db = await this.getDB();
		const transaction = db.transaction(this.storeName, 'readwrite');
		const store = transaction.objectStore(this.storeName);
		const index = store.index('uri');
		const uriKey = uri.toString();

		return new Promise((resolve, reject) => {
			const request = index.openCursor(IDBKeyRange.only(uriKey));

			request.onsuccess = (event) => {
				const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
				if (cursor) {
					cursor.delete();
					cursor.continue();
				}
			};

			transaction.oncomplete = () => resolve();
			transaction.onerror = () => reject(transaction.error);
		});
	}

	async search(queryEmbedding: number[], topK: number, minScore: number): Promise<ISemanticSearchResult[]> {
		const db = await this.getDB();
		const transaction = db.transaction(this.storeName, 'readonly');
		const store = transaction.objectStore(this.storeName);

		return new Promise((resolve, reject) => {
			const results: ISemanticSearchResult[] = [];
			const request = store.openCursor();

			request.onsuccess = (event) => {
				const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
				if (cursor) {
					const record = cursor.value;
					if (record.embedding) {
						const score = cosineSimilarity(queryEmbedding, record.embedding);
						if (score >= minScore) {
							const chunk: ICodeChunk = {
								id: record.id,
								uri: URI.parse(record.uriString),
								startLine: record.startLine,
								endLine: record.endLine,
								content: record.content,
								type: record.type,
								name: record.name,
								embedding: record.embedding
							};
							results.push({ chunk, score });
						}
					}
					cursor.continue();
				} else {
					// 排序并返回 top K
					results.sort((a, b) => b.score - a.score);
					resolve(results.slice(0, topK));
				}
			};

			request.onerror = () => reject(request.error);
		});
	}

	async clear(): Promise<void> {
		const db = await this.getDB();
		const transaction = db.transaction(this.storeName, 'readwrite');
		const store = transaction.objectStore(this.storeName);

		return new Promise((resolve, reject) => {
			const request = store.clear();
			request.onsuccess = () => resolve();
			request.onerror = () => reject(request.error);
		});
	}

	async getStats(): Promise<{ totalChunks: number; totalFiles: number }> {
		const db = await this.getDB();
		const transaction = db.transaction(this.storeName, 'readonly');
		const store = transaction.objectStore(this.storeName);

		return new Promise((resolve, reject) => {
			const countRequest = store.count();
			const files = new Set<string>();

			const cursorRequest = store.openCursor();
			cursorRequest.onsuccess = (event) => {
				const cursor = (event.target as IDBRequest<IDBCursorWithValue>).result;
				if (cursor) {
					files.add(cursor.value.uriString);
					cursor.continue();
				}
			};

			countRequest.onsuccess = () => {
				// Wait for cursor to complete
				setTimeout(() => {
					resolve({
						totalChunks: countRequest.result,
						totalFiles: files.size
					});
				}, 100);
			};

			countRequest.onerror = () => reject(countRequest.error);
		});
	}
}
