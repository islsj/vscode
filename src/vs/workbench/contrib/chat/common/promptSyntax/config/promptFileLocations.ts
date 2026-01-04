/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * 提示文件位置模块
 *
 * 本文件定义了提示文件的位置和扩展名常量：
 * - 文件扩展名：.prompt.md, .instructions.md, .agent.md
 * - 默认源文件夹位置
 * - 文件类型检测和名称处理函数
 */

import { URI } from '../../../../../../base/common/uri.js';
import { basename, dirname } from '../../../../../../base/common/path.js';
import { PromptsType } from '../promptTypes.js';

/** 可重用提示文件扩展名 */
export const PROMPT_FILE_EXTENSION = '.prompt.md';

/** 可重用指令文件扩展名 */
export const INSTRUCTION_FILE_EXTENSION = '.instructions.md';

/** 旧版模式文件扩展名 */
export const LEGACY_MODE_FILE_EXTENSION = '.chatmode.md';

/** 代理文件扩展名 */
export const AGENT_FILE_EXTENSION = '.agent.md';

/** Copilot自定义指令文件名 */
export const COPILOT_CUSTOM_INSTRUCTIONS_FILENAME = 'copilot-instructions.md';


/** 默认提示文件源文件夹 */
export const PROMPT_DEFAULT_SOURCE_FOLDER = '.github/prompts';

/** 默认指令文件源文件夹 */
export const INSTRUCTIONS_DEFAULT_SOURCE_FOLDER = '.github/instructions';

/** 旧版模式源文件夹 */
export const LEGACY_MODE_DEFAULT_SOURCE_FOLDER = '.github/chatmodes';

/** 代理源文件夹 */
export const AGENTS_SOURCE_FOLDER = '.github/agents';

/** 默认代理技能工作区源文件夹 */
export const DEFAULT_AGENT_SKILLS_WORKSPACE_FOLDERS = [
	{ path: '.github/skills', type: 'github-workspace' },
	{ path: '.claude/skills', type: 'claude-workspace' }
] as const;

/** 默认代理技能用户主目录源文件夹 */
export const DEFAULT_AGENT_SKILLS_USER_HOME_FOLDERS = [
	{ path: '.copilot/skills', type: 'copilot-personal' },
	{ path: '.claude/skills', type: 'claude-personal' }
] as const;

/** 检查文件是否直接在.github/agents/文件夹中（不含子文件夹） */
function isInAgentsFolder(fileUri: URI): boolean {
	const dir = dirname(fileUri.path);
	return dir.endsWith('/' + AGENTS_SOURCE_FOLDER) || dir === AGENTS_SOURCE_FOLDER;
}

/** 根据路径获取提示文件类型 */
export function getPromptFileType(fileUri: URI): PromptsType | undefined {
	const filename = basename(fileUri.path);

	if (filename.endsWith(PROMPT_FILE_EXTENSION)) {
		return PromptsType.prompt;
	}

	if (filename.endsWith(INSTRUCTION_FILE_EXTENSION) || (filename === COPILOT_CUSTOM_INSTRUCTIONS_FILENAME)) {
		return PromptsType.instructions;
	}

	if (filename.endsWith(LEGACY_MODE_FILE_EXTENSION) || filename.endsWith(AGENT_FILE_EXTENSION)) {
		return PromptsType.agent;
	}

	// Check if it's a .md file in the .github/agents/ folder
	if (filename.endsWith('.md') && isInAgentsFolder(fileUri)) {
		return PromptsType.agent;
	}

	return undefined;
}

/** 检查URI是否指向提示或指令文件 */
export function isPromptOrInstructionsFile(fileUri: URI): boolean {
	return getPromptFileType(fileUri) !== undefined;
}

/** 根据提示类型获取文件扩展名 */
export function getPromptFileExtension(type: PromptsType): string {
	switch (type) {
		case PromptsType.instructions:
			return INSTRUCTION_FILE_EXTENSION;
		case PromptsType.prompt:
			return PROMPT_FILE_EXTENSION;
		case PromptsType.agent:
			return AGENT_FILE_EXTENSION;
		default:
			throw new Error('Unknown prompt type');
	}
}

/** 根据提示类型获取默认位置 */
export function getPromptFileDefaultLocation(type: PromptsType): string {
	switch (type) {
		case PromptsType.instructions:
			return INSTRUCTIONS_DEFAULT_SOURCE_FOLDER;
		case PromptsType.prompt:
			return PROMPT_DEFAULT_SOURCE_FOLDER;
		case PromptsType.agent:
			return AGENTS_SOURCE_FOLDER;
		default:
			throw new Error('Unknown prompt type');
	}
}


/** 获取不带扩展名的干净提示名称 */
export function getCleanPromptName(fileUri: URI): string {
	const fileName = basename(fileUri.path);

	const extensions = [
		PROMPT_FILE_EXTENSION,
		INSTRUCTION_FILE_EXTENSION,
		LEGACY_MODE_FILE_EXTENSION,
		AGENT_FILE_EXTENSION,
	];

	for (const ext of extensions) {
		if (fileName.endsWith(ext)) {
			return basename(fileUri.path, ext);
		}
	}

	if (fileName === COPILOT_CUSTOM_INSTRUCTIONS_FILENAME) {
		return basename(fileUri.path, '.md');
	}

	// For .md files in .github/agents/ folder, treat them as agent files
	if (fileName.endsWith('.md') && isInAgentsFolder(fileUri)) {
		return basename(fileUri.path, '.md');
	}

	// because we now rely on the `prompt` language ID that can be explicitly
	// set for any document in the editor, any file can be a "prompt" file, so
	// to account for that, we return the full file name including the file
	// extension for all other cases
	return basename(fileUri.path);
}
