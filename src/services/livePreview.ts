import * as vscode from 'vscode';
import { PreviewFindMessage } from '../utils/findWidget';
import { PreviewScrollMessage, PreviewUpdateMessage } from '../utils/liveUpdate';

/** Long enough to join a burst of keystrokes, short enough to feel immediate. */
const updateDelayMs = 80;

/**
 * How long the editor's own scroll events are ignored after the preview moved
 * it. They would otherwise come back and drag the preview they came from.
 */
const echoMs = 250;

export interface PreviewContent {
    documentUri: vscode.Uri;
    /** The rendered document. */
    html: string;
    /** Lines in the source document. */
    lineCount: number;
    /** Whatever the page is built from besides the document, e.g. the theme. */
    pageKey: string;
    /** Build the full page; only called when an in-place update will not do. */
    buildPage: (revision: number) => string;
}

/**
 * Keeps one preview panel in step with its document. Shared with the web
 * build, so it stays free of node built-ins.
 */
export class LivePreview implements vscode.Disposable {
    private readonly subscriptions: vscode.Disposable[];
    private fileWatcher: vscode.Disposable | undefined;
    private pendingUpdate: ReturnType<typeof setTimeout> | undefined;
    private loadedPageKey: string | undefined;
    private documentKey: string | undefined;
    private html = '';
    private lineCount = 0;
    private revision = 0;
    /** The editor's top line, while the editor was the last to scroll. */
    private editorLine: number | undefined;
    /** The editor's top line when last heard from, whoever scrolled it. */
    private seenLine: number | undefined;
    private lastRevealAt = 0;

    constructor(
        private readonly panel: vscode.WebviewPanel,
        private readonly update: (document: vscode.TextDocument) => void
    ) {
        this.subscriptions = [
            panel.webview.onDidReceiveMessage(message => {
                if (message?.type === 'preview-ready') {
                    if (message.revision !== this.revision) {
                        this.postContent();
                    }
                    this.postEditorLine();
                } else if (message?.type === 'preview-scrolled' && typeof message.line === 'number') {
                    this.scrollEditor(message.line);
                }
            }),
            vscode.window.onDidChangeTextEditorVisibleRanges(event => this.followEditor(event.textEditor))
        ];
    }

    /** Update the preview once typing pauses for a moment. */
    schedule(document: vscode.TextDocument): void {
        clearTimeout(this.pendingUpdate);
        this.pendingUpdate = setTimeout(() => this.update(document), updateDelayMs);
    }

    /** Show the content, in place when the loaded page can take it. */
    show(content: PreviewContent): void {
        clearTimeout(this.pendingUpdate);

        const documentKey = content.documentUri.toString();
        if (documentKey !== this.documentKey) {
            this.documentKey = documentKey;
            this.watchFile(content.documentUri);
            // Open where the editor is, rather than at the top.
            const editor = this.findEditor();
            this.editorLine = editor && getTopLine(editor);
            this.seenLine = this.editorLine;
        }

        const pageKey = JSON.stringify([documentKey, content.pageKey]);
        const samePage = pageKey === this.loadedPageKey;
        if (samePage && content.html === this.html) {
            return;
        }

        this.html = content.html;
        this.lineCount = content.lineCount;
        this.revision += 1;

        if (samePage) {
            this.postContent();
        } else {
            this.loadedPageKey = pageKey;
            this.panel.webview.html = content.buildPage(this.revision);
        }
    }

    /** Open the find widget, and put the cursor in it. */
    openFind(): void {
        // The page can only focus its input once the panel has the focus.
        this.panel.reveal();
        const message: PreviewFindMessage = { type: 'open-find' };
        void this.panel.webview.postMessage(message);
    }

    dispose(): void {
        clearTimeout(this.pendingUpdate);
        this.subscriptions.forEach(subscription => subscription.dispose());
        this.fileWatcher?.dispose();
    }

    private postContent(): void {
        const message: PreviewUpdateMessage = {
            type: 'update-content',
            revision: this.revision,
            html: this.html,
            lineCount: this.lineCount
        };
        // A hidden page drops this, and asks for it again when it reloads.
        void this.panel.webview.postMessage(message);
    }

    private findEditor(): vscode.TextEditor | undefined {
        return vscode.window.visibleTextEditors.find(
            editor => editor.document.uri.toString() === this.documentKey
        );
    }

    private isScrollSynced(): boolean {
        return vscode.workspace.getConfiguration('prettyMarkdown').get<boolean>('scrollSync', true);
    }

    /** The editor scrolled: bring the preview along. */
    private followEditor(editor: vscode.TextEditor): void {
        if (editor.document.uri.toString() !== this.documentKey) {
            return;
        }

        const line = getTopLine(editor);
        // Typing changes the visible range too, without scrolling anything.
        if (line === undefined || line === this.seenLine) {
            return;
        }
        this.seenLine = line;

        if (Date.now() - this.lastRevealAt < echoMs) {
            return;
        }

        this.editorLine = line;
        this.postEditorLine();
    }

    private postEditorLine(): void {
        if (this.editorLine === undefined || !this.isScrollSynced()) {
            return;
        }
        const message: PreviewScrollMessage = { type: 'scroll-to-line', line: this.editorLine };
        void this.panel.webview.postMessage(message);
    }

    /** The preview scrolled: bring the editor along. */
    private scrollEditor(line: number): void {
        // The preview leads now, so a reload must not go back to the editor's
        // last position.
        this.editorLine = undefined;

        const editor = this.findEditor();
        if (!editor || !this.isScrollSynced()) {
            return;
        }

        const row = Math.min(Math.max(0, Math.floor(line)), editor.document.lineCount - 1);
        // A long wrapped line fills several rows; aim part-way along it.
        const column = Math.floor((line - Math.floor(line)) * editor.document.lineAt(row).text.length);
        this.lastRevealAt = Date.now();
        editor.revealRange(
            new vscode.Range(row, column, row + 1, 0),
            vscode.TextEditorRevealType.AtTop
        );
    }

    /**
     * Follow edits made outside the editor. VS Code reports text changes only
     * for documents it holds open, and a preview that replaced its file has
     * no editor keeping it open.
     */
    private watchFile(uri: vscode.Uri): void {
        this.fileWatcher?.dispose();
        this.fileWatcher = undefined;
        if (uri.scheme === 'untitled') {
            return;
        }

        // Matched by URI rather than by pattern: a file name may contain
        // characters that a glob gives a meaning to.
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.joinPath(uri, '..'), '*')
        );
        const onChange = async (changed: vscode.Uri) => {
            if (changed.toString() !== uri.toString()) {
                return;
            }
            try {
                const document = await vscode.workspace.openTextDocument(uri);
                if (this.fileWatcher === watcher) {
                    this.schedule(document);
                }
            } catch {
                // Deleted or mid-write: the last good render stays up.
            }
        };
        watcher.onDidChange(onChange);
        // Many tools save by replacing the file, which arrives as a create.
        watcher.onDidCreate(onChange);
        this.fileWatcher = watcher;
    }
}

/** The line at the top of the editor, fractional inside a wrapped line. */
function getTopLine(editor: vscode.TextEditor): number | undefined {
    const top = editor.visibleRanges[0]?.start;
    if (!top) {
        return undefined;
    }
    const length = editor.document.lineAt(top.line).text.length;
    return top.line + top.character / (length + 1);
}
