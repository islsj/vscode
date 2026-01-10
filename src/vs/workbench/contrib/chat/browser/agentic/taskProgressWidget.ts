/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable, DisposableStore } from '../../../../../base/common/lifecycle.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { $, append, clearNode } from '../../../../../base/browser/dom.js';
import { IThemeService } from '../../../../../platform/theme/common/themeService.js';
import { Button } from '../../../../../base/browser/ui/button/button.js';
import { defaultButtonStyles } from '../../../../../platform/theme/browser/defaultStyles.js';
import {
	IExecutionProgressEvent,
	StepStatus,
	IExecutionStep,
} from '../../common/agentic/types.js';
import { IAgenticService, IAgenticTaskEvent } from '../../common/agentic/agenticService.js';

/**
 * 任务进度组件
 */
export class TaskProgressWidget extends Disposable {
	private readonly container: HTMLElement;
	private readonly stepsContainer: HTMLElement;
	private readonly buttonsContainer: HTMLElement;
	private readonly disposables = this._register(new DisposableStore());

	private currentTaskId: string | undefined;
	private steps: IExecutionStep[] = [];

	constructor(
		parent: HTMLElement,
		@ILogService private readonly logService: ILogService,
		@IThemeService _themeService: IThemeService,
		@IAgenticService private readonly agenticService: IAgenticService,
	) {
		super();

		// 创建容器
		this.container = append(parent, $('.task-progress-widget'));
		this.container.style.display = 'none';

		// 标题
		const header = append(this.container, $('.task-progress-header'));
		const title = append(header, $('.task-progress-title'));
		title.textContent = '🔄 任务执行中';

		// 步骤列表
		this.stepsContainer = append(this.container, $('.task-progress-steps'));

		// 按钮区
		this.buttonsContainer = append(this.container, $('.task-progress-buttons'));

		// 监听事件
		this._register(this.agenticService.onDidTaskEvent(event => {
			this.handleTaskEvent(event);
		}));

		this._register(this.agenticService.onDidProgressChange(event => {
			this.handleProgressChange(event);
		}));

		this.applyStyles();
	}

	private applyStyles(): void {
		const style = document.createElement('style');
		style.textContent = `
			.task-progress-widget {
				border: 1px solid var(--vscode-panel-border);
				border-radius: 6px;
				margin: 8px 0;
				padding: 12px;
				background: var(--vscode-editor-background);
			}

			.task-progress-header {
				display: flex;
				align-items: center;
				margin-bottom: 12px;
			}

			.task-progress-title {
				font-weight: 600;
				font-size: 13px;
			}

			.task-progress-steps {
				margin-bottom: 12px;
			}

			.task-step {
				display: flex;
				align-items: center;
				padding: 6px 0;
				font-size: 12px;
			}

			.task-step-icon {
				width: 20px;
				margin-right: 8px;
				text-align: center;
			}

			.task-step-pending .task-step-icon {
				color: var(--vscode-descriptionForeground);
			}

			.task-step-in_progress .task-step-icon {
				color: var(--vscode-progressBar-background);
				animation: spin 1s linear infinite;
			}

			.task-step-completed .task-step-icon {
				color: var(--vscode-testing-iconPassed);
			}

			.task-step-failed .task-step-icon {
				color: var(--vscode-testing-iconFailed);
			}

			.task-step-skipped .task-step-icon {
				color: var(--vscode-descriptionForeground);
			}

			@keyframes spin {
				from { transform: rotate(0deg); }
				to { transform: rotate(360deg); }
			}

			.task-step-description {
				flex: 1;
			}

			.task-step-duration {
				color: var(--vscode-descriptionForeground);
				font-size: 11px;
				margin-left: 8px;
			}

			.task-progress-buttons {
				display: flex;
				gap: 8px;
			}

			.task-progress-buttons .monaco-button {
				flex: 1;
			}
		`;
		document.head.appendChild(style);
	}

	/**
	 * 显示任务进度
	 */
	show(taskId: string, steps: IExecutionStep[]): void {
		this.currentTaskId = taskId;
		this.steps = steps;
		this.container.style.display = 'block';
		this.renderSteps();
		this.renderButtons();
	}

	/**
	 * 隐藏任务进度
	 */
	hide(): void {
		this.container.style.display = 'none';
		this.currentTaskId = undefined;
	}

	private renderSteps(): void {
		clearNode(this.stepsContainer);

		const state = this.currentTaskId ? this.agenticService.getTaskState(this.currentTaskId) : undefined;

		for (let i = 0; i < this.steps.length; i++) {
			const step = this.steps[i];
			const result = state?.stepResults.find(r => r.stepId === step.id);
			const isCurrentStep = state?.currentStepIndex === i;

			let status: StepStatus;
			if (result) {
				status = result.status;
			} else if (isCurrentStep) {
				status = StepStatus.InProgress;
			} else {
				status = StepStatus.Pending;
			}

			const stepEl = append(this.stepsContainer, $(`.task-step.task-step-${status}`));

			// 图标
			const iconEl = append(stepEl, $('.task-step-icon'));
			iconEl.appendChild(this.getStatusIcon(status));

			// 描述
			const descEl = append(stepEl, $('.task-step-description'));
			descEl.textContent = `${i + 1}. ${step.description}`;

			// 持续时间
			if (result?.duration) {
				const durationEl = append(stepEl, $('.task-step-duration'));
				durationEl.textContent = this.formatDuration(result.duration);
			}
		}
	}

	private renderButtons(): void {
		clearNode(this.buttonsContainer);
		this.disposables.clear();

		const state = this.currentTaskId ? this.agenticService.getTaskState(this.currentTaskId) : undefined;

		if (!state || state.status === 'completed' || state.status === 'failed' || state.status === 'cancelled') {
			// 已完成，显示关闭按钮
			const closeButton = new Button(this.buttonsContainer, { ...defaultButtonStyles });
			closeButton.label = '关闭';
			this.disposables.add(closeButton);
			this.disposables.add(closeButton.onDidClick(() => this.hide()));
			return;
		}

		if (state.status === 'paused') {
			// 暂停状态，显示恢复和取消按钮
			const resumeButton = new Button(this.buttonsContainer, { ...defaultButtonStyles });
			resumeButton.label = '▶ 恢复';
			this.disposables.add(resumeButton);
			this.disposables.add(resumeButton.onDidClick(() => {
				if (this.currentTaskId) {
					this.agenticService.resumeTask(this.currentTaskId);
				}
			}));

			const cancelButton = new Button(this.buttonsContainer, { ...defaultButtonStyles, secondary: true });
			cancelButton.label = '✕ 取消';
			this.disposables.add(cancelButton);
			this.disposables.add(cancelButton.onDidClick(() => {
				if (this.currentTaskId) {
					this.agenticService.cancelTask(this.currentTaskId);
				}
			}));
		} else {
			// 运行状态，显示暂停和取消按钮
			const pauseButton = new Button(this.buttonsContainer, { ...defaultButtonStyles });
			pauseButton.label = '⏸ 暂停';
			this.disposables.add(pauseButton);
			this.disposables.add(pauseButton.onDidClick(() => {
				if (this.currentTaskId) {
					this.agenticService.pauseTask(this.currentTaskId);
				}
			}));

			const cancelButton = new Button(this.buttonsContainer, { ...defaultButtonStyles, secondary: true });
			cancelButton.label = '✕ 取消';
			this.disposables.add(cancelButton);
			this.disposables.add(cancelButton.onDidClick(() => {
				if (this.currentTaskId) {
					this.agenticService.cancelTask(this.currentTaskId);
				}
			}));
		}

		// 回滚按钮（如果有检查点）
		if (state.checkpoints.length > 0) {
			const rollbackButton = new Button(this.buttonsContainer, { ...defaultButtonStyles, secondary: true });
			rollbackButton.label = '↩ 回滚';
			this.disposables.add(rollbackButton);
			this.disposables.add(rollbackButton.onDidClick(() => {
				if (this.currentTaskId) {
					this.agenticService.rollbackTask(this.currentTaskId);
				}
			}));
		}
	}

	private getStatusIcon(status: StepStatus): HTMLElement {
		const icon = document.createElement('span');

		switch (status) {
			case StepStatus.Pending:
				icon.textContent = '⏳';
				break;
			case StepStatus.InProgress:
				icon.textContent = '🔄';
				break;
			case StepStatus.Completed:
				icon.textContent = '✅';
				break;
			case StepStatus.Failed:
				icon.textContent = '❌';
				break;
			case StepStatus.Skipped:
				icon.textContent = '⏭';
				break;
			case StepStatus.WaitingConfirmation:
				icon.textContent = '⏸';
				break;
		}

		return icon;
	}

	private formatDuration(ms: number): string {
		if (ms < 1000) {
			return `${ms}ms`;
		}
		return `${(ms / 1000).toFixed(1)}s`;
	}

	private handleTaskEvent(event: IAgenticTaskEvent): void {
		if (event.taskId !== this.currentTaskId) {
			return;
		}

		switch (event.type) {
			case 'started':
				this.logService.info(`[TaskProgressWidget] Task started: ${event.taskId}`);
				break;

			case 'completed':
			case 'failed':
			case 'cancelled':
				this.renderSteps();
				this.renderButtons();
				break;
		}
	}

	private handleProgressChange(event: IExecutionProgressEvent): void {
		const state = this.currentTaskId ? this.agenticService.getTaskState(this.currentTaskId) : undefined;
		if (!state || state.planId !== event.planId) {
			return;
		}

		// 更新步骤显示
		this.renderSteps();

		// 更新按钮
		this.renderButtons();
	}
}

/**
 * 创建任务进度组件的工厂函数
 */
export function createTaskProgressWidget(
	parent: HTMLElement,
	logService: ILogService,
	themeService: IThemeService,
	agenticService: IAgenticService,
): TaskProgressWidget {
	return new TaskProgressWidget(parent, logService, themeService, agenticService);
}
