/**
 * Find in the preview, laid out like the find widget of the VS Code editor.
 *
 * VS Code offers webviews a find bar of its own, but it has no options and no
 * count, and it cannot be extended. This one lives in the page, inside a
 * shadow root so that the document's styles and its own never meet.
 */

import { toScriptLiteral } from './liveUpdate';

/** Sent to the page to open the find widget, or focus it if it is open. */
export interface PreviewFindMessage {
    type: 'open-find';
}

/** Matches listed at most; more than anyone steps through. */
const maxMatches = 10000;

/*! Icons: Codicons, (c) Microsoft Corporation, CC BY 4.0, https://github.com/microsoft/vscode-codicons */
const icons = {
    matchCase: '<path fill-rule="evenodd" clip-rule="evenodd" d="M4.02602 3.34176C4.16218 2.93404 4.83818 2.93398 4.97426 3.34176L6.97426 9.34274C6.97526 9.34674 6.97817 9.35544 6.97817 9.35544L7.97426 12.3427C8.06126 12.6047 7.91984 12.8875 7.65786 12.9756C7.60486 12.9926 7.55165 13.0009 7.49965 13.0009C7.29082 13.0008 7.09602 12.868 7.02602 12.6591L6.14028 10.0009H2.86L1.97426 12.6591C1.88728 12.919 1.60634 13.0634 1.34243 12.9746C1.08043 12.8866 0.93902 12.6038 1.02602 12.3418L2.02211 9.35544C2.02311 9.35144 2.02602 9.34274 2.02602 9.34274L4.02602 3.34176ZM3.19399 8.99997H5.80629L4.49965 5.08102L3.19399 8.99997Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M11.8581 6.66794C13.165 6.73296 13.9427 7.48427 13.9967 8.69626L13.9997 8.83297V12.5078C13.9957 12.7568 13.809 12.9621 13.568 12.9951L13.4997 13C13.2469 12.9998 13.0376 12.8121 13.0045 12.5683L12.9997 12.5V12.4297C12.3407 12.8066 11.7316 13 11.1666 13C9.94081 12.9998 8.99965 12.1369 8.99965 10.833C8.99967 9.68299 9.79211 8.82889 11.1061 8.66989C11.7279 8.59493 12.3589 8.64164 12.9987 8.80954C12.9915 8.07194 12.6279 7.70704 11.8082 7.66598C11.1672 7.63398 10.7158 7.72415 10.4518 7.90915C10.2258 8.06799 9.91347 8.01301 9.75551 7.78708C9.59671 7.56115 9.65178 7.24878 9.87758 7.09079C10.3165 6.78283 10.9138 6.64715 11.6666 6.6611L11.8581 6.66794ZM12.7965 9.8154C12.2587 9.66749 11.7361 9.62551 11.2262 9.68747C10.4042 9.78747 9.99868 10.2244 9.99868 10.8574C9.99884 11.5881 10.474 12.0242 11.1657 12.0244C11.6196 12.0244 12.1777 11.8137 12.8336 11.3818L12.9987 11.2695V9.87594L12.7965 9.8154Z"/>',
    wholeWord: '<path d="M15.5 12.5C15.776 12.5 16 12.724 16 13V13.5C16 14.327 15.327 15 14.5 15H1.5C0.673 15 0 14.327 0 13.5V13C0 12.724 0.224 12.5 0.5 12.5C0.776 12.5 1 12.724 1 13V13.5C1 13.775 1.224 14 1.5 14H14.5C14.776 14 15 13.775 15 13.5V13C15 12.724 15.224 12.5 15.5 12.5Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M4.8584 5.6709C6.16516 5.73603 6.94308 6.48734 6.99707 7.69922L7 7.83594V11.5107C6.996 11.7596 6.80919 11.9649 6.56836 11.998L6.5 12.0029C6.24709 12.0029 6.038 11.8152 6.00488 11.5713L6 11.5029V11.4326C5.341 11.8096 4.73199 12.0029 4.16699 12.0029C2.941 12.0029 2 11.1399 2 9.83594C2.00003 8.68597 2.79247 7.83185 4.10645 7.67285C4.7283 7.59793 5.35918 7.64552 5.99902 7.81348C5.99202 7.07548 5.62762 6.70995 4.80762 6.66895C4.16686 6.637 3.7161 6.72717 3.45215 6.91211C3.22615 7.07111 2.91386 7.01604 2.75586 6.79004C2.5969 6.56404 2.65194 6.25174 2.87793 6.09375C3.31692 5.78579 3.91404 5.65006 4.66699 5.66406L4.8584 5.6709ZM5.79688 8.81836C5.25888 8.67037 4.73558 8.62843 4.22559 8.69043C3.40389 8.79054 2.99902 9.22747 2.99902 9.86035C2.99917 10.5911 3.47413 11.0273 4.16602 11.0273C4.62001 11.0273 5.17799 10.8168 5.83398 10.3848L5.99902 10.2725V8.87891L5.79688 8.81836Z"/><path fill-rule="evenodd" clip-rule="evenodd" d="M9.55078 2.00586C9.78578 2.02986 9.97307 2.21715 9.99707 2.45215C10 2.46907 10 2.48601 10 2.50293V6.60254C10.418 6.22566 10.9371 6.00293 11.5 6.00293C12.881 6.00293 14 7.34596 14 9.00293C14 10.6599 12.881 12.0029 11.5 12.0029C10.9371 12.0029 10.418 11.7802 10 11.4033V11.5029C10 11.7619 9.80278 11.974 9.55078 12C9.53385 12.003 9.51693 12.0029 9.5 12.0029C9.224 12.0029 9 11.7789 9 11.5029V2.50293C9 2.486 9.00095 2.46907 9.00293 2.45215C9.02793 2.20015 9.241 2.00293 9.5 2.00293C9.51692 2.00293 9.53386 2.00388 9.55078 2.00586ZM11.4355 7.00391C11.0307 7.03208 10.5769 7.31545 10.29 7.82227C10.1232 8.12611 10.018 8.49479 10.002 8.89453C9.99995 8.92952 10 8.96597 10 9.00195C10 9.03795 10.001 9.07438 10.002 9.10938C10.018 9.50814 10.1222 9.87582 10.2891 10.1797C10.576 10.6875 11.0307 10.9728 11.4355 11C11.4565 11.002 11.478 11.002 11.5 11.002C11.522 11.002 11.5435 11.001 11.5645 11C11.9693 10.9728 12.424 10.6875 12.7109 10.1797C12.8778 9.87582 12.982 9.50814 12.998 9.10938C13 9.07438 13 9.03795 13 9.00195C13 8.96597 12.999 8.92952 12.998 8.89453C12.982 8.49479 12.8768 8.12611 12.71 7.82227C12.4231 7.31545 11.9693 7.03109 11.5645 7.00391C11.5435 7.00191 11.522 7.00195 11.5 7.00195C11.478 7.00195 11.4565 7.00291 11.4355 7.00391Z"/>',
    regex: '<path d="M11.498 5H9.705L10.973 3.732C11.168 3.537 11.168 3.22 10.973 3.025C10.778 2.83 10.461 2.83 10.266 3.025L8.998 4.293V2.5C8.998 2.224 8.774 2 8.498 2C8.222 2 7.998 2.224 7.998 2.5V4.293L6.73 3.025C6.535 2.83 6.218 2.83 6.023 3.025C5.828 3.22 5.828 3.537 6.023 3.732L7.291 5H5.498C5.222 5 4.998 5.224 4.998 5.5C4.998 5.776 5.222 6 5.498 6H7.291L6.023 7.268C5.828 7.463 5.828 7.78 6.023 7.975C6.121 8.073 6.249 8.121 6.377 8.121C6.505 8.121 6.633 8.072 6.731 7.975L7.999 6.707V8.5C7.999 8.776 8.223 9 8.499 9C8.775 9 8.999 8.776 8.999 8.5V6.707L10.267 7.975C10.365 8.073 10.493 8.121 10.621 8.121C10.749 8.121 10.877 8.072 10.975 7.975C11.17 7.78 11.17 7.463 10.975 7.268L9.707 6H11.5C11.776 6 12 5.776 12 5.5C12 5.224 11.776 5 11.5 5H11.498ZM5 12C5 12.552 4.552 13 4 13C3.448 13 3 12.552 3 12C3 11.448 3.448 11 4 11C4.552 11 5 11.448 5 12Z"/>',
    previous: '<path d="M13.854 7.14576L8.85401 2.14576C8.65901 1.95076 8.34201 1.95076 8.14701 2.14576L3.14601 7.14576C2.95101 7.34076 2.95101 7.65776 3.14601 7.85276C3.34101 8.04776 3.65801 8.04776 3.85301 7.85276L7.99901 3.70676V13.4998C7.99901 13.7758 8.22301 13.9998 8.49901 13.9998C8.77501 13.9998 8.99901 13.7758 8.99901 13.4998V3.70676L13.145 7.85276C13.243 7.95076 13.371 7.99876 13.499 7.99876C13.627 7.99876 13.755 7.94976 13.853 7.85276C14.048 7.65776 14.048 7.34076 13.853 7.14576H13.854Z"/>',
    next: '<path d="M13.854 8.146C13.659 7.951 13.342 7.951 13.147 8.146L9.00096 12.292V2.5C9.00096 2.224 8.77696 2 8.50096 2C8.22496 2 8.00096 2.224 8.00096 2.5V12.293L3.85496 8.147C3.65996 7.952 3.34296 7.952 3.14796 8.147C2.95296 8.342 2.95296 8.659 3.14796 8.854L8.14796 13.854C8.24596 13.952 8.37396 14 8.50196 14C8.62996 14 8.75796 13.951 8.85596 13.854L13.856 8.854C14.051 8.659 14.051 8.342 13.856 8.147L13.854 8.146Z"/>',
    selection: '<path d="M2 3.5C2 3.22386 2.22386 3 2.5 3H10.5C10.7761 3 11 3.22386 11 3.5C11 3.77614 10.7761 4 10.5 4H2.5C2.22386 4 2 3.77614 2 3.5ZM2 11.5C2 11.2239 2.22386 11 2.5 11H9.5C9.77614 11 10 11.2239 10 11.5C10 11.7761 9.77614 12 9.5 12H2.5C2.22386 12 2 11.7761 2 11.5ZM2.5 7C2.22386 7 2 7.22386 2 7.5C2 7.77614 2.22386 8 2.5 8H13.5C13.7761 8 14 7.77614 14 7.5C14 7.22386 13.7761 7 13.5 7H2.5Z"/>',
    close: '<path d="M13.85 13.1502C14.05 13.3502 14.05 13.6602 13.85 13.8602C13.75 13.9602 13.62 14.0102 13.5 14.0102C13.38 14.0102 13.24 13.9602 13.15 13.8602L8 8.71023L2.85 13.8602C2.75 13.9602 2.62 14.0102 2.5 14.0102C2.38 14.0102 2.24 13.9602 2.15 13.8602C1.95 13.6602 1.95 13.3502 2.15 13.1502L7.3 8.00023L2.15 2.85023C1.95 2.65023 1.95 2.34023 2.15 2.14023C2.35 1.94023 2.66 1.94023 2.86 2.14023L8.01 7.29023L13.16 2.14023C13.36 1.94023 13.67 1.94023 13.87 2.14023C14.07 2.34023 14.07 2.65023 13.87 2.85023L8.72 8.00023L13.87 13.1502H13.85Z"/>'
};

const markup = `
    <style>
        :host {
            all: initial;
            position: fixed;
            top: 4px;
            right: 18px;
            z-index: 2147483647;
            width: 419px;
            max-width: calc(100vw - 32px);
            color-scheme: light dark;
        }
        :host([hidden]) { display: none; }
        * { box-sizing: border-box; margin: 0; }
        .widget {
            display: flex;
            align-items: flex-start;
            padding: 3px 4px 3px 9px;
            font: 12px/19px var(--vscode-font-family, system-ui, sans-serif);
            color: var(--vscode-editorWidget-foreground, var(--vscode-foreground));
            background: var(--vscode-editorWidget-background);
            border: 1px solid var(--vscode-widget-border, var(--vscode-editorWidget-border, var(--vscode-contrastBorder, transparent)));
            border-radius: 8px;
            box-shadow: 0 0 12px var(--vscode-widget-shadow, transparent);
        }
        .field { flex: 1; min-width: 0; }
        .box {
            display: flex;
            align-items: center;
            height: 25px;
            padding-right: 2px;
            background: var(--vscode-input-background);
            border: 1px solid var(--vscode-input-border, transparent);
            border-radius: 4px;
        }
        .box:focus-within { border-color: var(--vscode-focusBorder); }
        .invalid .box { border-color: var(--vscode-inputValidation-errorBorder, var(--vscode-errorForeground)); }
        input {
            flex: 1;
            min-width: 0;
            height: 100%;
            padding: 0 6px;
            font: 13px var(--vscode-font-family, system-ui, sans-serif);
            color: var(--vscode-input-foreground);
            background: transparent;
            border: none;
            outline: none;
        }
        input::placeholder { color: var(--vscode-input-placeholderForeground); }
        button {
            flex: none;
            display: flex;
            align-items: center;
            justify-content: center;
            width: 22px;
            height: 22px;
            padding: 0;
            margin: 1.5px 0 0 3px;
            color: inherit;
            background: transparent;
            border: none;
            border-radius: 5px;
            cursor: pointer;
        }
        button:hover { background: var(--vscode-toolbar-hoverBackground); }
        button:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
        button:disabled { color: var(--vscode-disabledForeground); background: none; cursor: default; }
        svg { display: block; width: 16px; height: 16px; fill: currentColor; }
        .box button {
            width: 20px;
            height: 20px;
            margin: 0 0 0 2px;
            color: var(--vscode-input-foreground);
            border: 1px solid transparent;
            border-radius: 3px;
        }
        .box button:hover { background: var(--vscode-inputOption-hoverBackground); }
        button[aria-checked="true"] {
            color: var(--vscode-inputOption-activeForeground);
            background: var(--vscode-inputOption-activeBackground);
            border: 1px solid var(--vscode-inputOption-activeBorder, transparent);
        }
        .count {
            flex: none;
            min-width: 69px;
            margin-left: 3px;
            padding-left: 2px;
            line-height: 25px;
            text-align: center;
            white-space: nowrap;
            font-variant-numeric: tabular-nums;
        }
        .none .count { color: var(--vscode-errorForeground); }
        .error {
            padding: 4px 6px 2px;
            overflow-wrap: anywhere;
            color: var(--vscode-errorForeground);
        }
        .error:empty { display: none; }
        @media (max-width: 380px) { .count { display: none; } }
        @media print { :host { display: none; } }
    </style>
    <div class="widget" role="search">
        <div class="field">
            <div class="box">
                <input type="text" placeholder="Find" aria-label="Find" spellcheck="false" autocomplete="off">
                <button role="checkbox" data-action="matchCase" data-key="KeyC" title="Match Case">${icon('matchCase')}</button>
                <button role="checkbox" data-action="wholeWord" data-key="KeyW" title="Match Whole Word">${icon('wholeWord')}</button>
                <button role="checkbox" data-action="regex" data-key="KeyR" title="Use Regular Expression">${icon('regex')}</button>
            </div>
            <div class="error" role="alert"></div>
        </div>
        <div class="count" role="status"></div>
        <button data-action="previous" data-hint="Shift+Enter" title="Previous Match">${icon('previous')}</button>
        <button data-action="next" data-hint="Enter" title="Next Match">${icon('next')}</button>
        <button role="checkbox" data-action="selection" data-key="KeyL" title="Find in Selection">${icon('selection')}</button>
        <button data-action="close" data-hint="Escape" title="Close">${icon('close')}</button>
    </div>`;

/** The document's own stylesheet has to carry these: the matches are in it. */
const highlightStyles = `
    ::highlight(pm-find-selection) { background-color: var(--vscode-editor-inactiveSelectionBackground); }
    ::highlight(pm-find-scope) { background-color: var(--vscode-editor-findRangeHighlightBackground); }
    ::highlight(pm-find-match) { background-color: var(--pm-find-match); color: var(--pm-find-match-text); }
    ::highlight(pm-find-current) { background-color: var(--pm-find-current-match); color: var(--pm-find-match-text); }`;

function icon(name: keyof typeof icons): string {
    return `<svg viewBox="0 0 16 16" aria-hidden="true">${icons[name]}</svg>`;
}

/**
 * Script body for the find widget. Runs after the live update script, whose
 * `vscodeApi` it uses.
 *
 * Matches are painted with the CSS Custom Highlight API, which leaves the DOM
 * alone: wrapping them in elements would make every block with a match look
 * edited to the live update.
 */
export function getFindWidgetScript(rootSelector: string): string {
    return String.raw`
        (function () {
            const root = document.querySelector(${toScriptLiteral(rootSelector)});
            const isMac = /Mac/.test(navigator.platform);
            const limit = ${maxMatches};

            const host = document.createElement('div');
            host.hidden = true;
            const shadow = host.attachShadow({ mode: 'open' });
            shadow.innerHTML = ${toScriptLiteral(markup)};
            document.documentElement.appendChild(host);

            const style = document.createElement('style');
            style.textContent = ${toScriptLiteral(highlightStyles)};
            document.head.appendChild(style);

            const widget = shadow.querySelector('.widget');
            const input = shadow.querySelector('input');
            const count = shadow.querySelector('.count');
            const error = shadow.querySelector('.error');
            const buttons = {};
            shadow.querySelectorAll('button').forEach((button) => {
                const key = button.dataset.key && button.dataset.key.slice(3);
                const hint = key ? (isMac ? '\u2325\u2318' + key : 'Alt+' + key) : button.dataset.hint;
                button.title += ' (' + hint + ')';
                button.setAttribute('aria-label', button.title);
                buttons[button.dataset.action] = button;
            });

            const saved = (vscodeApi.getState() || {}).find || {};
            const options = { matchCase: !!saved.matchCase, wholeWord: !!saved.wholeWord, regex: !!saved.regex };
            const history = saved.history || [];
            let historyIndex = history.length;

            let isOpen = false;
            let matches = [];
            let truncated = false;
            let currentIndex = -1;
            /* Where the next search starts from. A live range, so it stays
               put while the document around it is edited. */
            let origin;
            let selected;
            let scope;

            const saveState = () => {
                vscodeApi.setState({
                    ...vscodeApi.getState(),
                    find: { ...options, open: isOpen, query: input.value, history }
                });
            };

            /* ---- The text of the page, one entry per visual line ---- */

            // Reading the page is the slow part, so it is done once and kept
            // until the document changes, not repeated for every keystroke.
            let lines;

            const skipped = new Set(['STYLE', 'SCRIPT', 'TITLE', 'DESC', 'MATH', 'TEMPLATE']);

            const readLines = () => {
                if (lines) {
                    return lines;
                }
                lines = [];
                let text = '';
                let parts = [];

                const endLine = () => {
                    if (text.trim()) {
                        lines.push({ text, parts });
                    }
                    text = '';
                    parts = [];
                };
                const add = (node, from, value) => {
                    parts.push({ node, from, at: text.length });
                    text += value;
                };

                const readText = (node, preformatted) => {
                    const data = node.data.replace(/\u00a0/g, ' ');
                    if (preformatted) {
                        let from = 0;
                        data.split('\n').forEach((piece, index) => {
                            if (index > 0) {
                                endLine();
                            }
                            if (piece) {
                                add(node, from, piece);
                            }
                            from += piece.length + 1;
                        });
                        return;
                    }
                    // Collapse white space the way the page shows it.
                    const flat = data.replace(/[\t\r\n\f]/g, ' ');
                    const afterSpace = !text || text.endsWith(' ');
                    if (!flat.includes('  ') && !(afterSpace && flat.startsWith(' '))) {
                        add(node, 0, flat);
                        return;
                    }
                    for (const piece of flat.matchAll(/ +|[^ ]+/g)) {
                        if (piece[0][0] !== ' ') {
                            add(node, piece.index, piece[0]);
                        } else if (text && !text.endsWith(' ')) {
                            add(node, piece.index, ' ');
                        }
                    }
                };

                const read = (parent, preformatted) => {
                    for (let node = parent.firstChild; node; node = node.nextSibling) {
                        if (node.nodeType === Node.TEXT_NODE) {
                            readText(node, preformatted);
                            continue;
                        }
                        if (node.nodeType !== Node.ELEMENT_NODE) {
                            continue;
                        }
                        const tag = node.tagName.toUpperCase();
                        // katex writes every equation twice, once for screen
                        // readers; only the visible copy is searched.
                        if (skipped.has(tag) || node.classList.contains('katex-mathml')) {
                            continue;
                        }
                        if (tag === 'BR') {
                            endLine();
                            continue;
                        }
                        const computed = getComputedStyle(node);
                        if (computed.display === 'none' || computed.visibility === 'hidden') {
                            continue;
                        }
                        const inline = node instanceof SVGElement
                            ? tag === 'TSPAN' && !node.classList.contains('text-outer-tspan')
                            : /^(inline|contents|ruby)/.test(computed.display);
                        if (!inline) {
                            endLine();
                        }
                        read(node, /^(pre|break-spaces)/.test(computed.whiteSpace));
                        if (!inline) {
                            endLine();
                        }
                    }
                };

                read(root, false);
                endLine();
                return lines;
            };

            /* ---- Searching ---- */

            const createPattern = () => {
                const source = options.regex ? input.value : input.value.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&');
                const flags = options.matchCase ? 'g' : 'gi';
                try {
                    return new RegExp(source, flags + 'u');
                } catch (unicodeError) {
                    // Patterns such as \- are only an error in unicode mode.
                    return new RegExp(source, flags);
                }
            };

            const wordCharacter = /[\p{L}\p{M}\p{N}_]/u;
            const isWord = (text, start, end) => {
                const joins = (index) => index > 0 && index < text.length
                    && wordCharacter.test(text[index - 1]) && wordCharacter.test(text[index]);
                return !joins(start) && !joins(end);
            };

            const toRange = (line, start, end) => {
                const partAt = (offset) => {
                    let low = 0;
                    let high = line.parts.length - 1;
                    while (low < high) {
                        const middle = (low + high + 1) >> 1;
                        if (line.parts[middle].at <= offset) {
                            low = middle;
                        } else {
                            high = middle - 1;
                        }
                    }
                    return line.parts[low];
                };
                const first = partAt(start);
                const last = partAt(end - 1);
                // Static ranges cost nothing to keep; thousands of live ones
                // would slow down every edit to the page.
                return new StaticRange({
                    startContainer: first.node,
                    startOffset: first.from + start - first.at,
                    endContainer: last.node,
                    endOffset: last.from + end - last.at
                });
            };

            const isInScope = (range) => !scope || (
                scope.comparePoint(range.startContainer, range.startOffset) === 0
                && scope.comparePoint(range.endContainer, range.endOffset) === 0
            );

            const findMatches = () => {
                matches = [];
                truncated = false;
                error.textContent = '';
                if (!input.value) {
                    return;
                }

                let pattern;
                try {
                    pattern = createPattern();
                } catch (syntaxError) {
                    // The pattern is in the box already; keep only what is wrong with it.
                    error.textContent = syntaxError.message.replace(/: \/[^]*\/[a-z]*: /, ': ');
                    return;
                }

                for (const line of readLines()) {
                    pattern.lastIndex = 0;
                    let found;
                    while ((found = pattern.exec(line.text))) {
                        const end = found.index + found[0].length;
                        if (end === found.index) {
                            // An empty match does not move the pattern along.
                            pattern.lastIndex += line.text.codePointAt(end) > 0xffff ? 2 : 1;
                            continue;
                        }
                        if (options.wholeWord && !isWord(line.text, found.index, end)) {
                            continue;
                        }
                        const range = toRange(line, found.index, end);
                        if (!isInScope(range)) {
                            continue;
                        }
                        if (matches.length === limit) {
                            truncated = true;
                            return;
                        }
                        matches.push(range);
                    }
                }
            };

            const toLiveRange = (range) => {
                const live = document.createRange();
                live.setStart(range.startContainer, range.startOffset);
                live.setEnd(range.endContainer, range.endOffset);
                return live;
            };

            /** The first match for which the test holds; it must hold for all after it. */
            const firstMatch = (test) => {
                let low = 0;
                let high = matches.length;
                while (low < high) {
                    const middle = (low + high) >> 1;
                    if (test(matches[middle])) {
                        high = middle;
                    } else {
                        low = middle + 1;
                    }
                }
                return low;
            };

            /** The first match at or after the origin, or the top of the view. */
            const indexFromOrigin = () => {
                if (origin && root.contains(origin.startContainer)) {
                    const point = origin.cloneRange();
                    point.collapse(true);
                    return firstMatch((range) => point.comparePoint(range.startContainer, range.startOffset) >= 0);
                }
                return firstMatch((range) => toLiveRange(range).getBoundingClientRect().bottom > 0);
            };

            /* ---- Showing the matches ---- */

            const canHighlight = typeof Highlight !== 'undefined' && !!CSS.highlights;

            const highlight = (name, ranges, priority) => {
                if (!canHighlight) {
                    return;
                }
                if (ranges.length === 0) {
                    CSS.highlights.delete(name);
                    return;
                }
                const painted = new Highlight();
                ranges.forEach((range) => painted.add(range));
                painted.priority = priority;
                CSS.highlights.set(name, painted);
            };

            const showScope = () => {
                highlight('pm-find-selection', isOpen && selected && !scope ? [selected] : [], 0);
                highlight('pm-find-scope', isOpen && scope ? [scope] : [], 0);
                buttons.selection.disabled = !selected && !scope;
                buttons.selection.setAttribute('aria-checked', String(!!scope));
            };

            const showMatches = () => {
                highlight('pm-find-match', isOpen ? matches : [], 1);
            };

            const showCurrent = () => {
                const range = matches[currentIndex];
                highlight('pm-find-current', isOpen && range ? [range] : [], 2);
                if (!canHighlight && isOpen && range) {
                    // Too old to highlight: mark the current match at least.
                    getSelection().setBaseAndExtent(
                        range.startContainer, range.startOffset, range.endContainer, range.endOffset
                    );
                }

                const none = matches.length === 0;
                count.textContent = none
                    ? 'No results'
                    : (currentIndex < 0 ? '?' : currentIndex + 1) + ' of ' + matches.length + (truncated ? '+' : '');
                widget.classList.toggle('none', none && input.value !== '');
                widget.classList.toggle('invalid', error.textContent !== '');
                buttons.previous.disabled = none;
                buttons.next.disabled = none;
            };

            const reveal = (range) => {
                for (let node = range.startContainer.parentElement; node && node !== root; node = node.parentElement) {
                    if (node.tagName === 'DETAILS' && !node.open && !range.startContainer.parentElement.closest('summary')) {
                        node.open = true;
                    }
                }

                const live = toLiveRange(range);
                // Wide code blocks, tables and equations scroll on their own.
                for (let node = range.startContainer.parentElement; node && node !== root; node = node.parentElement) {
                    if (node.scrollWidth > node.clientWidth && /auto|scroll/.test(getComputedStyle(node).overflowX)) {
                        const outer = node.getBoundingClientRect();
                        const inner = live.getBoundingClientRect();
                        if (inner.left < outer.left || inner.right > outer.right) {
                            node.scrollLeft += inner.left + inner.width / 2 - outer.left - outer.width / 2;
                        }
                    }
                }

                const match = live.getBoundingClientRect();
                const cover = host.getBoundingClientRect();
                const covered = match.top < cover.bottom && match.right > cover.left && match.left < cover.right;
                if (match.top < 0 || match.bottom > window.innerHeight || covered) {
                    window.scrollBy({
                        top: match.top + match.height / 2 - window.innerHeight / 2,
                        behavior: 'instant'
                    });
                }
            };

            const goTo = (index) => {
                currentIndex = index;
                const range = matches[index];
                if (range) {
                    origin = toLiveRange(range);
                    reveal(range);
                }
                showCurrent();
            };

            /** Search again. With 'jump', move to the nearest match ahead. */
            const search = (jump) => {
                findMatches();
                showMatches();
                const index = matches.length > 0 ? indexFromOrigin() : -1;
                if (jump) {
                    goTo(matches.length > 0 ? index % matches.length : -1);
                    return;
                }
                // Only a match right where the last one was is still current.
                const range = matches[index];
                const same = range && origin && !origin.collapsed
                    && origin.startContainer === range.startContainer && origin.startOffset === range.startOffset;
                currentIndex = same ? index : -1;
                showCurrent();
            };

            const step = (direction) => {
                remember();
                if (matches.length === 0) {
                    return;
                }
                const from = currentIndex >= 0
                    ? currentIndex + direction
                    : indexFromOrigin() - (direction < 0 ? 1 : 0);
                goTo((from + matches.length) % matches.length);
            };

            /* ---- History ---- */

            const remember = () => {
                const query = input.value;
                if (query && history[history.length - 1] !== query) {
                    const known = history.indexOf(query);
                    if (known >= 0) {
                        history.splice(known, 1);
                    }
                    history.push(query);
                    history.splice(0, history.length - 50);
                    saveState();
                }
                historyIndex = history.length - (query ? 1 : 0);
            };

            const recall = (direction) => {
                const index = historyIndex + direction;
                if (index < 0 || index > history.length) {
                    return;
                }
                historyIndex = index;
                input.value = history[index] || '';
                search(true);
                saveState();
            };

            /* ---- Actions ---- */

            const open = () => {
                if (!isOpen) {
                    isOpen = true;
                    host.hidden = false;
                    origin = selected && selected.cloneRange();
                }
                const text = selected && !scope ? selected.toString() : '';
                if (text.trim() && text.length < 200 && !text.includes('\n')) {
                    input.value = options.regex ? text.replace(/[\\^$.*+?()[\]{}|\/]/g, '\\$&') : text;
                    origin = selected.cloneRange();
                }
                input.focus();
                input.select();
                showScope();
                search(false);
                saveState();
            };

            const close = () => {
                remember();
                isOpen = false;
                host.hidden = true;
                scope = undefined;
                const range = matches[currentIndex];
                showScope();
                showMatches();
                showCurrent();
                // Leave the match selected, ready to copy, as the editor does.
                input.blur();
                if (range) {
                    getSelection().setBaseAndExtent(
                        range.startContainer, range.startOffset, range.endContainer, range.endOffset
                    );
                }
                saveState();
            };

            const showOptions = () => {
                Object.keys(options).forEach((name) => {
                    buttons[name].setAttribute('aria-checked', String(options[name]));
                });
            };

            const act = (action) => {
                if (action in options) {
                    options[action] = !options[action];
                    showOptions();
                    search(true);
                    saveState();
                } else if (action === 'selection') {
                    if (scope || selected) {
                        scope = scope ? undefined : selected.cloneRange();
                        origin = scope ? scope.cloneRange() : origin;
                        showScope();
                        search(true);
                    }
                } else if (action === 'close') {
                    close();
                } else {
                    step(action === 'next' ? 1 : -1);
                }
            };

            /* ---- Events ---- */

            // Keeps the focus, and with it the caret, in the input.
            shadow.addEventListener('mousedown', (event) => {
                if (event.target !== input) {
                    event.preventDefault();
                }
            });
            shadow.addEventListener('click', (event) => {
                const button = event.target.closest('button');
                if (button) {
                    act(button.dataset.action);
                }
            });
            input.addEventListener('input', () => {
                historyIndex = history.length;
                search(true);
                saveState();
            });

            const actionOf = (event) => {
                const inInput = shadow.activeElement === input;
                const plain = !event.altKey && !event.ctrlKey && !event.metaKey;
                if (event.altKey && !event.ctrlKey && !event.shiftKey && event.metaKey === isMac) {
                    const option = Object.values(buttons).find((button) => button.dataset.key === event.code);
                    return option && (() => act(option.dataset.action));
                }
                if (event.key === 'F3' && plain || event.code === 'KeyG' && isMac && event.metaKey && !event.altKey
                    || event.key === 'Enter' && inInput && plain) {
                    return () => step(event.shiftKey ? -1 : 1);
                }
                if (event.key === 'Escape' && plain) {
                    return close;
                }
                if (inInput && plain && !event.shiftKey && (event.key === 'ArrowUp' || event.key === 'ArrowDown')) {
                    return () => recall(event.key === 'ArrowUp' ? -1 : 1);
                }
                return undefined;
            };

            // Captured at the window: VS Code listens there too, and would
            // run its own shortcut for the same keys.
            window.addEventListener('keydown', (event) => {
                const action = isOpen && !event.isComposing && actionOf(event);
                if (action) {
                    event.preventDefault();
                    event.stopPropagation();
                    action();
                } else if (event.code === 'KeyA' && (event.ctrlKey || event.metaKey) && shadow.activeElement === input) {
                    // The browser selects the text at once. VS Code would do it
                    // again a moment later, over whatever was typed by then.
                    event.stopPropagation();
                }
            }, true);

            document.addEventListener('selectionchange', () => {
                const selection = getSelection();
                if (selection.rangeCount === 0 || !root.contains(selection.anchorNode) || !root.contains(selection.focusNode)) {
                    // The focus went to the input; what was selected still counts.
                    return;
                }
                const range = selection.getRangeAt(0);
                selected = range.collapsed ? undefined : range.cloneRange();
                if (isOpen && canHighlight) {
                    // Searching goes on from where the reader clicked.
                    origin = range.cloneRange();
                    if (currentIndex >= 0) {
                        currentIndex = -1;
                        showCurrent();
                    }
                    showScope();
                }
            });

            window.addEventListener('message', (event) => {
                if (event.data && event.data.type === 'open-find') {
                    open();
                }
            });

            // Edits and freshly drawn diagrams change what there is to find.
            let refresh;
            new MutationObserver(() => {
                lines = undefined;
                clearTimeout(refresh);
                if (isOpen) {
                    refresh = setTimeout(() => search(false), 100);
                }
            }).observe(root, { childList: true, characterData: true, subtree: true });

            showOptions();
            showScope();
            input.value = saved.query || '';
            if (saved.open) {
                // The page was reloaded behind an open widget: put it back,
                // without taking the focus or moving the reader.
                isOpen = true;
                host.hidden = false;
                search(false);
            }
        })();
    `;
}
