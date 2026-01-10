/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { InstantiationType, registerSingleton } from '../../../../../platform/instantiation/common/extensions.js';

// P1.1 多文件协同编辑系统
import { ISymbolTrackerService, SymbolTrackerService } from '../../common/multiFile/symbolTracker.js';
import { ITransactionManagerService, TransactionManagerService } from '../../common/multiFile/transactionManager.js';
import { IRefactorCoordinatorService, RefactorCoordinatorService } from '../../common/multiFile/refactorCoordinator.js';
import { IMultiFileEditService, MultiFileEditService } from '../../common/multiFile/multiFileEditService.js';

// P1.2 终端深度集成
import { IRiskAssessorService, RiskAssessorService } from '../../common/terminal/riskAssessor.js';
import { ICommandExecutorService, CommandExecutorService } from '../../common/terminal/commandExecutor.js';
import { ITerminalErrorAnalyzerService, TerminalErrorAnalyzerService } from '../../common/terminal/terminalErrorAnalyzer.js';
import { ITerminalIntegrationService, TerminalIntegrationService } from '../../common/terminal/terminalIntegrationService.js';

// P1.3 错误自动修复系统
import { IErrorDetectorService, ErrorDetectorService } from '../../common/errorFix/errorDetector.js';
import { IFixGeneratorService, FixGeneratorService } from '../../common/errorFix/fixGenerator.js';
import { IErrorFixService, ErrorFixService } from '../../common/errorFix/errorFixService.js';

// P1.4 智能上下文增强
import { IProjectAnalyzerService, ProjectAnalyzerService } from '../../common/context/projectAnalyzer.js';
import { ICodeStyleLearnerService, CodeStyleLearnerService } from '../../common/context/codeStyleLearner.js';
import { IMemoryManagerService, MemoryManagerService } from '../../common/context/memoryManager.js';
import { ISmartContextService, SmartContextService } from '../../common/context/smartContextService.js';

// ============== P1.1 多文件协同编辑 ==============
registerSingleton(ISymbolTrackerService, SymbolTrackerService, InstantiationType.Delayed);
registerSingleton(ITransactionManagerService, TransactionManagerService, InstantiationType.Delayed);
registerSingleton(IRefactorCoordinatorService, RefactorCoordinatorService, InstantiationType.Delayed);
registerSingleton(IMultiFileEditService, MultiFileEditService, InstantiationType.Delayed);

// ============== P1.2 终端深度集成 ==============
registerSingleton(IRiskAssessorService, RiskAssessorService, InstantiationType.Delayed);
registerSingleton(ICommandExecutorService, CommandExecutorService, InstantiationType.Delayed);
registerSingleton(ITerminalErrorAnalyzerService, TerminalErrorAnalyzerService, InstantiationType.Delayed);
registerSingleton(ITerminalIntegrationService, TerminalIntegrationService, InstantiationType.Delayed);

// ============== P1.3 错误自动修复 ==============
registerSingleton(IErrorDetectorService, ErrorDetectorService, InstantiationType.Delayed);
registerSingleton(IFixGeneratorService, FixGeneratorService, InstantiationType.Delayed);
registerSingleton(IErrorFixService, ErrorFixService, InstantiationType.Delayed);

// ============== P1.4 智能上下文增强 ==============
registerSingleton(IProjectAnalyzerService, ProjectAnalyzerService, InstantiationType.Delayed);
registerSingleton(ICodeStyleLearnerService, CodeStyleLearnerService, InstantiationType.Delayed);
registerSingleton(IMemoryManagerService, MemoryManagerService, InstantiationType.Delayed);
registerSingleton(ISmartContextService, SmartContextService, InstantiationType.Delayed);
