# Threat relationships example

| Source | Target | Relationship | Shape | Class |
|---|---|---|---|---|
| Emotet | TrickBot | Drops | circle | malware |
| TrickBot | Ryuk | Deploys | circle | malware |
| Emotet | 185.45.12.20 | C2 | rectangle | infrastructure |
| Emotet | example.com | Contacts | rectangle | infrastructure |
| FIN12 | Ryuk | Operates | circle | actor |
| Ryuk | Finance Department | Targets | stadium | victim |
