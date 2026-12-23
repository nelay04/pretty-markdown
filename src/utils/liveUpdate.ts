/**
 * The page side of the live preview, shared by the desktop and web builds.
 *
 * Replacing `webview.html` reloads the page, which loses the reader's place
 * and redraws every diagram. The page is loaded once instead, and each edit
 * reaches it as a message that swaps only the blocks that changed.
 */

import { getMermaidBootScript } from './mermaid';

/** Carries a block's zero-based source line, from the renderer to the page. */
export const sourceLineAttribute = 'data-pm-line';

/** Sent to the page when the document has changed. */
export interface PreviewUpdateMessage {
    type: 'update-content';
    revision: number;
    html: string;
    lineCount: number;
}

/**
 * Sent to the page when the editor has scrolled. Lines are zero-based, and
 * fractional part-way through a block.
 */
export interface PreviewScrollMessage {
    type: 'scroll-to-line';
    line: number;
}

export interface LiveUpdateOptions {
    /** Selector of the element the document is rendered into. */
    rootSelector: string;
    /** Identifies the document, so a saved position is only reused for it. */
    documentKey: string;
    /** The rendered document, and the revision it is. */
    html: string;
    revision: number;
    /** Lines in the source, which place the end of the page. */
    lineCount: number;
    /** Must match the page's CSP: mermaid is loaded on first use. */
    nonce: string;
    mermaidUri: string;
    mermaidVariables?: { [key: string]: string };
    katexUri: string;
}

/** Serialise a value for an inline script, where `</script>` would end it. */
export function toScriptLiteral(value: unknown): string {
    return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * Script body that renders the document and keeps it up to date.
 *
 * Declares `vscodeApi`, which a page may acquire only once, and
 * `resetPreviewContent()` for scripts that alter the rendered blocks. Later
 * scripts on the page use both.
 *
 * The document travels as data rather than as markup in the page: half-typed
 * HTML, such as an unclosed comment, would otherwise swallow this script.
 */
export function getLiveUpdateScript(options: LiveUpdateOptions): string {
    return `
        const vscodeApi = acquireVsCodeApi();
        const resetPreviewContent = (function () {
            const root = document.querySelector(${toScriptLiteral(options.rootSelector)});
            const documentKey = ${toScriptLiteral(options.documentKey)};
            // How long the position is held after the layout last moved.
            const settleMs = 1000;

            let revision = ${options.revision};
            let lineCount = ${options.lineCount};
            let currentHtml = ${toScriptLiteral(options.html)};

            /* Source markup per block: mermaid rewrites the live one. */
            const sources = new WeakMap();
            const authoredOpen = new WeakMap();
            /* Per block: the elements in it that carry a source line. They
               are kept here, not in the markup, so that moving a block down a
               line does not make it a different block. */
            const sourceLines = new WeakMap();

            const takeSourceLines = (block) => {
                const found = [];
                if (block instanceof Element) {
                    [block, ...block.querySelectorAll('[${sourceLineAttribute}]')].forEach((element) => {
                        const line = parseInt(element.getAttribute('${sourceLineAttribute}'), 10);
                        element.removeAttribute('${sourceLineAttribute}');
                        if (line >= 0) {
                            found.push({ element, line });
                        }
                    });
                }
                sourceLines.set(block, found);
            };

            /* ---- Source lines and where they are on the page ---- */

            let markers;
            root.addEventListener('toggle', () => {
                markers = undefined;
            }, true);

            // Both the line and the position only ever increase from one
            // marker to the next, which is what lets them be searched.
            const getMarkers = () => {
                if (markers) {
                    return markers;
                }
                markers = [];
                let last = -1;
                root.childNodes.forEach((block) => {
                    (sourceLines.get(block) || []).forEach(({ element, line }) => {
                        const closed = element.parentElement.closest('details:not([open])');
                        // Footnotes are drawn away from where they are written.
                        if (line <= last || closed || element.getClientRects().length === 0) {
                            return;
                        }
                        markers.push({ element, line });
                        last = line;
                    });
                });
                return markers;
            };

            /** Interpolate between the markers either side of a line or position. */
            const interpolate = (value, from, to) => {
                const list = getMarkers();
                const point = (index) => {
                    if (index < 0) {
                        return { line: 0, y: 0 };
                    }
                    if (index >= list.length) {
                        return { line: lineCount, y: root.getBoundingClientRect().bottom + window.scrollY };
                    }
                    return {
                        line: list[index].line,
                        y: list[index].element.getBoundingClientRect().top + window.scrollY
                    };
                };

                let low = 0;
                let high = list.length;
                while (low < high) {
                    const middle = (low + high) >> 1;
                    if (point(middle)[from] <= value) {
                        low = middle + 1;
                    } else {
                        high = middle;
                    }
                }

                const before = point(low - 1);
                const after = point(low);
                const span = after[from] - before[from];
                const progress = span > 0 ? Math.min(1, (value - before[from]) / span) : 0;
                return before[to] + progress * (after[to] - before[to]);
            };

            const positionOfLine = (line) => line <= 0 ? 0 : interpolate(line, 'line', 'y');
            const lineAtTop = () => window.scrollY <= 0 ? 0 : interpolate(window.scrollY, 'y', 'line');

            /* ---- Reading position ---- */

            let held;
            let releaseTimer;
            // Only scrolling the reader does moves the editor; following the
            // editor, or holding still through an edit, must not echo back.
            let readerScrolls = false;

            const release = () => {
                held = undefined;
                clearTimeout(releaseTimer);
                document.documentElement.style.overflowAnchor = '';
            };

            const applyHeld = () => {
                if (!held) {
                    return;
                }
                let delta = -window.scrollY;
                if (held.node) {
                    delta = held.node.getBoundingClientRect().top - held.top;
                } else if (held.line !== undefined) {
                    delta = positionOfLine(held.line) - window.scrollY;
                }
                if (Math.abs(delta) >= 1) {
                    window.scrollBy({ top: delta, behavior: 'instant' });
                }
            };

            // Diagrams and images take their space late, so the position is
            // held until the layout settles or the reader moves.
            const hold = (position) => {
                held = position;
                readerScrolls = false;
                // The browser's own scroll anchoring would correct twice.
                document.documentElement.style.overflowAnchor = 'none';
                clearTimeout(releaseTimer);
                releaseTimer = setTimeout(release, settleMs);
                applyHeld();
            };

            const topBlockIndex = () => Array.from(root.children)
                .findIndex((block) => block.getBoundingClientRect().bottom > 0);

            const savePosition = () => {
                const index = window.scrollY > 0 ? topBlockIndex() : -1;
                vscodeApi.setState({
                    ...vscodeApi.getState(),
                    documentKey,
                    index,
                    top: index < 0 ? 0 : root.children[index].getBoundingClientRect().top
                });
            };

            ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((name) => {
                window.addEventListener(name, () => {
                    release();
                    readerScrolls = true;
                }, { passive: true, capture: true });
            });

            let postedLine;
            let saveQueued = false;
            window.addEventListener('scroll', () => {
                applyHeld();
                if (saveQueued) {
                    return;
                }
                saveQueued = true;
                requestAnimationFrame(() => {
                    saveQueued = false;
                    savePosition();
                    if (readerScrolls) {
                        const line = lineAtTop();
                        if (line !== postedLine) {
                            postedLine = line;
                            vscodeApi.postMessage({ type: 'preview-scrolled', line });
                        }
                    }
                });
            }, { passive: true });

            new ResizeObserver(() => {
                if (held) {
                    hold(held);
                }
            }).observe(root);

            /* ---- Libraries, loaded the first time a document needs them ---- */

            let mermaidLoad;
            const drawDiagrams = () => {
                if (!root.querySelector('pre.mermaid:not([data-processed])')) {
                    return;
                }
                mermaidLoad = mermaidLoad || new Promise((resolve) => {
                    const script = document.createElement('script');
                    script.nonce = ${toScriptLiteral(options.nonce)};
                    script.src = ${toScriptLiteral(options.mermaidUri)};
                    script.onload = resolve;
                    // Without the library, diagrams stay as their source text.
                    script.onerror = resolve;
                    document.head.appendChild(script);
                });
                mermaidLoad.then(() => {
                    ${getMermaidBootScript({ variables: options.mermaidVariables })}
                    if (typeof mermaid === 'undefined') {
                        root.querySelectorAll('pre.mermaid').forEach(revealDiagram);
                    }
                });
            };

            let katexLoaded = false;
            const loadKatex = () => {
                if (katexLoaded || !root.querySelector('[class^="katex"]')) {
                    return;
                }
                katexLoaded = true;
                const link = document.createElement('link');
                link.rel = 'stylesheet';
                link.href = ${toScriptLiteral(options.katexUri)};
                document.head.appendChild(link);
            };

            /* An edited diagram keeps the old one's space until it is drawn. */
            const reserveDiagram = (block, height) => {
                block.style.minHeight = height + 'px';
                block.style.color = 'transparent';
            };
            const revealDiagram = (block) => {
                block.style.minHeight = '';
                block.style.color = '';
            };
            new MutationObserver((records) => {
                records.forEach((record) => revealDiagram(record.target));
            }).observe(root, {
                subtree: true,
                attributeFilter: ['data-processed', 'data-mermaid-error']
            });

            /* ---- Content ---- */

            const isDiagram = (node) => node instanceof Element && node.matches('pre.mermaid');

            const patch = (html, reuse) => {
                const template = document.createElement('template');
                template.innerHTML = html;

                const before = Array.from(root.childNodes);
                const after = Array.from(template.content.childNodes);
                after.forEach((node) => {
                    takeSourceLines(node);
                    sources.set(node, node.nodeType === Node.ELEMENT_NODE ? node.outerHTML : node.nodeType + ':' + node.data);
                    if (node instanceof Element) {
                        [node, ...node.querySelectorAll('details')]
                            .filter((element) => element.matches('details'))
                            .forEach((element) => authoredOpen.set(element, element.open));
                    }
                });

                const same = (a, b) => reuse && sources.get(a) === sources.get(b);

                let start = 0;
                while (start < before.length && start < after.length && same(before[start], after[start])) {
                    start += 1;
                }
                let end = 0;
                while (end < before.length - start && end < after.length - start &&
                    same(before[before.length - 1 - end], after[after.length - 1 - end])) {
                    end += 1;
                }

                // An unchanged block may still have moved to another line.
                const keep = (node, replacement) => {
                    sourceLines.get(replacement).forEach(({ line }, index) => {
                        sourceLines.get(node)[index].line = line;
                    });
                    return node;
                };
                for (let index = 0; index < start; index++) {
                    keep(before[index], after[index]);
                }
                for (let index = 1; index <= end; index++) {
                    keep(before[before.length - index], after[after.length - index]);
                }

                const removed = before.slice(start, before.length - end);
                const added = after.slice(start, after.length - end);
                const tail = end > 0 ? before[before.length - end] : null;

                // Between two separate edits most blocks are still unchanged.
                const spare = new Map();
                if (reuse) {
                    removed.forEach((node) => {
                        const key = sources.get(node);
                        spare.set(key, (spare.get(key) || []).concat(node));
                    });
                }
                const next = added.map((node) => {
                    const match = (spare.get(sources.get(node)) || []).shift();
                    return match ? keep(match, node) : node;
                });
                const kept = new Set(next);

                const oldDetails = Array.from(root.querySelectorAll('details'))
                    .map((element) => ({ open: element.open, authored: authoredOpen.get(element) }));
                const oldHeights = removed
                    .filter((node) => isDiagram(node) && !kept.has(node) && node.hasAttribute('data-processed'))
                    .map((node) => node.offsetHeight);

                removed.filter((node) => !kept.has(node)).forEach((node) => node.remove());
                let cursor = start > 0 ? before[start - 1].nextSibling : root.firstChild;
                next.forEach((node) => {
                    if (node === cursor) {
                        cursor = cursor.nextSibling;
                    } else {
                        root.insertBefore(node, cursor || tail);
                    }
                });

                next.filter((node) => isDiagram(node) && !node.hasAttribute('data-processed'))
                    .slice(0, oldHeights.length)
                    .forEach((node, index) => reserveDiagram(node, oldHeights[index]));

                // A section the reader opened stays open while it is edited.
                markers = undefined;
                const newDetails = Array.from(root.querySelectorAll('details'));
                if (newDetails.length === oldDetails.length) {
                    newDetails.forEach((element, index) => {
                        if (authoredOpen.get(element) === oldDetails[index].authored) {
                            element.open = oldDetails[index].open;
                        }
                    });
                }
            };

            const render = (html, reuse) => {
                const blocks = Array.from(root.children);
                const tops = blocks.map((block) => block.getBoundingClientRect().top);
                const topIndex = window.scrollY > 0 ? topBlockIndex() : -1;
                const heldBefore = held;
                const scrollBefore = window.scrollY;

                document.documentElement.style.overflowAnchor = 'none';
                patch(html, reuse);

                let position;
                if (heldBefore && heldBefore.line === undefined && (!heldBefore.node || heldBefore.node.isConnected)) {
                    // Still settling from the last edit: the target stands.
                    position = heldBefore;
                } else if (topIndex < 0) {
                    position = scrollBefore > 0 ? undefined : { top: 0 };
                } else {
                    // The block at the top of the view, or when that is the
                    // one being edited, the nearest survivor above it, then
                    // below: the edited block then stays where it starts.
                    const order = blocks.map((block, index) => index);
                    const candidates = order.slice(0, topIndex + 1).reverse().concat(order.slice(topIndex + 1));
                    const index = candidates.find((candidate) => blocks[candidate].isConnected);
                    if (index !== undefined) {
                        position = { node: blocks[index], top: tops[index] };
                    } else if (root.children.length > 0) {
                        const block = root.children[Math.min(topIndex, root.children.length - 1)];
                        position = { node: block, top: tops[topIndex] };
                    }
                }

                if (position) {
                    hold(position);
                } else {
                    release();
                }

                loadKatex();
                drawDiagrams();
            };

            window.addEventListener('message', (event) => {
                const message = event.data;
                if (message && message.type === 'scroll-to-line') {
                    hold({ line: message.line });
                    return;
                }
                if (!message || message.type !== 'update-content' || message.revision <= revision) {
                    return;
                }
                revision = message.revision;
                currentHtml = message.html;
                lineCount = message.lineCount;
                render(currentHtml, true);
                savePosition();
            });

            // A hidden webview is discarded and loaded again when it is shown,
            // so the position has to outlive the page.
            const saved = vscodeApi.getState();
            render(currentHtml, true);
            const savedBlock = saved && saved.documentKey === documentKey && saved.index >= 0
                ? root.children[Math.min(saved.index, root.children.length - 1)]
                : undefined;
            hold(savedBlock ? { node: savedBlock, top: saved.top } : { top: 0 });

            // The page may have been loaded from markup older than the last
            // edit; the extension answers with anything newer.
            vscodeApi.postMessage({ type: 'preview-ready', revision });

            return () => render(currentHtml, false);
        })();
    `;
}
