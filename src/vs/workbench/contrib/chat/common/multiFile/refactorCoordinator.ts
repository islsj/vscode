/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import { ISymbolTrackerService } from './symbolTracker.js';
import { ITransactionManagerService } from './transactionManager.js';
import {
	IRefactorCoordinatorService as IRefactorCoordinatorServiceType,
	ISymbolTrackerService as ISymbolTrackerServiceType,
	ITransactionManagerService as ITransactionManagerServiceType,
	IRefactorIntent,
	IRefactorPlan,
	IRefactorStep,
	IRefactorResult,
	IRefactorPreview,
	IFilePreview,
	IFileEdit,
	ITextEdit,
	ISymbolReference,
	RefactorType,
	RiskLevel,
	SymbolReferenceKind,
} from './types.js';

export const IRefactorCoordinatorService = createDecorator<IRefactorCoordinatorServiceType>('refactorCoordinatorService');

/**
 * 重构协调器实现
 * 协调多文件重构操作
 */
export class RefactorCoordinatorService extends Disposable implements IRefactorCoordinatorServiceType {
	declare readonly _serviceBrand: undefined;

	private planCounter = 0;
	private readonly activePlans = new Map<string, IRefactorPlan>();

	private readonly _onRefactorStart = this._register(new Emitter<IRefactorPlan>());
	readonly onRefactorStart: Event<IRefactorPlan> = this._onRefactorStart.event;

	private readonly _onRefactorProgress = this._register(new Emitter<{ plan: IRefactorPlan; progress: number }>());
	readonly onRefactorProgress: Event<{ plan: IRefactorPlan; progress: number }> = this._onRefactorProgress.event;

	private readonly _onRefactorComplete = this._register(new Emitter<IRefactorResult>());
	readonly onRefactorComplete: Event<IRefactorResult> = this._onRefactorComplete.event;

	constructor(
		@ISymbolTrackerService private readonly symbolTracker: ISymbolTrackerServiceType,
		@ITransactionManagerService private readonly transactionManager: ITransactionManagerServiceType,
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 规划重构操作
	 */
	async planRefactor(intent: IRefactorIntent): Promise<IRefactorPlan> {
		this.logService.info(`[RefactorCoordinator] Planning refactor: ${intent.type} - ${intent.description}`);

		const planId = `plan-${++this.planCounter}-${Date.now()}`;

		let steps: IRefactorStep[] = [];
		let riskLevel = RiskLevel.Low;
		const warnings: string[] = [];

		switch (intent.type) {
			case RefactorType.Rename:
				const renameResult = await this.planRename(intent);
				steps = renameResult.steps;
				riskLevel = renameResult.riskLevel;
				warnings.push(...renameResult.warnings);
				break;

			case RefactorType.Move:
				const moveResult = await this.planMove(intent);
				steps = moveResult.steps;
				riskLevel = moveResult.riskLevel;
				warnings.push(...moveResult.warnings);
				break;

			case RefactorType.Extract:
				const extractResult = await this.planExtract(intent);
				steps = extractResult.steps;
				riskLevel = extractResult.riskLevel;
				warnings.push(...extractResult.warnings);
				break;

			default:
				warnings.push(`重构类型 ${intent.type} 暂未实现`);
		}

		const plan: IRefactorPlan = {
			id: planId,
			intent,
			steps,
			estimatedChanges: steps.reduce((sum, s) => sum + s.edits.length, 0),
			riskLevel,
			warnings,
		};

		this.activePlans.set(planId, plan);

		this.logService.info(`[RefactorCoordinator] Plan created: ${planId} with ${steps.length} steps`);

		return plan;
	}

	/**
	 * 执行重构
	 */
	async executeRefactor(plan: IRefactorPlan): Promise<IRefactorResult> {
		this.logService.info(`[RefactorCoordinator] Executing refactor plan: ${plan.id}`);

		this._onRefactorStart.fire(plan);

		const transaction = this.transactionManager.beginTransaction();

		try {
			const totalSteps = plan.steps.length;

			for (let i = 0; i < plan.steps.length; i++) {
				const step = plan.steps[i];

				this.logService.debug(`[RefactorCoordinator] Executing step ${i + 1}/${totalSteps}: ${step.description}`);

				for (const edit of step.edits) {
					this.transactionManager.addEdit(transaction, edit);
				}

				this._onRefactorProgress.fire({
					plan,
					progress: ((i + 1) / totalSteps) * 100,
				});
			}

			const result = await this.transactionManager.commit(transaction);

			const refactorResult: IRefactorResult = {
				success: result.success,
				plan,
				appliedEdits: result.appliedEdits,
				failedEdits: [],
				error: result.error,
			};

			this._onRefactorComplete.fire(refactorResult);
			this.activePlans.delete(plan.id);

			this.logService.info(`[RefactorCoordinator] Refactor ${result.success ? 'completed' : 'failed'}: ${plan.id}`);

			return refactorResult;

		} catch (error) {
			this.logService.error(`[RefactorCoordinator] Refactor failed:`, error);

			const result: IRefactorResult = {
				success: false,
				plan,
				appliedEdits: [],
				failedEdits: plan.steps.flatMap(s => s.edits),
				error: String(error),
			};

			this._onRefactorComplete.fire(result);
			return result;
		}
	}

	/**
	 * 预览重构变更
	 */
	async previewRefactor(plan: IRefactorPlan): Promise<IRefactorPreview> {
		this.logService.info(`[RefactorCoordinator] Generating preview for plan: ${plan.id}`);

		const fileEdits = new Map<string, IFileEdit[]>();

		// 按文件分组编辑
		for (const step of plan.steps) {
			for (const edit of step.edits) {
				const key = edit.uri.toString();
				const existing = fileEdits.get(key) || [];
				existing.push(edit);
				fileEdits.set(key, existing);
			}
		}

		const files: IFilePreview[] = [];

		for (const [uriString, edits] of fileEdits) {
			const uri = URI.parse(uriString);
			const preview = await this.generateFilePreview(uri, edits);
			files.push(preview);
		}

		return {
			plan,
			files,
			totalChanges: plan.estimatedChanges,
			riskLevel: plan.riskLevel,
			warnings: plan.warnings,
		};
	}

	/**
	 * 取消重构
	 */
	async cancelRefactor(planId: string): Promise<void> {
		this.logService.info(`[RefactorCoordinator] Cancelling refactor plan: ${planId}`);
		this.activePlans.delete(planId);
	}

	/**
	 * 规划重命名操作
	 */
	private async planRename(intent: IRefactorIntent): Promise<{ steps: IRefactorStep[]; riskLevel: RiskLevel; warnings: string[] }> {
		const { targetSymbol, newName } = intent;

		if (!targetSymbol || !newName) {
			return {
				steps: [],
				riskLevel: RiskLevel.Low,
				warnings: ['缺少重命名所需的参数'],
			};
		}

		const impact = await this.symbolTracker.analyzeRenameImpact(targetSymbol, newName);

		const steps: IRefactorStep[] = [];

		// 按文件分组引用
		const refsByFile = new Map<string, ISymbolReference[]>();
		for (const ref of impact.references) {
			const key = ref.uri.toString();
			const existing = refsByFile.get(key) || [];
			existing.push(ref);
			refsByFile.set(key, existing);
		}

		let stepOrder = 0;

		// 为每个文件创建一个步骤
		for (const [uriString, refs] of refsByFile) {
			const uri = URI.parse(uriString);

			const edits: ITextEdit[] = refs.map(ref => ({
				range: ref.range,
				newText: newName,
			}));

			// 如果是定义文件且是文件名包含符号名，考虑重命名文件
			const fileName = uri.path.split('/').pop() || '';
			const fileNameWithoutExt = fileName.replace(/\.\w+$/, '');
			const shouldRenameFile = fileNameWithoutExt.toLowerCase() === targetSymbol.toLowerCase();

			const fileEdit: IFileEdit = {
				uri,
				edits,
				newUri: shouldRenameFile ? URI.joinPath(URI.joinPath(uri, '..'), fileName.replace(targetSymbol, newName)) : undefined,
			};

			steps.push({
				id: `step-${++stepOrder}`,
				description: shouldRenameFile
					? `重命名文件 ${fileName} 并更新 ${refs.length} 处引用`
					: `更新文件 ${fileName} 中的 ${refs.length} 处引用`,
				edits: [fileEdit],
				order: stepOrder,
				canFail: false,
			});
		}

		return {
			steps,
			riskLevel: impact.riskLevel,
			warnings: impact.warnings,
		};
	}

	/**
	 * 规划移动操作
	 */
	private async planMove(intent: IRefactorIntent): Promise<{ steps: IRefactorStep[]; riskLevel: RiskLevel; warnings: string[] }> {
		const { targetUri, newName } = intent;

		if (!targetUri || !newName) {
			return {
				steps: [],
				riskLevel: RiskLevel.Low,
				warnings: ['缺少移动所需的参数'],
			};
		}

		const newUri = URI.file(newName);
		const warnings: string[] = [];

		// 查找所有导入此文件的地方
		const fileName = targetUri.path.split('/').pop()?.replace(/\.\w+$/, '') || '';
		const references = await this.symbolTracker.findReferences(fileName);
		const importRefs = references.filter(r => r.kind === SymbolReferenceKind.Import);

		const steps: IRefactorStep[] = [];

		// 步骤1: 移动文件
		steps.push({
			id: 'step-1',
			description: `移动文件到 ${newUri.fsPath}`,
			edits: [{
				uri: targetUri,
				edits: [],
				newUri,
			}],
			order: 1,
			canFail: false,
		});

		// 步骤2: 更新导入路径
		if (importRefs.length > 0) {
			warnings.push(`需要更新 ${importRefs.length} 处导入路径`);

			// 这里简化处理，实际需要计算相对路径变化
			for (const ref of importRefs as ISymbolReference[]) {
				steps.push({
					id: `step-import-${steps.length + 1}`,
					description: `更新 ${ref.uri.fsPath} 中的导入路径`,
					edits: [{
						uri: ref.uri,
						edits: [{
							range: ref.range,
							newText: this.calculateNewImportPath(ref.uri, targetUri, newUri),
						}],
					}],
					order: steps.length + 1,
					canFail: true,
				});
			}
		}

		return {
			steps,
			riskLevel: importRefs.length > 5 ? RiskLevel.Medium : RiskLevel.Low,
			warnings,
		};
	}

	/**
	 * 规划提取操作
	 */
	private async planExtract(intent: IRefactorIntent): Promise<{ steps: IRefactorStep[]; riskLevel: RiskLevel; warnings: string[] }> {
		// 提取功能的基础实现
		return {
			steps: [],
			riskLevel: RiskLevel.Low,
			warnings: ['提取功能暂未完全实现'],
		};
	}

	/**
	 * 生成文件预览
	 */
	private async generateFilePreview(uri: URI, edits: IFileEdit[]): Promise<IFilePreview> {
		let originalContent = '';
		let isNewFile = false;

		try {
			const content = await this.fileService.readFile(uri);
			originalContent = content.value.toString();
		} catch {
			isNewFile = true;
		}

		// 应用编辑生成新内容
		let newContent = originalContent;
		const allTextEdits = edits.flatMap(e => e.edits);

		// 从后向前应用编辑
		const sortedEdits = [...allTextEdits].sort((a, b) => {
			if (a.range.startLineNumber !== b.range.startLineNumber) {
				return b.range.startLineNumber - a.range.startLineNumber;
			}
			return b.range.startColumn - a.range.startColumn;
		});

		const lines = newContent.split('\n');

		for (const edit of sortedEdits) {
			const startLine = edit.range.startLineNumber - 1;
			const endLine = edit.range.endLineNumber - 1;
			const startCol = edit.range.startColumn - 1;
			const endCol = edit.range.endColumn - 1;

			if (startLine >= 0 && startLine < lines.length) {
				const beforeText = lines[startLine].substring(0, startCol);
				const afterText = endLine < lines.length ? lines[endLine].substring(endCol) : '';

				const newLines = edit.newText.split('\n');
				newLines[0] = beforeText + newLines[0];
				newLines[newLines.length - 1] = newLines[newLines.length - 1] + afterText;

				lines.splice(startLine, endLine - startLine + 1, ...newLines);
			}
		}

		newContent = lines.join('\n');

		return {
			uri,
			originalContent,
			newContent,
			changeCount: allTextEdits.length,
			isNewFile,
			isDelete: edits.some(e => e.isDelete),
		};
	}

	/**
	 * 计算新的导入路径
	 */
	private calculateNewImportPath(fromUri: URI, oldTargetUri: URI, newTargetUri: URI): string {
		// 简化实现，返回相对路径
		const fromDir = URI.joinPath(fromUri, '..');
		const newRelative = this.getRelativePath(fromDir, newTargetUri);
		return newRelative;
	}

	/**
	 * 获取相对路径
	 */
	private getRelativePath(from: URI, to: URI): string {
		const fromParts = from.path.split('/').filter(Boolean);
		const toParts = to.path.split('/').filter(Boolean);

		let commonLength = 0;
		for (let i = 0; i < Math.min(fromParts.length, toParts.length); i++) {
			if (fromParts[i] === toParts[i]) {
				commonLength++;
			} else {
				break;
			}
		}

		const upCount = fromParts.length - commonLength;
		const downParts = toParts.slice(commonLength);

		const relativeParts = [
			...Array(upCount).fill('..'),
			...downParts,
		];

		let result = relativeParts.join('/');
		if (!result.startsWith('.')) {
			result = './' + result;
		}

		// 移除扩展名
		result = result.replace(/\.\w+$/, '');

		return result;
	}
}
