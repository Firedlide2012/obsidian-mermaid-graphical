# Table to Mermaid Graph

Convert Markdown relationship tables into native Obsidian Mermaid graph blocks.

## Table model

Each row becomes one edge:

```text
Source -- Relationship --> Target
```

Minimum valid table:

```markdown
| Source | Target | Relationship |
|---|---|---|
| Emotet | TrickBot | Drops |
| TrickBot | Ryuk | Deploys |
| example.com | 1.2.3.4 | Resolves To |
```

Optional columns:

| Column | Purpose |
|---|---|
| Class / Group | Applies a Mermaid class to both nodes in the row |
| Source Class | Applies a class to the source node only |
| Target Class | Applies a class to the target node only |
| Direction / Arrow | Overrides the Mermaid arrow for that row, for example `-->`, `---`, `-.->`, `==>` |

## Relationship semantics

The plugin settings include a JSON editor for relationship semantics. These map relationship labels to default arrows, edge styles, and node classes.

Example:

```json
[
  {
    "match": "Drops",
    "arrow": "-->",
    "edgeStyle": "stroke:#c62828,stroke-width:2px",
    "sourceClass": "malware",
    "targetClass": "malware"
  },
  {
    "match": "Resolves To",
    "arrow": "-->",
    "edgeStyle": "stroke:#00838f,stroke-width:2px",
    "sourceClass": "domain",
    "targetClass": "ip"
  }
]
```

Matching is exact and case-insensitive. Explicit table columns override semantic defaults.

## Use

1. Open the Table to Mermaid view from the ribbon or command palette.
2. Pick a table from the active note, or paste one manually.
3. Choose direction and node shape.
4. Insert the Mermaid block into the current note, or create a new graph note.

## Commands

- Open Table to Mermaid view
- Convert selected Markdown table to Mermaid

## Open-source project files

This repository includes:

- `LICENSE` — MIT license
- `CONTRIBUTING.md` — contribution guide
- `CODE_OF_CONDUCT.md` — participation expectations
- `CHANGELOG.md` — release history
- `.github/workflows/build.yml` — build and artifact workflow
- `.github/workflows/release.yml` — tag-based GitHub Release workflow
- `docs/table-schema.md` — table modelling reference
- `examples/threat-relationships.md` — sample table

## License

This project is licensed under the MIT License. See `LICENSE` for details.
