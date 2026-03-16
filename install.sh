#!/bin/bash
SRC="$(dirname "$0")/clojure-paren-repair-hook.ts"
if [ -n "$1" ]; then
  mkdir -p "$1/.opencode/plugins"
  cp "$SRC" "$1/.opencode/plugins/clojure-paren-repair-hook.ts"
  echo "Installed to $1/.opencode/plugins/"
else
  mkdir -p ~/.config/opencode/plugins
  cp "$SRC" ~/.config/opencode/plugins/clojure-paren-repair-hook.ts
  echo "Installed to ~/.config/opencode/plugins/"
fi
echo "Ensure clj-paren-repair-claude-hook is installed via —> bbin install https://github.com/bhauman/clojure-mcp-light.git"
