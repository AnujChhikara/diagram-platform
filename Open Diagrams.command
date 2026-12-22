#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$HOME/.volta/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v node >/dev/null || [[ ! -x apps/web/node_modules/.bin/vite || ! -f apps/web/dist/index.html ]]; then
  echo 'Install Node.js 24 and pnpm 11, then run pnpm install and pnpm build from this folder.'
  exit 1
fi
echo 'Opening Diagrams locally. Keep this window open while editing. Press Control-C to stop.'
cd apps/web
exec node_modules/.bin/vite preview --host 127.0.0.1 --port 4173 --strictPort --open
