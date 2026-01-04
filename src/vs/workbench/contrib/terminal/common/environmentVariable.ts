/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 环境变量模块
 *
 * 本文件定义了终端环境变量服务：
 * - IEnvironmentVariableService - 环境变量服务接口
 * - IEnvironmentVariableCollectionWithPersistence - 带持久化的集合
 * - IEnvironmentVariableInfo - 环境变量信息接口
 *
 * 用于跟踪和持久化扩展定义的环境变量集合
 */

import { createDecorator } from '../../../../platform/instantiation/common/instantiation.js';
import { Event } from '../../../../base/common/event.js';
import { EnvironmentVariableScope, IEnvironmentVariableCollection, IMergedEnvironmentVariableCollection } from '../../../../platform/terminal/common/environmentVariable.js';
import { ITerminalStatus } from './terminal.js';

/** 环境变量服务装饰器 */
export const IEnvironmentVariableService = createDecorator<IEnvironmentVariableService>('environmentVariableService');

/**
 * 环境变量服务接口
 * 跟踪和持久化扩展定义的环境变量集合
 */
export interface IEnvironmentVariableService {
	readonly _serviceBrand: undefined;

	/**
	 * Gets a single collection constructed by merging all environment variable collections into
	 * one.
	 */
	readonly collections: ReadonlyMap<string, IEnvironmentVariableCollection>;

	/**
	 * Gets a single collection constructed by merging all environment variable collections into
	 * one.
	 */
	readonly mergedCollection: IMergedEnvironmentVariableCollection;

	/**
	 * An event that is fired when an extension's environment variable collection changes, the event
	 * provides the new merged collection.
	 */
	readonly onDidChangeCollections: Event<IMergedEnvironmentVariableCollection>;

	/**
	 * Sets an extension's environment variable collection.
	 */
	set(extensionIdentifier: string, collection: IEnvironmentVariableCollection): void;

	/**
	 * Deletes an extension's environment variable collection.
	 */
	delete(extensionIdentifier: string): void;
}

/** 带持久化的环境变量集合接口 */
export interface IEnvironmentVariableCollectionWithPersistence extends IEnvironmentVariableCollection {
	/** 是否持久化 */
	readonly persistent: boolean;
}

/** 环境变量信息接口 */
export interface IEnvironmentVariableInfo {
	/** 是否需要操作 */
	readonly requiresAction: boolean;
	/** 获取状态 */
	getStatus(scope: EnvironmentVariableScope | undefined): ITerminalStatus;
}
