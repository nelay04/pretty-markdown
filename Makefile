# Shortcuts for the everyday commands. `make` on its own lists them.
# The reasoning behind each lives in docs/core/local-development.md.

VERSION = $(shell node -p "require('./package.json').version")
VSIX = vsix/pretty-markdown-$(VERSION).vsix

# The file `make run` opens: make run MD=README.md
MD ?= docs/devdocs/resources/markdown-everything.md

.DEFAULT_GOAL := help
.PHONY: help setup run watch web check fix build package install uninstall clean

help: ## List these commands
	@awk -F ':.*## ' '/^[a-z]+:.*## / { printf "  make %-10s %s\n", $$1, $$2 }' $(MAKEFILE_LIST)

node_modules: package.json package-lock.json
	npm install
	@touch node_modules

setup: node_modules ## Install dependencies and the git hook

# In a WSL terminal inside VS Code, `code` only talks to the window it belongs
# to and drops --extensionDevelopmentPath. The Windows launcher honours it.
run: node_modules ## Build, then open a test window with the extension loaded
	node esbuild.js
	@launcher=code; \
	if [ -n "$$WSL_DISTRO_NAME" ]; then \
		for candidate in /mnt/c/Users/*/AppData/Local/Programs/"Microsoft VS Code"/bin/code \
			"/mnt/c/Program Files/Microsoft VS Code/bin/code"; do \
			if [ -f "$$candidate" ]; then launcher="$$candidate"; break; fi; \
		done; \
	fi; \
	if ! command -v "$$launcher" >/dev/null; then \
		echo "VS Code's 'code' command was not found. Open this folder in VS Code and press F5 instead."; \
		exit 1; \
	fi; \
	"$$launcher" --new-window --extensionDevelopmentPath="$(CURDIR)" "$(abspath $(MD))" && \
	echo "Opening $(MD). If a test window was already open, VS Code reloads it with its old tabs: close it and run this again."

watch: node_modules ## Rebuild on every save; reload the test window to see it
	npm run watch

web: node_modules ## Build, then try the web version in a browser
	node esbuild.js
	npx @vscode/test-web --extensionDevelopmentPath=. .

check: node_modules ## Type-check and lint
	npm run compile

fix: node_modules ## Fix what the linter can fix by itself
	npm run fix

build: node_modules ## Production bundle into dist/
	npm run package-build

package: check ## Build the .vsix into vsix/
	@mkdir -p vsix
	npx vsce package --out $(VSIX)

install: package ## Package it and install it into your own VS Code
	code --install-extension $(VSIX) --force
	@echo "Run 'Developer: Reload Window' in VS Code to load it."

uninstall: ## Remove the installed extension
	code --uninstall-extension mistx.pretty-markdown

clean: ## Delete generated output (dist, out, media/vendor)
	rm -rf dist out media/vendor
