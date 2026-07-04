# Table schema

Each row models one directed relationship:

```text
Source --Relationship--> Target
```

## Required columns

| Column | Purpose |
|---|---|
| Source | Start node |
| Target | End node |
| Relationship | Edge label |

## Optional columns

| Column | Purpose |
|---|---|
| Class | Mermaid class/category for styling |
| Shape | Mermaid node shape hint |
| Weight | Relationship strength or importance |
| Notes | Extra metadata for future use |

## Minimal example

```markdown
| Source | Target | Relationship |
|---|---|---|
| Emotet | TrickBot | Drops |
| TrickBot | Ryuk | Deploys |
```

## Cyber example

```markdown
| Source | Target | Relationship | Class | Shape |
|---|---|---|---|---|
| FIN12 | Ryuk | Operates | actor | circle |
| Ryuk | Domain Controller | Encrypts | malware | rectangle |
| Ryuk | 185.17.23.44 | C2 | infrastructure | diamond |
```
