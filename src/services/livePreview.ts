import * as vscode from 'vscode';
import { PreviewUpdateMessage } from '../utils/liveUpdate';

/** Long enough to join a burst of keystrokes, short enough to feel immediate. */
const updateDelayMs = 80;

export interface PreviewContent {
    documentUri: vscode.Uri;
    /** The rendered document. */
    html: string;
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
    private readonly messageSubscription: vscode.Disposable;
    private fileWatcher: vscode.Disposable | undefined;
    private pendingUpdate: ReturnType<typeof setTimeout> | undefined;
    private loadedPageKey: string | undefined;
    private documentKey: string | undefined;
    private html = '';
    private revision = 0;

    constructor(
        private readonly webview: vscode.Webview,
        private readonly update: (document: vscode.TextDocument) => void
    ) {
        this.messageSubscription = webview.onDidReceiveMessage(message => {
            if (message?.type === 'preview-ready' && message.revision !== this.revision) {
                this.postContent();
            }
        });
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
        }

        const pageKey = JSON.stringify([documentKey, content.pageKey]);
        const samePage = pageKey === this.loadedPageKey;
        if (samePage && content.html === this.html) {
            return;
        }

        this.html = content.html;
        this.revision += 1;

        if (samePage) {
            this.postContent();
        } else {
            this.loadedPageKey = pageKey;
            this.webview.html = content.buildPage(this.revision);
        }
    }

    dispose(): void {
        clearTimeout(this.pendingUpdate);
        this.messageSubscription.dispose();
        this.fileWatcher?.dispose();
    }

    private postContent(): void {
        const message: PreviewUpdateMessage = {
            type: 'update-content',
            revision: this.revision,
            html: this.html
        };
        // A hidden page drops this, and asks for it again when it reloads.
        void this.webview.postMessage(message);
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
