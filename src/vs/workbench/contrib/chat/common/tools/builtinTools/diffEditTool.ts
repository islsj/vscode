/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * DiffEditTool - 基于 Diff 的高效文件编辑工具
 *
 * 优势：
 * - AI 只需返回修改的部分，而不是整个文件
 * - 大大减少 token 消耗和响应时间
 * - 支持多处修改
 *
 * 参考：Cursor/Windsurf 的编辑模式
 */

import { CancellationToken } from '../../../../../../base/common/cancellation.js';
import { MarkdownString } from '../../../../../../base/common/htmlContent.js';
import { URI, UriComponents } from '../../../../../../base/common/uri.js';
import { IFileService } from '../../../../../../platform/files/common/files.js';
import { ILogService } from '../../../../../../platform/log/common/log.js';
import { Range } from '../../../../../../editor/common/core/range.js';
import { TextEdit } from '../../../../../../editor/common/languages.js';
import { ChatModel } from '../../model/chatModel.js';
import { IChatService } from '../../chatService/chatService.js';
import { LocalChatSessionUri } from '../../model/chatUri.js';
import { CountTokensCallback, IPreparedToolInvocation, IToolData, IToolImpl, IToolInvocation, IToolInvocationPreparationContext, IToolResult, ToolDataSource, ToolInvocationPresentation, ToolProgress } from '../languageModelToolsService.js';

export const DiffEditToolId = 'vscode_diffEdit';
export const DiffEditToolData: IToolData = {
	id: DiffEditToolId,
	displayName: 'Diff Edit File',
	modelDescription: `Edit a file using search and replace operations. This is more efficient than replacing the entire file content.

Parameters:
- uri: The file URI with scheme and path
- edits: Array of edit operations, each containing:
  - search: The exact text to find (must match exactly, including whitespace)
  - replace: The text to replace it with
- explanation: Description of the changes

Example:
{
  "uri": { "scheme": "file", "path": "/path/to/file.ts" },
  "edits": [
    { "search": "function foo() {", "replace": "// 这是一个函数\\nfunction foo() {" },
    { "search": "return result;", "replace": "// 返回结果\\nreturn result;" }
  ],
  "explanation": "添加中文注释"
}

Important:
- search text must match EXACTLY (including indentation and newlines)
- For adding comments, include the original line in the replace text
- Each edit is applied sequentially`,
	userDescription: 'Edit a file using search and replace',
	source: ToolDataSource.Internal,
	inputSchema: {
		type: 'object',
		properties: {
			uri: {
				type: 'object',
				description: 'The file URI to edit',
				properties: {
					scheme: { type: 'string' },
					path: { type: 'string' }
				},
				required: ['scheme', 'path']
			},
			edits: {
				type: 'array',
				description: 'Array of search/replace operations',
				items: {
					type: 'object',
					properties: {
						search: { type: 'string', description: 'Text to find (exact match)' },
						replace: { type: 'string', description: 'Text to replace with' }
					},
					required: ['search', 'replace']
				}
			},
			explanation: {
				type: 'string',
				description: 'Explanation of the changes'
			}
		},
		required: ['uri', 'edits']
	}
};

export interface DiffEditToolParams {
	uri: UriComponents;
	edits: Array<{ search: string; replace: string }>;
	explanation?: string;
}

export class DiffEditTool implements IToolImpl {

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
		@IChatService private readonly chatService: IChatService,
	) { }

	async invoke(invocation: IToolInvocation, _countTokens: CountTokensCallback, _progress: ToolProgress, token: CancellationToken): Promise<IToolResult> {
		const parameters = invocation.parameters as DiffEditToolParams;

		if (!parameters.uri || !parameters.edits || parameters.edits.length === 0) {
			return {
				content: [{ kind: 'text', value: 'Error: Missing required parameters (uri or edits)' }]
			};
		}

		if (!invocation.context) {
			return {
				content: [{ kind: 'text', value: 'Error: Missing invocation context' }]
			};
		}

		try {
			const fileUri = URI.revive(parameters.uri);
			this.logService.info(`[DiffEditTool] Editing file: ${fileUri.fsPath} with ${parameters.edits.length} edits`);

			// Check if file exists and read content
			const exists = await this.fileService.exists(fileUri);
			if (!exists) {
				return {
					content: [{ kind: 'text', value: `Error: File does not exist: ${fileUri.fsPath}` }]
				};
			}

			// Read original content
			const originalContent = await this.fileService.readFile(fileUri);
			let content = originalContent.value.toString();
			const originalLineCount = content.split('\n').length;

			// Apply edits sequentially
			let appliedCount = 0;
			const failedEdits: string[] = [];

			for (const edit of parameters.edits) {
				if (token.isCancellationRequested) {
					break;
				}

				const index = content.indexOf(edit.search);
				if (index === -1) {
					failedEdits.push(`Could not find: "${edit.search.substring(0, 50)}..."`);
					this.logService.warn(`[DiffEditTool] Search text not found: ${edit.search.substring(0, 100)}`);
					continue;
				}

				content = content.substring(0, index) + edit.replace + content.substring(index + edit.search.length);
				appliedCount++;
			}

			if (appliedCount === 0) {
				return {
					content: [{
						kind: 'text',
						value: `Error: No edits could be applied. Failed edits:\n${failedEdits.join('\n')}`
					}]
				};
			}

			// Get chat model for streaming edits
			const model = this.chatService.getSession(LocalChatSessionUri.forSession(invocation.context.sessionId)) as ChatModel | undefined;
			const request = model?.getRequests().at(-1);

			if (model && request) {
				// Ensure editing session is started
				if (!model.editingSession) {
					this.logService.info(`[DiffEditTool] Starting editing session`);
					model.startEditingSession(true);
				}

				// Show edit indicator
				model.acceptResponseProgress(request, {
					kind: 'markdownContent',
					content: new MarkdownString(`\n\`\`\`\n`)
				});
				model.acceptResponseProgress(request, {
					kind: 'codeblockUri',
					uri: fileUri,
					isEdit: true
				});
				model.acceptResponseProgress(request, {
					kind: 'markdownContent',
					content: new MarkdownString(`\n\`\`\`\n`)
				});

				// Signal start
				model.acceptResponseProgress(request, {
					kind: 'textEdit',
					uri: fileUri,
					edits: []
				});

				// Apply the full content as a single edit
				const originalLastLineLength = originalContent.value.toString().split('\n')[originalLineCount - 1]?.length || 1;

				const fullEdit: TextEdit = {
					range: new Range(1, 1, originalLineCount, originalLastLineLength + 1),
					text: content
				};

				model.acceptResponseProgress(request, {
					kind: 'textEdit',
					uri: fileUri,
					edits: [fullEdit]
				});

				// Signal end
				model.acceptResponseProgress(request, {
					kind: 'textEdit',
					uri: fileUri,
					edits: [],
					done: true
				});
			} else {
				// Fallback: direct file write
				this.logService.info(`[DiffEditTool] Fallback to direct file write`);
				const { VSBuffer } = await import('../../../../../../base/common/buffer.js');
				await this.fileService.writeFile(fileUri, VSBuffer.fromString(content));
			}

			const newLineCount = content.split('\n').length;
			const addedLines = newLineCount - originalLineCount;

			let resultMessage = `Successfully applied ${appliedCount}/${parameters.edits.length} edits to: ${fileUri.fsPath}`;
			resultMessage += `\nLines: ${originalLineCount} -> ${newLineCount} (${addedLines >= 0 ? '+' : ''}${addedLines})`;
			if (failedEdits.length > 0) {
				resultMessage += `\n\nFailed edits:\n${failedEdits.join('\n')}`;
			}

			this.logService.info(`[DiffEditTool] ${resultMessage}`);

			return {
				content: [{ kind: 'text', value: resultMessage }]
			};
		} catch (error) {
			this.logService.error(`[DiffEditTool] Failed to edit file:`, error);
			return {
				content: [{ kind: 'text', value: `Error editing file: ${error}` }]
			};
		}
	}

	async prepareToolInvocation(_context: IToolInvocationPreparationContext, _token: CancellationToken): Promise<IPreparedToolInvocation | undefined> {
		return {
			presentation: ToolInvocationPresentation.Hidden
		};
	}
}
