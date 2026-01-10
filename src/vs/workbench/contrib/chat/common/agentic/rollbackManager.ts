/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { generateUuid } from '../../../../../base/common/uuid.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	IRollbackManagerService as IRollbackManagerServiceType,
	ICheckpoint,
	IFileChange,
} from './types.js';

export const IRollbackManagerService = createDecorator<IRollbackManagerServiceType>('rollbackManagerService');

/**
 * 回滚管理器实现
 */
export class RollbackManagerService extends Disposable implements IRollbackManagerServiceType {
	declare readonly _serviceBrand: undefined;

	// executionId -> checkpoints
	private readonly checkpointsMap = new Map<string, ICheckpoint[]>();

	// executionId -> file changes history
	private readonly changesMap = new Map<string, IFileChange[]>();

	constructor(
		@ILogService private readonly logService: ILogService,
		@IFileService private readonly fileService: IFileService,
	) {
		super();
		this.logService.info('[RollbackManager] Service initialized');
	}

	async createCheckpoint(executionId: string, stepId: string, description: string): Promise<ICheckpoint> {
		this.logService.info(`[RollbackManager] Creating checkpoint for execution ${executionId}, step ${stepId}`);

		// 获取当前已变更的文件列表
		const changes = this.changesMap.get(executionId) || [];
		const fileSnapshots = new Map<string, string>();

		// 保存当前文件状态
		for (const change of changes) {
			try {
				if (change.type !== 'delete') {
					const content = await this.fileService.readFile(change.uri);
					fileSnapshots.set(change.uri.toString(), content.value.toString());
				}
			} catch (error) {
				this.logService.warn(`[RollbackManager] Failed to snapshot file ${change.uri.fsPath}:`, error);
			}
		}

		const checkpoint: ICheckpoint = {
			id: generateUuid(),
			stepId,
			timestamp: Date.now(),
			fileSnapshots,
			description,
		};

		// 存储检查点
		const checkpoints = this.checkpointsMap.get(executionId) || [];
		checkpoints.push(checkpoint);
		this.checkpointsMap.set(executionId, checkpoints);

		this.logService.info(`[RollbackManager] Checkpoint ${checkpoint.id} created with ${fileSnapshots.size} file snapshots`);

		return checkpoint;
	}

	async rollbackToCheckpoint(checkpointId: string): Promise<void> {
		this.logService.info(`[RollbackManager] Rolling back to checkpoint ${checkpointId}`);

		// 找到检查点
		let targetCheckpoint: ICheckpoint | undefined;
		let executionId: string | undefined;

		for (const [execId, checkpoints] of this.checkpointsMap) {
			const found = checkpoints.find(c => c.id === checkpointId);
			if (found) {
				targetCheckpoint = found;
				executionId = execId;
				break;
			}
		}

		if (!targetCheckpoint) {
			throw new Error(`Checkpoint not found: ${checkpointId}`);
		}

		// 恢复文件状态
		const { VSBuffer } = await import('../../../../../base/common/buffer.js');

		for (const [uriString, content] of targetCheckpoint.fileSnapshots) {
			try {
				const uri = URI.parse(uriString);
				await this.fileService.writeFile(uri, VSBuffer.fromString(content));
				this.logService.info(`[RollbackManager] Restored file: ${uri.fsPath}`);
			} catch (error) {
				this.logService.error(`[RollbackManager] Failed to restore file ${uriString}:`, error);
				throw error;
			}
		}

		// 移除此检查点之后的所有检查点
		if (executionId) {
			const checkpoints = this.checkpointsMap.get(executionId) || [];
			const checkpointIndex = checkpoints.findIndex(c => c.id === checkpointId);
			if (checkpointIndex !== -1) {
				this.checkpointsMap.set(executionId, checkpoints.slice(0, checkpointIndex + 1));
			}
		}

		this.logService.info(`[RollbackManager] Rollback to checkpoint ${checkpointId} completed`);
	}

	async rollbackLastStep(executionId: string): Promise<void> {
		this.logService.info(`[RollbackManager] Rolling back last step for execution ${executionId}`);

		const changes = this.changesMap.get(executionId) || [];

		if (changes.length === 0) {
			this.logService.info(`[RollbackManager] No changes to rollback`);
			return;
		}

		// 获取最后一批变更（同一步骤的变更）
		const lastChange = changes[changes.length - 1];
		const lastStepChanges = changes.filter((c, i) => i === changes.length - 1 || changes[i + 1] === lastChange);

		const { VSBuffer } = await import('../../../../../base/common/buffer.js');

		// 逆序回滚
		for (let i = lastStepChanges.length - 1; i >= 0; i--) {
			const change = lastStepChanges[i];
			try {
				switch (change.type) {
					case 'create':
						// 删除创建的文件
						await this.fileService.del(change.uri);
						this.logService.info(`[RollbackManager] Deleted created file: ${change.uri.fsPath}`);
						break;

					case 'modify':
						// 恢复原始内容
						if (change.beforeContent !== undefined) {
							await this.fileService.writeFile(change.uri, VSBuffer.fromString(change.beforeContent));
							this.logService.info(`[RollbackManager] Restored modified file: ${change.uri.fsPath}`);
						}
						break;

					case 'delete':
						// 恢复删除的文件
						if (change.beforeContent !== undefined) {
							await this.fileService.writeFile(change.uri, VSBuffer.fromString(change.beforeContent));
							this.logService.info(`[RollbackManager] Restored deleted file: ${change.uri.fsPath}`);
						}
						break;
				}
			} catch (error) {
				this.logService.error(`[RollbackManager] Failed to rollback change for ${change.uri.fsPath}:`, error);
				throw error;
			}
		}

		// 从变更历史中移除
		const remainingChanges = changes.slice(0, changes.length - lastStepChanges.length);
		this.changesMap.set(executionId, remainingChanges);

		this.logService.info(`[RollbackManager] Rolled back ${lastStepChanges.length} changes`);
	}

	async rollbackAll(executionId: string): Promise<void> {
		this.logService.info(`[RollbackManager] Rolling back all changes for execution ${executionId}`);

		const changes = this.changesMap.get(executionId) || [];

		if (changes.length === 0) {
			this.logService.info(`[RollbackManager] No changes to rollback`);
			return;
		}

		const { VSBuffer } = await import('../../../../../base/common/buffer.js');

		// 逆序回滚所有变更
		for (let i = changes.length - 1; i >= 0; i--) {
			const change = changes[i];
			try {
				switch (change.type) {
					case 'create':
						await this.fileService.del(change.uri);
						break;

					case 'modify':
						if (change.beforeContent !== undefined) {
							await this.fileService.writeFile(change.uri, VSBuffer.fromString(change.beforeContent));
						}
						break;

					case 'delete':
						if (change.beforeContent !== undefined) {
							await this.fileService.writeFile(change.uri, VSBuffer.fromString(change.beforeContent));
						}
						break;
				}
			} catch (error) {
				this.logService.error(`[RollbackManager] Failed to rollback change for ${change.uri.fsPath}:`, error);
				// 继续尝试回滚其他变更
			}
		}

		// 清空变更历史
		this.changesMap.delete(executionId);
		this.checkpointsMap.delete(executionId);

		this.logService.info(`[RollbackManager] Rolled back all ${changes.length} changes`);
	}

	getCheckpoints(executionId: string): ICheckpoint[] {
		return this.checkpointsMap.get(executionId) || [];
	}

	async clearCheckpoints(executionId: string): Promise<void> {
		this.checkpointsMap.delete(executionId);
		this.changesMap.delete(executionId);
		this.logService.info(`[RollbackManager] Cleared checkpoints for execution ${executionId}`);
	}

	/**
	 * 记录文件变更（供步骤执行器调用）
	 */
	recordChange(executionId: string, change: IFileChange): void {
		const changes = this.changesMap.get(executionId) || [];
		changes.push(change);
		this.changesMap.set(executionId, changes);
		this.logService.debug(`[RollbackManager] Recorded change: ${change.type} ${change.uri.fsPath}`);
	}

	/**
	 * 获取执行的所有变更
	 */
	getChanges(executionId: string): IFileChange[] {
		return this.changesMap.get(executionId) || [];
	}
}
