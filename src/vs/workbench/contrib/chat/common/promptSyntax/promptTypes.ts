/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 提示类型模块
 *
 * 本文件定义了提示文件的类型和语言标识：
 * - PromptsType - 提示类型枚举
 * - 语言ID常量
 * - 类型转换函数
 */

import { LanguageSelector } from '../../../../../editor/common/languageSelector.js';

/** 可重用提示功能文档链接 */
export const PROMPT_DOCUMENTATION_URL = 'https://aka.ms/vscode-ghcp-prompt-snippets';
/** 自定义指令文档链接 */
export const INSTRUCTIONS_DOCUMENTATION_URL = 'https://aka.ms/vscode-ghcp-custom-instructions';
/** 自定义代理文档链接 */
export const AGENT_DOCUMENTATION_URL = 'https://aka.ms/vscode-ghcp-custom-chat-modes'; // todo

/** 可重用提示语法的语言ID */
export const PROMPT_LANGUAGE_ID = 'prompt';

/** 指令语法的语言ID */
export const INSTRUCTIONS_LANGUAGE_ID = 'instructions';

/** 代理语法的语言ID */
export const AGENT_LANGUAGE_ID = 'chatagent';

/** 提示和指令文件的语言选择器 */
export const ALL_PROMPTS_LANGUAGE_SELECTOR: LanguageSelector = [PROMPT_LANGUAGE_ID, INSTRUCTIONS_LANGUAGE_ID, AGENT_LANGUAGE_ID];

/** 根据提示类型获取语言ID */
export function getLanguageIdForPromptsType(type: PromptsType): string {
	switch (type) {
		case PromptsType.prompt:
			return PROMPT_LANGUAGE_ID;
		case PromptsType.instructions:
			return INSTRUCTIONS_LANGUAGE_ID;
		case PromptsType.agent:
			return AGENT_LANGUAGE_ID;
		default:
			throw new Error(`Unknown prompt type: ${type}`);
	}
}

/** 根据语言ID获取提示类型 */
export function getPromptsTypeForLanguageId(languageId: string): PromptsType | undefined {
	switch (languageId) {
		case PROMPT_LANGUAGE_ID:
			return PromptsType.prompt;
		case INSTRUCTIONS_LANGUAGE_ID:
			return PromptsType.instructions;
		case AGENT_LANGUAGE_ID:
			return PromptsType.agent;
		default:
			return undefined;
	}
}


/**
 * 提示类型枚举
 * 表示提示文件的用途
 */
export enum PromptsType {
	/** 指令类型 */
	instructions = 'instructions',
	/** 提示类型 */
	prompt = 'prompt',
	/** 代理类型 */
	agent = 'agent'
}

/** 检查是否为有效的提示类型 */
export function isValidPromptType(type: string): type is PromptsType {
	return Object.values(PromptsType).includes(type as PromptsType);
}

