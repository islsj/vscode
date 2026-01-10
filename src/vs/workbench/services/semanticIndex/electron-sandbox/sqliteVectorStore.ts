/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { URI } from '../../../../base/common/uri.js';
import { ICodeChunk, ISemanticSearchResult } from '../common/semanticIndexService.js';
import { IVectorStore } from '../common/vectorStore.js';
import { ILogService } from '../../../../platform/log/common/log.js';
import { INativeEnvironmentService } from '../../../../platform/environment/common/environment.js';
import * as path from '../../../../base/common/path.js';

/**
 * SQLite 向量存储实现 (Electron 端)
 * 使用 SQLite 存储嵌入向量，支持高效的相似度搜索
 */
export class SQLiteVectorStore implements IVectorStore {
	private db: any = null;
	private readonly dbPath: string;
	private initialized: boolean = false;

	constructor(
		@INativeEnvironmentService private readonly environmentService: INativeEnvironmentService,
		@ILogService private readonly logService: ILogService,
	) {
		// 数据库存储在用户数据目录下
		this.dbPath = path.join(this.environmentService.userDataPath, 'semantic-index.db');
	}

	/**
	 * 初始化数据库
	 */
	private async ensureInitialized(): Promise<void> {
		if (this.initialized) {
			return;
		}

		try {
			// 使用内存存储作为后备方案（生产环境应使用原生 SQLite 模块）
			// TODO: 集成 sql.js 或原生 better-sqlite3
			this.db = this.createInMemoryDB();

			// 创建表
			this.db.exec(`
				CREATE TABLE IF NOT EXISTS chunks (
					id TEXT PRIMARY KEY,
					uri TEXT NOT NULL,
					start_line INTEGER NOT NULL,
					end_line INTEGER NOT NULL,
					content TEXT NOT NULL,
					type TEXT NOT NULL,
					name TEXT,
					embedding BLOB,
					created_at INTEGER DEFAULT (strftime('%s', 'now'))
				);

				CREATE INDEX IF NOT EXISTS idx_chunks_uri ON chunks(uri);
				CREATE INDEX IF NOT EXISTS idx_chunks_type ON chunks(type);
			`);

			this.initialized = true;
			this.logService.info(`[SQLiteVectorStore] Initialized at: ${this.dbPath}`);

		} catch (error) {
			this.logService.error('[SQLiteVectorStore] Failed to initialize:', error);
			throw error;
		}
	}

	async upsert(chunks: ICodeChunk[]): Promise<void> {
		await this.ensureInitialized();

		const stmt = this.db.prepare(`
			INSERT OR REPLACE INTO chunks (id, uri, start_line, end_line, content, type, name, embedding)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)
		`);

		const insertMany = this.db.transaction((chunks: ICodeChunk[]) => {
			for (const chunk of chunks) {
				if (!chunk.embedding) {
					continue;
				}
				stmt.run(
					chunk.id,
					chunk.uri.toString(),
					chunk.startLine,
					chunk.endLine,
					chunk.content,
					chunk.type,
					chunk.name || null,
					Buffer.from(new Float32Array(chunk.embedding).buffer)
				);
			}
		});

		insertMany(chunks);
		this.logService.info(`[SQLiteVectorStore] Upserted ${chunks.length} chunks`);
	}

	async delete(uri: URI): Promise<void> {
		await this.ensureInitialized();

		const stmt = this.db.prepare('DELETE FROM chunks WHERE uri = ?');
		const result = stmt.run(uri.toString());
		this.logService.info(`[SQLiteVectorStore] Deleted ${result.changes} chunks for: ${uri.fsPath}`);
	}

	async search(queryEmbedding: number[], topK: number, minScore: number): Promise<ISemanticSearchResult[]> {
		await this.ensureInitialized();

		const results: ISemanticSearchResult[] = [];

		// 获取所有有嵌入向量的 chunks
		const stmt = this.db.prepare('SELECT * FROM chunks WHERE embedding IS NOT NULL');
		const rows = stmt.all();

		for (const row of rows) {
			const embedding = this.bufferToFloatArray(row.embedding);
			const score = this.cosineSimilarity(queryEmbedding, embedding);

			if (score >= minScore) {
				results.push({
					chunk: {
						id: row.id,
						uri: URI.parse(row.uri),
						startLine: row.start_line,
						endLine: row.end_line,
						content: row.content,
						type: row.type,
						name: row.name,
						embedding
					},
					score
				});
			}
		}

		// 排序并返回 top K
		results.sort((a, b) => b.score - a.score);
		return results.slice(0, topK);
	}

	async clear(): Promise<void> {
		await this.ensureInitialized();

		this.db.exec('DELETE FROM chunks');
		this.logService.info('[SQLiteVectorStore] Cleared all chunks');
	}

	async getStats(): Promise<{ totalChunks: number; totalFiles: number }> {
		await this.ensureInitialized();

		const chunkCount = this.db.prepare('SELECT COUNT(*) as count FROM chunks').get();
		const fileCount = this.db.prepare('SELECT COUNT(DISTINCT uri) as count FROM chunks').get();

		return {
			totalChunks: chunkCount.count,
			totalFiles: fileCount.count
		};
	}

	/**
	 * Buffer 转 Float32Array
	 */
	private bufferToFloatArray(buffer: Buffer): number[] {
		const floatArray = new Float32Array(buffer.buffer, buffer.byteOffset, buffer.length / 4);
		return Array.from(floatArray);
	}

	/**
	 * 余弦相似度计算
	 */
	private cosineSimilarity(a: number[], b: number[]): number {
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
		return magnitude === 0 ? 0 : dotProduct / magnitude;
	}

	/**
	 * 创建内存数据库（简化实现）
	 */
	private createInMemoryDB(): any {
		const chunks = new Map<string, any>();

		return {
			exec: (_sql: string) => { /* no-op for in-memory */ },
			prepare: (sql: string) => ({
				run: (...args: any[]) => {
					if (sql.includes('INSERT') || sql.includes('REPLACE')) {
						chunks.set(args[0], {
							id: args[0],
							uri: args[1],
							start_line: args[2],
							end_line: args[3],
							content: args[4],
							type: args[5],
							name: args[6],
							embedding: args[7]
						});
						return { changes: 1 };
					}
					if (sql.includes('DELETE')) {
						const uriToDelete = args[0];
						let deleted = 0;
						for (const [key, value] of chunks) {
							if (value.uri === uriToDelete) {
								chunks.delete(key);
								deleted++;
							}
						}
						return { changes: deleted };
					}
					return { changes: 0 };
				},
				all: () => Array.from(chunks.values()),
				get: () => ({ count: chunks.size })
			}),
			close: () => chunks.clear()
		};
	}

	/**
	 * 关闭数据库连接
	 */
	dispose(): void {
		if (this.db) {
			this.db.close();
			this.db = null;
			this.initialized = false;
		}
	}
}
