# Contributing

Thanks for helping improve Table to Mermaid Graph.

## Local development

```bash
npm install
npm run dev
```

Copy or symlink the project folder into your Obsidian test vault under:

```text
.obsidian/plugins/obsidian-table-to-mermaid-graph
```

Then enable the plugin in Obsidian's Community Plugins settings.

## Pull requests

Please keep pull requests focused and include:

- a clear description of the change
- before/after behaviour where useful
- updates to docs or examples when the table format changes
- confirmation that `npm run build` passes

## Coding style

- TypeScript first
- avoid external rendering libraries
- keep Mermaid output readable
- prefer small parser/layout/helper functions over large UI methods
- preserve backwards compatibility with simple `Source | Target | Relationship` tables
