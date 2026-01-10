/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { IFileService } from '../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	IFixGeneratorService as IFixGeneratorServiceType,
	IDetectedError,
	IFixProposal,
	IFixEdit,
	IErrorAnalysis,
	ErrorType,
	ErrorCategory,
} from './types.js';

export const IFixGeneratorService = createDecorator<IFixGeneratorServiceType>('fixGeneratorService');

/**
 * 修复生成服务实现
 */
export class FixGeneratorService extends Disposable implements IFixGeneratorServiceType {
	declare readonly _serviceBrand: undefined;

	private proposalCounter = 0;

	constructor(
		@IFileService _fileService: IFileService,
		@ILogService private readonly logService: ILogService,
	) {
		super();
	}

	/**
	 * 为错误生成修复方案
	 */
	async generateFixes(error: IDetectedError): Promise<IFixProposal[]> {
		this.logService.info(`[FixGenerator] Generating fixes for: ${error.code} - ${error.message}`);

		const proposals: IFixProposal[] = [];

		switch (error.type) {
			case ErrorType.TypeScript:
				proposals.push(...await this.generateTypeScriptFixes(error));
				break;
			case ErrorType.ESLint:
				proposals.push(...await this.generateESLintFixes(error));
				break;
			case ErrorType.Import:
				proposals.push(...await this.generateImportFixes(error));
				break;
			default:
				proposals.push(...await this.generateGenericFixes(error));
		}

		this.logService.info(`[FixGenerator] Generated ${proposals.length} fix proposals`);
		return proposals.sort((a, b) => b.confidence - a.confidence);
	}

	/**
	 * 根据错误分析生成修复方案
	 */
	async generateFixesForAnalysis(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];

		switch (analysis.category) {
			case ErrorCategory.MissingImport:
				proposals.push(...await this.generateMissingImportFixes(analysis));
				break;
			case ErrorCategory.TypeMismatch:
				proposals.push(...await this.generateTypeMismatchFixes(analysis));
				break;
			case ErrorCategory.UndefinedVariable:
				proposals.push(...await this.generateUndefinedVariableFixes(analysis));
				break;
			case ErrorCategory.UnusedCode:
				proposals.push(...await this.generateUnusedCodeFixes(analysis));
				break;
			case ErrorCategory.MissingProperty:
				proposals.push(...await this.generateMissingPropertyFixes(analysis));
				break;
			case ErrorCategory.NullReference:
				proposals.push(...await this.generateNullReferenceFixes(analysis));
				break;
			default:
				proposals.push(...await this.generateFixes(analysis.error));
		}

		return proposals;
	}

	/**
	 * 检查错误是否可以自动修复
	 */
	canAutoFix(error: IDetectedError): boolean {
		const autoFixableCodes = [
			'TS2304', 'TS2307', 'TS6133', 'TS7006',
			'no-unused-vars', '@typescript-eslint/no-unused-vars',
			'semi', 'quotes', 'indent',
		];

		return error.code ? autoFixableCodes.includes(error.code) : false;
	}

	// ============== TypeScript 修复 ==============

	private async generateTypeScriptFixes(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const code = error.code || '';

		switch (code) {
			case 'TS2304': // Cannot find name 'X'
				proposals.push(...await this.fixCannotFindName(error));
				break;

			case 'TS2307': // Cannot find module 'X'
				proposals.push(...await this.fixCannotFindModule(error));
				break;

			case 'TS2339': // Property 'X' does not exist on type 'Y'
				proposals.push(...await this.fixPropertyNotExist(error));
				break;

			case 'TS2345': // Argument of type 'X' is not assignable to parameter of type 'Y'
				proposals.push(...await this.fixTypeMismatch(error));
				break;

			case 'TS2322': // Type 'X' is not assignable to type 'Y'
				proposals.push(...await this.fixTypeAssignment(error));
				break;

			case 'TS6133': // 'X' is declared but its value is never read
				proposals.push(...await this.fixUnusedVariable(error));
				break;

			case 'TS7006': // Parameter 'X' implicitly has an 'any' type
				proposals.push(...await this.fixImplicitAny(error));
				break;

			case 'TS2532': // Object is possibly 'undefined'
			case 'TS2531': // Object is possibly 'null'
				proposals.push(...await this.fixPossiblyUndefined(error));
				break;
		}

		return proposals;
	}

	private async fixCannotFindName(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const nameMatch = error.message.match(/Cannot find name '(\w+)'/);

		if (nameMatch) {
			const missingName = nameMatch[1];

			// 建议添加导入
			proposals.push(this.createProposal(error, {
				description: `添加 import { ${missingName} }`,
				edits: [{
					uri: error.uri,
					range: new Range(1, 1, 1, 1),
					newText: `import { ${missingName} } from './${missingName.toLowerCase()}';\n`,
				}],
				confidence: 0.6,
				autoApplicable: false,
			}));

			// 建议声明变量
			proposals.push(this.createProposal(error, {
				description: `声明变量 ${missingName}`,
				edits: [{
					uri: error.uri,
					range: new Range(error.range.startLineNumber, 1, error.range.startLineNumber, 1),
					newText: `const ${missingName} = undefined; // TODO: Initialize\n`,
				}],
				confidence: 0.4,
				autoApplicable: false,
			}));
		}

		return proposals;
	}

	private async fixCannotFindModule(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const moduleMatch = error.message.match(/Cannot find module '([^']+)'/);

		if (moduleMatch) {
			const moduleName = moduleMatch[1];

			if (!moduleName.startsWith('.')) {
				// npm 包
				proposals.push(this.createProposal(error, {
					description: `安装包 ${moduleName}`,
					commands: [`npm install ${moduleName}`],
					confidence: 0.9,
					autoApplicable: true,
				}));

				// 类型定义
				if (!moduleName.startsWith('@types/')) {
					proposals.push(this.createProposal(error, {
						description: `安装类型定义 @types/${moduleName}`,
						commands: [`npm install -D @types/${moduleName}`],
						confidence: 0.7,
						autoApplicable: true,
					}));
				}
			} else {
				// 本地模块
				proposals.push(this.createProposal(error, {
					description: '检查导入路径是否正确',
					confidence: 0.5,
					autoApplicable: false,
				}));
			}
		}

		return proposals;
	}

	private async fixPropertyNotExist(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const match = error.message.match(/Property '(\w+)' does not exist on type '(\w+)'/);

		if (match) {
			const propertyName = match[1];

			// 使用类型断言
			proposals.push(this.createProposal(error, {
				description: `使用类型断言 (as any).${propertyName}`,
				edits: [{
					uri: error.uri,
					range: error.range,
					newText: `(${propertyName} as any)`,
				}],
				confidence: 0.5,
				autoApplicable: false,
				sideEffects: ['可能隐藏类型错误'],
			}));

			// 使用可选链
			proposals.push(this.createProposal(error, {
				description: `使用可选链 ?.${propertyName}`,
				confidence: 0.6,
				autoApplicable: false,
			}));
		}

		return proposals;
	}

	private async fixTypeMismatch(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];

		proposals.push(this.createProposal(error, {
			description: '使用类型断言',
			confidence: 0.5,
			autoApplicable: false,
			sideEffects: ['可能隐藏类型错误'],
		}));

		proposals.push(this.createProposal(error, {
			description: '修改参数类型',
			confidence: 0.6,
			autoApplicable: false,
		}));

		return proposals;
	}

	private async fixTypeAssignment(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];

		proposals.push(this.createProposal(error, {
			description: '使用类型断言 as',
			confidence: 0.5,
			autoApplicable: false,
		}));

		proposals.push(this.createProposal(error, {
			description: '修改变量类型定义',
			confidence: 0.6,
			autoApplicable: false,
		}));

		return proposals;
	}

	private async fixUnusedVariable(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const match = error.message.match(/'(\w+)' is declared but/);

		if (match) {
			const varName = match[1];

			// 添加下划线前缀
			proposals.push(this.createProposal(error, {
				description: `重命名为 _${varName} 表示有意不使用`,
				edits: [{
					uri: error.uri,
					range: error.range,
					newText: `_${varName}`,
				}],
				confidence: 0.8,
				autoApplicable: true,
			}));

			// 删除未使用的变量
			proposals.push(this.createProposal(error, {
				description: '删除未使用的变量',
				confidence: 0.7,
				autoApplicable: false,
			}));
		}

		return proposals;
	}

	private async fixImplicitAny(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const match = error.message.match(/Parameter '(\w+)'/);

		if (match) {
			const paramName = match[1];

			proposals.push(this.createProposal(error, {
				description: `添加类型注解 ${paramName}: any`,
				edits: [{
					uri: error.uri,
					range: error.range,
					newText: `${paramName}: any`,
				}],
				confidence: 0.7,
				autoApplicable: true,
				sideEffects: ['使用 any 会失去类型检查'],
			}));

			proposals.push(this.createProposal(error, {
				description: `添加类型注解 ${paramName}: unknown`,
				edits: [{
					uri: error.uri,
					range: error.range,
					newText: `${paramName}: unknown`,
				}],
				confidence: 0.8,
				autoApplicable: true,
			}));
		}

		return proposals;
	}

	private async fixPossiblyUndefined(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];

		proposals.push(this.createProposal(error, {
			description: '添加空值检查 if (x)',
			confidence: 0.8,
			autoApplicable: false,
		}));

		proposals.push(this.createProposal(error, {
			description: '使用可选链 ?.',
			confidence: 0.7,
			autoApplicable: false,
		}));

		proposals.push(this.createProposal(error, {
			description: '使用非空断言 !',
			confidence: 0.5,
			autoApplicable: false,
			sideEffects: ['如果值确实为空会导致运行时错误'],
		}));

		return proposals;
	}

	// ============== ESLint 修复 ==============

	private async generateESLintFixes(error: IDetectedError): Promise<IFixProposal[]> {
		const proposals: IFixProposal[] = [];
		const code = error.code || '';

		if (code === 'no-unused-vars' || code === '@typescript-eslint/no-unused-vars') {
			proposals.push(...await this.fixUnusedVariable(error));
		}

		// 通用 ESLint 修复
		proposals.push(this.createProposal(error, {
			description: '禁用此行的 ESLint 规则',
			edits: [{
				uri: error.uri,
				range: new Range(error.range.startLineNumber, 1, error.range.startLineNumber, 1),
				newText: `// eslint-disable-next-line ${code}\n`,
			}],
			confidence: 0.4,
			autoApplicable: true,
		}));

		return proposals;
	}

	// ============== Import 修复 ==============

	private async generateImportFixes(error: IDetectedError): Promise<IFixProposal[]> {
		return this.fixCannotFindModule(error);
	}

	// ============== 分类修复 ==============

	private async generateMissingImportFixes(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		return this.fixCannotFindModule(analysis.error);
	}

	private async generateTypeMismatchFixes(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		return this.fixTypeMismatch(analysis.error);
	}

	private async generateUndefinedVariableFixes(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		return this.fixCannotFindName(analysis.error);
	}

	private async generateUnusedCodeFixes(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		return this.fixUnusedVariable(analysis.error);
	}

	private async generateMissingPropertyFixes(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		return this.fixPropertyNotExist(analysis.error);
	}

	private async generateNullReferenceFixes(analysis: IErrorAnalysis): Promise<IFixProposal[]> {
		return this.fixPossiblyUndefined(analysis.error);
	}

	// ============== 通用修复 ==============

	private async generateGenericFixes(error: IDetectedError): Promise<IFixProposal[]> {
		return [
			this.createProposal(error, {
				description: '检查并手动修复',
				confidence: 0.2,
				autoApplicable: false,
			}),
		];
	}

	// ============== 辅助方法 ==============

	private createProposal(error: IDetectedError, options: {
		description: string;
		edits?: IFixEdit[];
		commands?: string[];
		confidence: number;
		autoApplicable: boolean;
		sideEffects?: string[];
	}): IFixProposal {
		return {
			id: `fix-${++this.proposalCounter}`,
			errorId: error.id,
			description: options.description,
			confidence: options.confidence,
			edits: options.edits || [],
			commands: options.commands,
			sideEffects: options.sideEffects,
			autoApplicable: options.autoApplicable,
		};
	}
}
