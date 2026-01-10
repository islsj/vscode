/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Disposable } from '../../../../../base/common/lifecycle.js';
import { Emitter, Event } from '../../../../../base/common/event.js';
import { URI } from '../../../../../base/common/uri.js';
import { Range } from '../../../../../editor/common/core/range.js';
import { IMarkerService, IMarker, MarkerSeverity } from '../../../../../platform/markers/common/markers.js';
import { ILogService } from '../../../../../platform/log/common/log.js';
import { createDecorator } from '../../../../../platform/instantiation/common/instantiation.js';
import {
	IErrorDetectorService as IErrorDetectorServiceType,
	IDetectedError,
	ErrorType,
	ErrorSeverity,
} from './types.js';

export const IErrorDetectorService = createDecorator<IErrorDetectorServiceType>('errorDetectorService');

/**
 * 错误检测服务实现
 */
export class ErrorDetectorService extends Disposable implements IErrorDetectorServiceType {
	declare readonly _serviceBrand: undefined;

	private errorCounter = 0;
	private readonly cachedErrors = new Map<string, IDetectedError>();

	private readonly _onErrorsChanged = this._register(new Emitter<IDetectedError[]>());
	readonly onErrorsChanged: Event<IDetectedError[]> = this._onErrorsChanged.event;

	constructor(
		@IMarkerService private readonly markerService: IMarkerService,
		@ILogService private readonly logService: ILogService,
	) {
		super();

		// 监听 marker 变化
		this._register(this.markerService.onMarkerChanged(() => {
			this.refreshErrors();
		}));
	}

	/**
	 * 检测所有错误
	 */
	async detectErrors(): Promise<IDetectedError[]> {
		this.logService.info('[ErrorDetector] Detecting all errors');

		const allMarkers = this.markerService.read();
		const errors: IDetectedError[] = [];

		for (const marker of allMarkers) {
			if (marker.severity === MarkerSeverity.Error || marker.severity === MarkerSeverity.Warning) {
				const error = this.markerToError(marker);
				errors.push(error);
				this.cachedErrors.set(error.id, error);
			}
		}

		this.logService.info(`[ErrorDetector] Found ${errors.length} errors`);
		return errors;
	}

	/**
	 * 获取特定文件的错误
	 */
	async getErrorsForFile(uri: URI): Promise<IDetectedError[]> {
		const markers = this.markerService.read({ resource: uri });
		return markers
			.filter(m => m.severity === MarkerSeverity.Error || m.severity === MarkerSeverity.Warning)
			.map(m => this.markerToError(m));
	}

	/**
	 * 根据错误代码获取错误
	 */
	async getErrorByCode(code: string): Promise<IDetectedError[]> {
		const allErrors = await this.detectErrors();
		return allErrors.filter(e => e.code === code);
	}

	/**
	 * 清除缓存的错误
	 */
	clearErrors(): void {
		this.cachedErrors.clear();
		this._onErrorsChanged.fire([]);
	}

	/**
	 * 刷新错误列表
	 */
	private async refreshErrors(): Promise<void> {
		const errors = await this.detectErrors();
		this._onErrorsChanged.fire(errors);
	}

	/**
	 * 将 Marker 转换为 DetectedError
	 */
	private markerToError(marker: IMarker): IDetectedError {
		const id = `error-${++this.errorCounter}`;

		return {
			id,
			type: this.determineErrorType(marker),
			severity: this.mapSeverity(marker.severity),
			message: marker.message,
			code: marker.code?.toString(),
			uri: marker.resource,
			range: new Range(
				marker.startLineNumber,
				marker.startColumn,
				marker.endLineNumber,
				marker.endColumn
			),
			source: marker.source,
			relatedInformation: marker.relatedInformation?.map(info => ({
				uri: info.resource,
				range: new Range(
					info.startLineNumber,
					info.startColumn,
					info.endLineNumber,
					info.endColumn
				),
				message: info.message,
			})),
		};
	}

	/**
	 * 确定错误类型
	 */
	private determineErrorType(marker: IMarker): ErrorType {
		const source = marker.source?.toLowerCase() || '';
		const code = marker.code?.toString() || '';

		if (source === 'ts' || source === 'typescript' || code.startsWith('TS')) {
			return ErrorType.TypeScript;
		}
		if (source === 'eslint' || source.includes('lint')) {
			return ErrorType.ESLint;
		}
		if (code.includes('import') || marker.message.toLowerCase().includes('cannot find module')) {
			return ErrorType.Import;
		}
		if (marker.message.toLowerCase().includes('syntax')) {
			return ErrorType.Syntax;
		}

		return ErrorType.Other;
	}

	/**
	 * 映射严重程度
	 */
	private mapSeverity(severity: MarkerSeverity): ErrorSeverity {
		switch (severity) {
			case MarkerSeverity.Error:
				return ErrorSeverity.Error;
			case MarkerSeverity.Warning:
				return ErrorSeverity.Warning;
			case MarkerSeverity.Info:
				return ErrorSeverity.Info;
			case MarkerSeverity.Hint:
				return ErrorSeverity.Hint;
			default:
				return ErrorSeverity.Error;
		}
	}
}
