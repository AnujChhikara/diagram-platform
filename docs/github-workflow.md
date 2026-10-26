# GitHub diagram workflow

This example commits static SVGs generated from `docs/examples/github/architecture.dg`.

Regenerate (write mode, explicit):
```bash
node scripts/check-github-diagrams.mjs --write
```

Check (read-only, no mutation):
```bash
node scripts/check-github-diagrams.mjs
```

Light/dark GitHub README preset exports:
```bash
node apps/cli/src/main.ts export docs/examples/github/architecture.dg --preset github-readme-light --format svg -o docs/examples/github/architecture.svg
node apps/cli/src/main.ts export docs/examples/github/architecture.dg --preset github-readme-dark --format svg -o docs/examples/github/architecture-dark.svg
```

Limitations: committed static SVGs are refreshed through CI/manual regeneration. They are not live iframes and are not remote MCP sync. No OAuth, secrets, or auto-push is used.

Primary sources:
- https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax
- https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax