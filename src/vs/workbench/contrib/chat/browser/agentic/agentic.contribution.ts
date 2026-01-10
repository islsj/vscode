/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { registerSingleton, InstantiationType } from '../../../../../platform/instantiation/common/extensions.js';
import { ITaskPlannerService, TaskPlannerService } from '../../common/agentic/taskPlanner.js';
import { IExecutionTrackerService, ExecutionTrackerService } from '../../common/agentic/executionTracker.js';
import { IStepExecutorService, StepExecutorService } from '../../common/agentic/stepExecutor.js';
import { IRollbackManagerService, RollbackManagerService } from '../../common/agentic/rollbackManager.js';
import { IAgenticService, AgenticService } from '../../common/agentic/agenticService.js';

// Register services
registerSingleton(ITaskPlannerService, TaskPlannerService, InstantiationType.Delayed);
registerSingleton(IExecutionTrackerService, ExecutionTrackerService, InstantiationType.Delayed);
registerSingleton(IStepExecutorService, StepExecutorService, InstantiationType.Delayed);
registerSingleton(IRollbackManagerService, RollbackManagerService, InstantiationType.Delayed);
registerSingleton(IAgenticService, AgenticService, InstantiationType.Delayed);
