/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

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

export const SimpleEditToolId = 'vscode_simpleEdit';
export const SimpleEditToolData: IToolData = {
	id: SimpleEditToolId,
	displayName: 'Simple Edit File',
	modelDescription: 'A simple tool to edit files by replacing the entire content. Use this tool to add comments, modify code, or make any changes to a file. Parameters: uri (the file URI with scheme and path), newContent (the complete new content of the file).',
	userDescription: 'Edit a file by replacing its content',
	source: ToolDataSource.Internal,
	inputSchema: {
		type: 'object',
		properties: {
			uri: {
				type: 'object',
				description: 'The file URI to edit',
				properties: {
					scheme: { type: 'string', description: 'URI scheme, typically "file"' },
					path: { type: 'string', description: 'Full file path' }
				},
				required: ['scheme', 'path']
			},
			newContent: {
				type: 'string',
				description: 'The complete new content of the file'
			},
			explanation: {
				type: 'string',
				description: 'Explanation of the changes being made'
			}
		},
		required: ['uri', 'newContent']
	}
};

export interface SimpleEditToolParams {
	uri: UriComponents;
	newContent: string;
	explanation?: string;
}

export class SimpleEditFileTool implements IToolImpl {

	constructor(
		@IFileService private readonly fileService: IFileService,
		@ILogService private readonly logService: ILogService,
		@IChatService private readonly chatService: IChatService,
	) { }

	async invoke(invocation: IToolInvocation, _countTokens: CountTokensCallback, _progress: ToolProgress, token: CancellationToken): Promise<IToolResult> {
		const parameters = invocation.parameters as SimpleEditToolParams;

		if (!parameters.uri || !parameters.newContent) {
			return {
				content: [{ kind: 'text', value: 'Error: Missing required parameters (uri or newContent)' }]
			};
		}

		if (!invocation.context) {
			return {
				content: [{ kind: 'text', value: 'Error: Missing invocation context' }]
			};
		}

		try {
			const fileUri = URI.revive(parameters.uri);
			this.logService.info(`[SimpleEditFileTool] Editing file: ${fileUri.fsPath}`);

			// Check if file exists and read original content
			const exists = await this.fileService.exists(fileUri);
			if (!exists) {
				return {
					content: [{ kind: 'text', value: `Error: File does not exist: ${fileUri.fsPath}` }]
				};
			}

			// Read original content to calculate line count
			const originalContent = await this.fileService.readFile(fileUri);
			const originalText = originalContent.value.toString();
			const originalLineCount = originalText.split('\n').length;

			// Get chat model and request for streaming edits
			const model = this.chatService.getSession(LocalChatSessionUri.forSession(invocation.context.sessionId)) as ChatModel | undefined;
			const request = model?.getRequests().at(-1);

			if (model && request) {
				// Ensure editing session is started - this is required for diff view and file changes list
				if (!model.editingSession) {
					this.logService.info(`[SimpleEditFileTool] Starting editing session for: ${fileUri.fsPath}`);
					model.startEditingSession(true); // Start global editing session
				}

				// Use streaming edit mechanism for real-time display
				this.logService.info(`[SimpleEditFileTool] Using streaming edits for file: ${fileUri.fsPath}`);

				// Show markdown content indicating edit is starting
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

				// Signal start of editing
				model.acceptResponseProgress(request, {
					kind: 'textEdit',
					uri: fileUri,
					edits: []
				});

				// Stream the edits - split into chunks for visual effect
				const lines = parameters.newContent.split('\n');
				const chunkSize = Math.max(1, Math.ceil(lines.length / 20)); // Split into ~20 chunks

				for (let i = 0; i < lines.length; i += chunkSize) {
					if (token.isCancellationRequested) {
						break;
					}

					const chunkLines = lines.slice(i, Math.min(i + chunkSize, lines.length));
					const chunkText = chunkLines.join('\n') + (i + chunkSize < lines.length ? '\n' : '');

					// Calculate the range for this chunk
					const startLine = i + 1;
					const endLine = Math.min(i + chunkSize, lines.length);
					const chunkRange = new Range(startLine, 1, endLine, chunkLines[chunkLines.length - 1]?.length + 1 || 1);

					const chunkEdit: TextEdit = {
						range: chunkRange,
						text: chunkText
					};

					model.acceptResponseProgress(request, {
						kind: 'textEdit',
						uri: fileUri,
						edits: [chunkEdit]
					});

					// Small delay for visual streaming effect
					await new Promise(resolve => setTimeout(resolve, 50));
				}

				// Signal end of editing
				model.acceptResponseProgress(request, {
					kind: 'textEdit',
					uri: fileUri,
					edits: [],
					done: true
				});
			} else {
				// Fallback: direct file write if no chat model available
				this.logService.info(`[SimpleEditFileTool] Fallback to direct file write for: ${fileUri.fsPath}`);
				const { VSBuffer } = await import('../../../../../../base/common/buffer.js');
				const content = VSBuffer.fromString(parameters.newContent);
				await this.fileService.writeFile(fileUri, content);
			}

			const newLineCount = parameters.newContent.split('\n').length;
			const addedLines = newLineCount - originalLineCount;
			this.logService.info(`[SimpleEditFileTool] Successfully edited file: ${fileUri.fsPath}, ${newLineCount} lines (+${addedLines})`);

			return {
				content: [{
					kind: 'text',
					value: `Successfully edited file: ${fileUri.fsPath}\nExplanation: ${parameters.explanation || 'No explanation provided'}\nLines: ${originalLineCount} -> ${newLineCount} (${addedLines >= 0 ? '+' : ''}${addedLines})`
				}]
			};
		} catch (error) {
			this.logService.error(`[SimpleEditFileTool] Failed to edit file:`, error);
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
