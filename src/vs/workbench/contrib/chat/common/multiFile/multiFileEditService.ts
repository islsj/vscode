/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { URI } from '../../../../../base/common/uri.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ISymbolTrackerService } from './symbolTracker.js';
import { ITransactionManagerService } from './transactionManager.js';
import { IRefactorCoordinatorService } from './refactorCoordinator.js';
import {
	IMultiFileEditService as IMultiFileEditServiceType,
	ISymbolTrackerService as ISymbolTrackerServiceType,
	ITransactionManagerService as ITransactionManagerServiceType,
	IRefactorCoordinatorService as IRefactorCoordinatorServiceType,
	IRefactorIntent,
	IRefactorResult,
	IRefactorPreview,
	IFileEdit,
	ITransactionResult,
	RefactorType,
} from './types.js';

export const IMultiFileEditService = createDecorator<IMultiFileEditServiceType>('multiFileEditService');

/**
 * 多文件编辑服务实现
 * 提供统一的多文件编辑入口
 */
export class MultiFileEditService extends Disposable implements IMultiFileEditServiceType {
	declare readonly _serviceBrand: undefined;

	constructor(
		@ISymbolTrackerService _symbolTracker: ISymbolTrackerServiceType,
		@ITransactionManagerService private readonly transactionManager: ITransactionManagerServiceType,
		@IRefactorCoordinatorService private readonly refactorCoordinator: IRefactorCoordinatorServiceType,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 执行多文件重构
	 */
	async executeRefactor(intent: IRefactorIntent): Promise<IRefactorResult> {
		this.logService.info(`[MultiFileEdit] Executing refactor: ${intent.type} - ${intent.description}`);

		const plan = await this.refactorCoordinator.planRefactor(intent);
		return this.refactorCoordinator.executeRefactor(plan);
	}

	/**
	 * 预览重构
	 */
	async previewRefactor(intent: IRefactorIntent): Promise<IRefactorPreview> {
		this.logService.info(`[MultiFileEdit] Previewing refactor: ${intent.type} - ${intent.description}`);

		const plan = await this.refactorCoordinator.planRefactor(intent);
		return this.refactorCoordinator.previewRefactor(plan);
	}

	/**
	 * 批量编辑多个文件
	 */
	async batchEdit(edits: IFileEdit[]): Promise<ITransactionResult> {
		this.logService.info(`[MultiFileEdit] Batch editing ${edits.length} files`);

		const transaction = this.transactionManager.beginTransaction();

		for (const edit of edits) {
			this.transactionManager.addEdit(transaction, edit);
		}

		return this.transactionManager.commit(transaction);
	}

	/**
	 * 符号重命名
	 */
	async renameSymbol(oldName: string, newName: string, scope?: URI[]): Promise<IRefactorResult> {
		this.logService.info(`[MultiFileEdit] Renaming symbol: ${oldName} → ${newName}`);

		const intent: IRefactorIntent = {
			type: RefactorType.Rename,
			targetSymbol: oldName,
			newName,
			description: `将 ${oldName} 重命名为 ${newName}`,
		};

		return this.executeRefactor(intent);
	}
}
