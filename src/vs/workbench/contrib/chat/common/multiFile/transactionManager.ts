/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { VSBuffer } from '../../../../../base/common/buffer.js';
import {
	ITransactionManagerService as ITransactionManagerServiceType,
	IEditTransaction,
	IFileEdit,
	ITransactionResult,
	IEditConflict,
	TransactionStatus,
	ITextEdit,
} from './types.js';

export const ITransactionManagerService = createDecorator<ITransactionManagerServiceType>('transactionManagerService');

/**
 * 事务管理器实现
 * 确保多文件编辑的原子性
 */
export class TransactionManagerService extends Disposable implements ITransactionManagerServiceType {
	declare readonly _serviceBrand: undefined;

	private transactionCounter = 0;
	private readonly backups = new Map<string, Map<string, string>>(); // transactionId -> uri -> content

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 开始新事务
	 */
	beginTransaction(): IEditTransaction {
		const id = `tx-${++this.transactionCounter}-${Date.now()}`;

		this.logService.info(`[TransactionManager] Beginning transaction: ${id}`);

		return {
			id,
			startTime: Date.now(),
			edits: [],
			status: TransactionStatus.Pending,
		};
	}

	/**
	 * 添加编辑到事务
	 */
	addEdit(transaction: IEditTransaction, edit: IFileEdit): void {
		if (transaction.status !== TransactionStatus.Pending) {
			throw new Error(`Cannot add edit to transaction in status: ${transaction.status}`);
		}

		transaction.edits.push(edit);
		this.logService.debug(`[TransactionManager] Added edit to ${transaction.id}: ${edit.uri.fsPath}`);
	}

	/**
	 * 提交事务
	 */
	async commit(transaction: IEditTransaction): Promise<ITransactionResult> {
		this.logService.info(`[TransactionManager] Committing transaction: ${transaction.id} with ${transaction.edits.length} edits`);

		if (transaction.status !== TransactionStatus.Pending) {
			return {
				transaction,
				success: false,
				appliedEdits: [],
				error: `Transaction is not in pending status: ${transaction.status}`,
			};
		}

		// 检测冲突
		const conflicts = await this.detectConflicts(transaction);
		if (conflicts.length > 0) {
			transaction.status = TransactionStatus.Failed;
			return {
				transaction,
				success: false,
				appliedEdits: [],
				error: `Conflicts detected: ${conflicts.map(c => c.reason).join(', ')}`,
			};
		}

		transaction.status = TransactionStatus.InProgress;

		// 备份所有将要修改的文件
		await this.backupFiles(transaction);

		const appliedEdits: IFileEdit[] = [];
		const failedEdits: IFileEdit[] = [];

		try {
			// 应用所有编辑
			for (const edit of transaction.edits) {
				try {
					await this.applyFileEdit(edit);
					appliedEdits.push(edit);
				} catch (error) {
					this.logService.error(`[TransactionManager] Failed to apply edit: ${edit.uri.fsPath}`, error);
					failedEdits.push(edit);
					throw error; // 触发回滚
				}
			}

			transaction.status = TransactionStatus.Committed;
			this.cleanupBackups(transaction.id);

			this.logService.info(`[TransactionManager] Transaction committed successfully: ${transaction.id}`);

			return {
				transaction,
				success: true,
				appliedEdits,
			};
		} catch (error) {
			// 回滚已应用的编辑
			this.logService.warn(`[TransactionManager] Transaction failed, rolling back: ${transaction.id}`);
			await this.rollback(transaction);

			return {
				transaction,
				success: false,
				appliedEdits: [],
				error: String(error),
			};
		}
	}

	/**
	 * 回滚事务
	 */
	async rollback(transaction: IEditTransaction): Promise<void> {
		this.logService.info(`[TransactionManager] Rolling back transaction: ${transaction.id}`);

		const backups = this.backups.get(transaction.id);
		if (!backups) {
			this.logService.warn(`[TransactionManager] No backups found for transaction: ${transaction.id}`);
			return;
		}

		for (const [uriString, content] of backups) {
			try {
				const uri = URI.parse(uriString);
				await this.fileService.writeFile(uri, VSBuffer.fromString(content));
				this.logService.debug(`[TransactionManager] Restored file: ${uri.fsPath}`);
			} catch (error) {
				this.logService.error(`[TransactionManager] Failed to restore file: ${uriString}`, error);
			}
		}

		transaction.status = TransactionStatus.RolledBack;
		this.cleanupBackups(transaction.id);

		this.logService.info(`[TransactionManager] Transaction rolled back: ${transaction.id}`);
	}

	/**
	 * 检测编辑冲突
	 */
	async detectConflicts(transaction: IEditTransaction): Promise<IEditConflict[]> {
		const conflicts: IEditConflict[] = [];

		// 按文件分组编辑
		const editsByFile = new Map<string, ITextEdit[]>();
		for (const edit of transaction.edits) {
			const key = edit.uri.toString();
			const existing = editsByFile.get(key) || [];
			existing.push(...edit.edits);
			editsByFile.set(key, existing);
		}

		// 检测同一文件内的重叠编辑
		for (const [uriString, edits] of editsByFile) {
			const overlapping = this.findOverlappingEdits(edits);
			if (overlapping.length > 0) {
				conflicts.push({
					uri: URI.parse(uriString),
					conflictingEdits: overlapping,
					reason: '编辑范围重叠',
				});
			}
		}

		return conflicts;
	}

	/**
	 * 备份文件
	 */
	private async backupFiles(transaction: IEditTransaction): Promise<void> {
		const backups = new Map<string, string>();

		for (const edit of transaction.edits) {
			const uriString = edit.uri.toString();
			if (backups.has(uriString)) {
				continue;
			}

			try {
				if (!edit.isNewFile) {
					const content = await this.fileService.readFile(edit.uri);
					backups.set(uriString, content.value.toString());
				}
			} catch {
				// 文件不存在，无需备份
			}
		}

		this.backups.set(transaction.id, backups);
	}

	/**
	 * 清理备份
	 */
	private cleanupBackups(transactionId: string): void {
		this.backups.delete(transactionId);
	}

	/**
	 * 应用单个文件编辑
	 */
	private async applyFileEdit(edit: IFileEdit): Promise<void> {
		if (edit.isDelete) {
			await this.fileService.del(edit.uri);
			return;
		}

		if (edit.newUri) {
			// 重命名/移动文件
			await this.fileService.move(edit.uri, edit.newUri, true);
			return;
		}

		// 读取现有内容（如果存在）
		let content = '';
		if (!edit.isNewFile) {
			try {
				const existing = await this.fileService.readFile(edit.uri);
				content = existing.value.toString();
			} catch {
				// 文件不存在
			}
		}

		// 应用文本编辑（从后向前应用，避免位置偏移）
		const sortedEdits = [...edit.edits].sort((a, b) => {
			if (a.range.startLineNumber !== b.range.startLineNumber) {
				return b.range.startLineNumber - a.range.startLineNumber;
			}
			return b.range.startColumn - a.range.startColumn;
		});

		const lines = content.split('\n');

		for (const textEdit of sortedEdits) {
			const startLine = textEdit.range.startLineNumber - 1;
			const endLine = textEdit.range.endLineNumber - 1;
			const startCol = textEdit.range.startColumn - 1;
			const endCol = textEdit.range.endColumn - 1;

			if (startLine >= 0 && startLine < lines.length) {
				const beforeText = lines[startLine].substring(0, startCol);
				const afterText = endLine < lines.length ? lines[endLine].substring(endCol) : '';

				const newLines = textEdit.newText.split('\n');
				newLines[0] = beforeText + newLines[0];
				newLines[newLines.length - 1] = newLines[newLines.length - 1] + afterText;

				lines.splice(startLine, endLine - startLine + 1, ...newLines);
			} else if (startLine >= lines.length) {
				// 追加到文件末尾
				lines.push(textEdit.newText);
			}
		}

		const newContent = lines.join('\n');
		await this.fileService.writeFile(edit.uri, VSBuffer.fromString(newContent));
	}

	/**
	 * 查找重叠的编辑
	 */
	private findOverlappingEdits(edits: ITextEdit[]): ITextEdit[] {
		const overlapping: ITextEdit[] = [];

		for (let i = 0; i < edits.length; i++) {
			for (let j = i + 1; j < edits.length; j++) {
				if (this.rangesOverlap(edits[i].range, edits[j].range)) {
					if (!overlapping.includes(edits[i])) {
						overlapping.push(edits[i]);
					}
					if (!overlapping.includes(edits[j])) {
						overlapping.push(edits[j]);
					}
				}
			}
		}

		return overlapping;
	}

	/**
	 * 检查范围是否重叠
	 */
	private rangesOverlap(a: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number },
		b: { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number }): boolean {
		// 如果 a 完全在 b 之前或之后，则不重叠
		if (a.endLineNumber < b.startLineNumber ||
			(a.endLineNumber === b.startLineNumber && a.endColumn <= b.startColumn)) {
			return false;
		}
		if (b.endLineNumber < a.startLineNumber ||
			(b.endLineNumber === a.startLineNumber && b.endColumn <= a.startColumn)) {
			return false;
		}
		return true;
	}
}
