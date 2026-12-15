# Search

| | |
|---|---|
| **status** | ✅ complete |
| **updated** | 2026-12-03 |

> Finds features by name, `gml:identifier` or `gml:id`, and vocabulary terms by label.

---

## Behaviour

| Aspect | Behaviour |
|--------|-----------|
| Input | Case-insensitive substring, from two characters |
| Features | All six types; names that start with the text first, then alphabetical; up to 60 shown |
| Terms | Terms the data uses (and all ICS units), matched on any label including the 12 ICS languages; sorted by how many features use them, including narrower terms |
| Result click | A feature opens and the map moves to it; a term opens in the vocabulary browser |
| State | The text is kept when switching panes |

## Files

| File | Role |
|------|------|
| `ui/src/app/search-panel.ts` | The pane |
