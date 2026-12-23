# Local Development

How to build, run, and debug **Pretty Markdown** from source.

---

## 1. Prerequisites

| Requirement | Version | Notes |
|---|---|---|
| Node.js | 24 LTS | [`.nvmrc`](../../.nvmrc) names the exact release, so `nvm install` picks it up. The packaging tool needs 22+ |
| npm | 9+ | Lockfile is `package-lock.json` — use npm, not yarn/pnpm |
| VS Code | 1.60+ | Matches `engines.vscode` in `package.json` |

Recommended VS Code extensions (VS Code will prompt you — they come from `.vscode/extensions.json`):

- `dbaeumer.vscode-eslint`
- `connor4312.esbuild-problem-matchers` — required for the watch task's problem matcher
- `ms-vscode.extension-test-runner`

Install dependencies once:

```bash
nvm install   # the Node.js release in .nvmrc
npm install
```

`.nvmrc` holds a full version rather than `24`, because `24` is satisfied by whichever 24.x is already installed, patched or not. Dependabot does not update it: raise it by hand when Node.js announces a [security release](https://nodejs.org/en/blog/vulnerability). It only affects this toolchain — users run the extension on the Node.js inside their VS Code.

---

Everything below also has a shortcut in the [`Makefile`](../../Makefile) — run `make` to list them:

```bash
make run      # build, then open a test window with the extension loaded
make watch    # rebuild on every save; reload the test window to see it
make check    # type-check and lint
make install  # package it and install it into your own VS Code
```

`make run` attaches no debugger. For breakpoints, use F5.

---

## 2. The fast path — press F5

1. Open the repo folder in VS Code.
2. Press <kbd>F5</kbd> (or **Run and Debug → "Run Extension"**).

That launches the `Run Extension` config in `.vscode/launch.json`, which:

- runs the default build task (`watch`) first via `preLaunchTask`,
- opens a second VS Code window — the **Extension Development Host** — with the extension loaded from `--extensionDevelopmentPath=${workspaceFolder}`,
- attaches the debugger against `dist/**/*.js` source maps.

In the new window, open any `.md` file ([`markdown-everything.md`](../devdocs/resources/markdown-everything.md) is a good sample, and the one `make run` opens) and try:

- `Ctrl+Shift+Q` — Preview
- `Ctrl+Shift+E` — Export PDF
- Command Palette → type `Pretty Markdown` for the full command list
- The **Pretty Markdown** icon in the Activity Bar for the tree view

> The `watch` task keeps running in the background. Leave it alone — it is what makes edit → reload cycles fast.

---

## 3. What the build actually does

`esbuild.js` bundles **two** entry points in one pass:

| Entry | Platform | Output | Used by |
|---|---|---|---|
| `src/extension.ts` | node | `dist/extension.js` | `main` — desktop VS Code |
| `src/extension.web.ts` | browser | `dist/extension.web.js` | `browser` — vscode.dev / github.dev |

`vscode` is marked external; everything else (markdown-it, highlight.js, puppeteer-core) is bundled. Sourcemaps are on unless `--production` is passed.

### Scripts

```bash
npm run watch          # esbuild watch + tsc --noEmit watch, in parallel (the F5 build task)
npm run watch:esbuild  # bundling only
npm run watch:tsc      # type errors only, emits nothing
npm run check-types    # one-shot tsc --noEmit
npm run lint           # eslint src
npm run fix            # eslint src --fix
npm run compile        # check-types + lint (no bundling)
npm run package-build  # minified production bundle -> dist/
npm run package        # vsce package -> .vsix
```

Note that `compile` does **not** produce `dist/` — only `watch:esbuild` and `package-build` do. If the Extension Development Host says the extension can't be found, `dist/extension.js` is probably missing; run `npm run package-build` once to prove the bundle builds.

### The pre-commit hook

`npm install` runs `prepare`, which points `core.hooksPath` at [`.githooks/`](../../.githooks). Nothing else has to be remembered, and the hook is version-controlled rather than copied into `.git/hooks`, where it would rot out of date. Re-run it by hand any time with:

```bash
node scripts/install-hooks.js
```

Every commit then runs three checks, and blocks on any of them:

| Check | What it runs |
|---|---|
| repo rules | `scripts/check-staged.js` — merge conflict markers and emoji, in the lines the commit **adds** |
| check-types | `tsc --noEmit` |
| lint | `eslint src` |

Only added lines are examined for the repo rules, so files that already carry an emoji — the README's closing lines, esbuild's error glyph — do not block work that has nothing to do with them. A commit touching `src/` without `CHANGELOG.md` gets a note rather than a refusal, because only the author knows whether the change is user-visible.

About four seconds in total. `git commit --no-verify` skips it when you genuinely need to, and `git commit --allow-empty -m "test hook"` is the quickest way to watch it run.

---

## 4. The edit → see-it-work loop

1. Edit a file under `src/`.
2. esbuild rewrites `dist/` within ~100 ms.
3. In the Extension Development Host window, reload: **Developer: Reload Window** (`Ctrl+R`), or click the ↻ button in the debug toolbar of the main window.

Changes to `package.json` — new commands, menus, keybindings, activation events — are **not** picked up by a reload. Stop the debug session and press <kbd>F5</kbd> again.

### Where output goes

- `console.log` from the extension host → **Debug Console** of the *main* window.
- Errors inside the preview webview → in the Dev Host, run **Developer: Open Webview Developer Tools**.
- Breakpoints work directly in the `.ts` files thanks to sourcemaps.

---

## 5. Diagrams, images and links

**Mermaid** is rendered in the browser, never in the extension host. ` ```mermaid ` (or ` ```mmd `) fences become `<pre class="mermaid">` in [markdownRenderer.ts](../../src/services/markdownRenderer.ts), and every target runs the same boot script from [utils/mermaid.ts](../../src/utils/mermaid.ts):

| Target | Loads mermaid via | Knows it finished by |
|---|---|---|
| Preview webview | `asWebviewUri` | nothing — it renders as you watch |
| Chrome PDF export | `page.addScriptTag({ path })` | `waitForFunction` on the ready flag |
| Browserless fallback | `asWebviewUri` | polls the ready flag before rasterising |

The 3.5 MB library is only injected when the document actually contains a diagram. A diagram that fails to parse keeps its source text and marks itself with `data-mermaid-error`; it never aborts the render, so one bad diagram cannot cost you the document.

**Images** resolve differently per target, which is why `renderMarkdown` takes a `resolveImage` hook rather than hardcoding one scheme:

- *Preview* → `webview.asWebviewUri`, with the document folder, workspace folders and the extension added to `localResourceRoots`.
- *Both PDF paths* → inlined as `data:` URIs. This is not an optimisation: Chrome refuses to load `file://` subresources into a page built with `setContent`, and the fallback webview may only read from the extension's own folder. Anything over 20 MB or of an unknown type falls back to a `file://` URL.

Images written as raw `<img>` HTML are rewritten too, since those bypass markdown-it's image rule.

**Links** in the preview are intercepted in the webview and posted to the extension host, which routes them: `http(s)`/`mailto` open externally, everything else resolves relative to the markdown file and opens through `vscode.open`. Fragments and query strings are stripped before touching the filesystem, and `#anchor` links are left alone so in-page scrolling still works.

---

## 6. PDF export in development

There are two export engines. Chrome is preferred because it produces a real vector PDF with selectable text; `src/services/webviewPdfExporter.ts` is the fallback for machines where Chrome cannot run, converting the page with html2pdf.js in a webview. That output is rasterised — no selectable text, and roughly 3× the file size (117 KB vs 36 KB on the sample document) — so it is only used when Chrome is unavailable, and the user is told why.

`src/services/pdfExporter.ts` uses `puppeteer-core`, which ships **no** browser. `launchChrome()` tries these in order and launches the first one that actually starts:

1. `PUPPETEER_EXECUTABLE_PATH`, if set and present — the escape hatch for offline machines and custom builds
2. The newest Chrome already in `PUPPETEER_CACHE_DIR` (default `~/.cache/puppeteer`), the cache shared with puppeteer itself
3. Chrome already in the legacy per-profile cache, `<globalStorageUri>/puppeteer/`
4. A system-installed Chrome, any release channel
5. Only if none of the above launches **and** the system can actually run Chrome: offer a one-time ~185 MB download, or the browserless fallback if the user declines

The download is offered only after `findMissingSystemLibraries()` confirms the machine has Chrome's required libraries (`libnspr4`, `libnss3`, `libnssutil3`, `libsmime3`, `libasound`), read from `ldconfig -p` plus `LD_LIBRARY_PATH`. Inferring this from a failed launch is not enough: on a machine with no Chrome at all there is no failure to learn from, so the user would spend the whole download on a browser that cannot start. WSL and container images are the usual case.

Two properties matter for development:

- **A candidate that exists but fails to launch is skipped, not fatal.** Missing system libraries, wrong architecture, a half-deleted install — each falls through to the next candidate.
- **The download target is deliberately outside `globalStorageUri`.** That path differs between VS Code stable, Insiders and the Extension Development Host, so caching there made each of them fetch its own ~700 MB copy. The shared cache means one download per machine, reused by the Dev Host.

So in a normal dev setup you usually get **no download at all** — the Dev Host reuses whatever Chrome is already on the machine.

### If a download breaks

An interrupted download leaves a build directory with no executable in it. Every later export then failed while unpacking:

```
All providers failed for chrome <version>:
 - DefaultProvider: end of central directory record signature not found
```

`downloadChrome()` now clears the partial directory before installing and retries once, and `cleanupLegacyBrowserCache()` prunes executable-less build directories from the old per-profile cache at activation. To clear it by hand:

```bash
rm -rf ~/.cache/puppeteer/chrome/<platform>-<version>
```

> **WSL note:** the system-Chrome lookup resolves to the Windows install (`/mnt/c/Program Files/Google/Chrome/Application/chrome.exe`). That binary cannot be driven from the Linux side, so `.exe` candidates are filtered out on non-Windows platforms.

The web build (`extension.web.ts`) has no puppeteer at all; it exports via the browser's own print pipeline.

---

## 7. Testing the web build

The `browser` entry point cannot be exercised with F5 — that runs the desktop host. To test it:

```bash
npx @vscode/test-web --extensionDevelopmentPath=. .
```

This opens vscode.dev-in-a-browser against the repo. Keep `npm run watch` running so `dist/extension.web.js` stays current.

---

## 8. Running tests

```bash
npm test   # runs pretest (compile + lint), then vscode-test
```

**Known gap:** `.vscode-test.mjs` looks for `out/test/**/*.test.js`, but no script compiles TypeScript into `out/` — `check-types` uses `--noEmit` and esbuild writes to `dist/`. As written, the test runner finds zero test files. Likewise `.vscode/tasks.json` references an `npm: watch-tests` task backed by a `watch-tests` script that does not exist in `package.json`. If you need the test suite, add a `tsc -p . --outDir out` compile step (or repoint `files` at a bundled test output) before relying on `npm test`.

---

## 9. Dependency hygiene

`npm audit` should report **0 vulnerabilities**. Two things keep it there, and both matter if you touch `package.json`:

**Never run `npm audit fix --force` on this repo.** It "fixes" the packaging and test tooling by *downgrading* them — `@vscode/vsce` → `vsce@1.25.1` and `@vscode/test-cli` → `0.0.11` — and jumps `mermaid` and `puppeteer-core` across major versions. Upgrade the direct dependency instead. Plain `npm audit fix` is safe; add `--before=<a week ago>` to skip releases too new to have been vetted.

**The `overrides` block is load-bearing:**

```json
"overrides": {
  "@puppeteer/browsers": "^3.2.0",
  "diff": "^8.0.4",
  "glob@>=10": "^14.0.9",
  "katex": "$katex",
  "minimatch@>=9": "^11.0.8",
  "serialize-javascript": "^7.1.3",
  "tar-fs": "^3.1.1",
  "ws": "^8.23.0"
}
```

- `diff` / `serialize-javascript` patch advisories inside mocha, which pins older majors.
- `glob` / `minimatch` patch the test and packaging tools. The version in the key matters: ESLint 8 needs its own `minimatch@3` and `glob@7`, and an unscoped override breaks it.
- `tar-fs` / `ws` patch the tree under `puppeteer-core`, which is deliberately held at **21.11.0**.
- `@puppeteer/browsers` patches the same tree, and is the one override that needs explaining.

### Install scripts

npm warns about every package that runs a script of its own on install until it is allowed or denied, and `allowScripts` in `package.json` records the answer. `esbuild` and `@vscode/vsce-sign` need theirs to set up their binaries; `core-js` only prints a request for donations. When a new package shows up in the warning, read its script, then run `npm install-scripts approve <pkg>` or `deny <pkg>`.

### Monthly updates

[`.github/dependabot.yml`](../../.github/dependabot.yml) opens pull requests once a month: one for runtime dependencies, one for tooling, and a separate one for each major version. GitHub reads the file from the default branch only. The packages it holds back are the ones pinned in this section, plus `@types/vscode`, which `vsce` refuses to package when it is newer than `engines.vscode`. Major versions of `typescript`, `eslint` and `@typescript-eslint/*` are held back too: they only work when they move together, so upgrade them by hand in one change.

`npm audit` and Dependabot see `node_modules`, not what is baked into the prebuilt files that `esbuild.js` copies to `media/vendor/`. `mermaid.min.js` 11.17.2 carries katex 0.16.47 for `$$` labels in diagrams, and `html2pdf.bundle.min.js` 0.14.0 carries DOMPurify 3.3.1, whatever the lockfile says. DOMPurify is only reached when html2pdf is given an HTML string, so always pass it an element, as both exporters do.

### Why @puppeteer/browsers is forced to 3.x

Every version of `extract-zip` carries [GHSA-jmr9-qjv8-65gv](https://github.com/advisories/GHSA-jmr9-qjv8-65gv) and no fixed release exists, so the only way out is a version of `@puppeteer/browsers` that no longer uses it. That is 3.x, which unpacks with `modern-tar` instead. The override is what reaches the second copy, the one `puppeteer-core@21.11.0` carries for its own launcher.

`@puppeteer/browsers@3` is **ESM-only**, and that is the whole reason it declares `node >= 22.12.0`: 22.12 is where `require()` of an ES module became possible. Nothing in it needs a Node 22 API. esbuild inlines the module at build time and the bundle stays CommonJS, so the extension host never requires it and the floor does not reach our users.

What it does reach is `tsc`, which under `"module": "Node16"` refused the import as a `require()` call it would emit — an emit this project never uses, because esbuild builds it. `tsconfig.json` therefore says `"module": "ES2022"` with `"moduleResolution": "Node"`, describing the bundler that actually consumes the code. The emitted bundle is byte-for-byte identical either way; only type-checking changes.

Upstream's own fix is `puppeteer-core@25`, which is not available here: see the pin below. Verify a change to any of this by exporting a PDF **and** by deleting `~/.cache/puppeteer` and letting the extension download Chrome again, since the download is the only path that unpacks an archive.

### Why the markdown-it plugins are there

Every runtime dependency ships to every user, so each one is here for a feature that would otherwise be hand-written:

| Package | Feature |
|---|---|
| `@vscode/markdown-it-katex` + `katex` | `$...$` and `$$...$$` maths, typeset at render time |
| `markdown-it-footnote` | `[^1]` references and the list at the foot of the page |
| `markdown-it-task-lists` | `- [x]` checkboxes |
| `markdown-it-mark`, `-sub`, `-sup` | `==highlight==`, `H~2~O`, `x^2^` |

Front matter, GitHub alerts and heading anchors are **not** plugins — they are ~40 lines each in [`markdownRenderer.ts`](../../src/services/markdownRenderer.ts), because each needed markup or slug rules of its own.

`katex` is overridden to the version in `dependencies` (`"katex": "$katex"`), because `@vscode/markdown-it-katex` and `mermaid` still ask for 0.16, which carries [GHSA-238p-pmpm-9mq7](https://github.com/advisories/GHSA-238p-pmpm-9mq7). Without the override there are two copies, and a stylesheet that does not match the renderer. 0.18 renamed katex's internal CSS classes, so style only `.katex` and `.katex-display`. The build step copies `katex.min.css` and the woff2 fonts into `media/vendor/katex/`; the ttf and woff copies are skipped deliberately, as they triple the size for browsers that will never ask for them.

### Why puppeteer-core is pinned to 21.x

Do not bump `puppeteer-core` to 22+ casually. From v22 the launcher switched from `--headless` to `--headless=new` and added `--enable-features=PdfOopif`. On v24 the Chrome renderer segfaults mid-export under WSL2 — verified 0/3 successful exports on v24 versus 3/3 on 21.11.0, same Chrome build, same launch args. v24 additionally drops `'networkidle0'` from the accepted `setContent` values (it remains valid for `goto`), so [`pdfExporter.ts`](../../src/services/pdfExporter.ts) would need editing too.

If you do upgrade, actually export a PDF and confirm the file is written — a type-check and a build both pass while the export is broken.

## 10. Packaging a local build

```bash
npm run package        # @vscode/vsce -> pretty-markdown-<version>.vsix
code --install-extension pretty-markdown-1.4.0.vsix
```

`vscode:prepublish` runs `package-build`, so the packaged bundle is always minified and sourcemap-free. `.vsix` files are gitignored.

Both webview-based exporters load their browser libraries from `media/vendor/`, which `esbuild.js` copies out of `node_modules` on every build (`html2pdf.bundle.min.js` and `mermaid.min.js`). That copy exists because `.vscodeignore` excludes `node_modules/**`: loading the library straight from `node_modules`, as the web build used to, works in the Extension Development Host but not from a packaged `.vsix`. `media/vendor/` is generated, so it is gitignored — run a build before packaging, which `vscode:prepublish` does for you.

Uninstall the local build before going back to a marketplace version, or the two will conflict on the same extension id (`mistx.pretty-markdown`).

---

## 11. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| F5 opens a window but no commands appear | `dist/` is missing or stale — check the watch task's terminal for `[watch] build finished` |
| New command not in the palette | `package.json` changed; restart the debug session rather than reloading |
| Preview renders but styling is wrong | Edit `src/utils/htmlGenerator.ts`; reload the Dev Host, then reopen the preview panel |
| PDF export hangs on "Downloading browser" | First-run Chrome download; needs network access to Google's storage host |
| Type errors that esbuild ignores | esbuild strips types without checking them — `npm run check-types` is what catches these |
| Stale `src/extension.js` / `src/*.js.map` | Leftover build artifacts checked into `src/`; they are not used by the esbuild pipeline and can be ignored |

---

## Related

- [`architecture.md`](architecture.md) — modules, the render pipeline, and where to add things
- [`vsc-extension-quickstart.md`](../../vsc-extension-quickstart.md) — the generator's original notes
- [VS Code Extension API](https://code.visualstudio.com/api)
- [Bundling extensions](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)
