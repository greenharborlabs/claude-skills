---
name: greenharbor-project-guide
description: Create, update or check an interactive, offline HTML guide that explains how a project works, for both newcomers and engineers. Each area gets a short plain summary, a technical layer below it, and diagrams checked against the code (system overview, flow, sequence, state, database ER, class). Use when the user asks for a user guide, project walkthrough, architecture or database diagrams of a codebase, or a visual explainer. Not for plan or progress tracking (use greenharbor-feature-dashboard).
---

# Project guide

Answers: what does this do, how does it work, and why is it built this way? You write the content as JSON. The script checks each citation and diagram against the code at `HEAD`, then renders the page.

## The two layers

Every area and feature gets both. The build fails if one is missing.

1. **The short version**, always visible: what it does, how it works in a few bullets, why, and usually one simple diagram. Someone new to the project should follow it without opening anything.
2. **Go deeper**, collapsed: titled sections on the mechanisms that matter, such as order of calls, locking, states, stored data and failure handling, each with the diagram that shows it best.

The page opens with an `overview`: a few sentences and one diagram of the whole system.

## Create

1. List the areas and features from the code: entry points, packages, commands, routes, scheduled jobs and tables. Unless the user limits the scope, cover all of them. Put anything left out in `gaps`.
2. Read the code before the docs. Trust sources in this order: observed runs, then code and tests, then design docs. When they disagree, describe what the code does and record the disagreement in `gaps`.
3. Choose the diagrams for each area (see below).
4. Pick a folder that Git ignores, such as `reports/guide/`. Write `guide.json` there using the format below.
5. Build it with the script beside this file:

```sh
node <this-skill>/assets/build-guide.mjs --repo . --content reports/guide/guide.json --out reports/guide/<project>-guide.html
```

6. Fix each reported problem by rereading the code, never by loosening the claim's source until it passes.
7. Look at every diagram in a browser, and step through each walkthrough. The build proves that names exist. Only you can see whether an arrow points the right way or a picture is confusing.
8. Tell the user the path, the commit, what is not covered, and any disagreements you found.

## Update or check

Run the script without `--out` to check only. Each failure names a claim, column, class member or link whose code has moved or gone. Then review `git log <old-sha>..HEAD --stat` for changes the check can't see: a cited line can survive while the behaviour around it changes.

## Choosing diagrams

| The question | `type` | Usually in |
|---|---|---|
| What are the parts, and what flows between them? | `flow` | overview |
| What happens, and where does it branch? | `flow` | short version |
| Who calls whom, in what order, and what is locked or repeated? | `sequence` | go deeper |
| What states can this be in, and what moves it on? | `state` | go deeper |
| What is stored, and how is it linked? | `er` | go deeper |
| Which classes share the work? | `class` | go deeper |

- Draw one when it shows something that words don't. Consider `er` for every area that owns tables, `sequence` for every operation that crosses three or more parts, and `state` for every stored status column.
- One idea for each diagram, with about 4 to 9 boxes. The limit is 14. Split a big schema by area, and show only the columns that explain the design.
- `caption` tells the reader what to notice, not what the diagram is.
- In the short version, label boxes in plain words. In the deeper layer, use the real names.
- If an area needs none, set `"noDiagram"` to the reason.

## Content format

```json
{
  "title": "…", "summary": "…",
  "overview": { "text": "…", "diagrams": [], "deeper": [] },
  "topics": [{ "id": "a-z-0-9", "title": "…", "status": "tested", "what": "…", "how": ["…"], "why": "…",
    "diagrams": [],
    "deeper": [{ "title": "…", "text": "…", "points": ["…"], "diagrams": [], "sources": [] }],
    "details": ["Loose facts that need no section"],
    "sources": [{ "path": "module/src/Foo.java", "find": "exact text from the file" }] }],
  "scenarios": [{ "id": "…", "title": "…", "status": "implemented", "intro": "…", "observed": false, "sources": [],
    "actors": ["Caller", "Service"],
    "steps": [{ "from": "Caller", "to": "Service", "label": "48 characters or fewer", "text": "…", "changes": "…", "result": "…", "sources": [] }] }],
  "modules": [{ "id": "core", "label": "core", "short": "Few words", "what": "…", "uses": ["api"], "sources": [], "diagrams": [], "deeper": [] }],
  "troubleshooting": [{ "symptom": "…", "cause": "…", "fix": "…", "sources": [] }],
  "glossary": [{ "term": "…", "meaning": "…" }],
  "gaps": ["What is not covered, or where sources disagree"]
}
```

- `status` is `tested` (cites a test that covers it), `implemented` (cites code), `planned` or `unknown`. The last two don't need `deeper` or a diagram.
- `find` must match the file exactly, on one line. Choose the line that proves the claim, not just a class name.
- Mark a step or flow box `"outside": true` when it is outside this code, such as a payment made in someone's wallet.
- Set `observed` to true only when the walkthrough comes from a recorded run.
- Text supports `code` and **bold** only.

### Diagrams

Every diagram has `type`, `title` and `caption`. The layout is automatic. Add `"direction": "right"` or `"down"` only if the automatic choice reads badly.

```json
{ "type": "flow", "nodes": [{ "id": "a", "label": "…", "sub": "small print", "kind": "decision", "tone": "good", "text": "…", "sources": [] }],
  "edges": [{ "from": "a", "to": "b", "label": "yes", "dashed": false }] }

{ "type": "state", "nodes": [{ "id": "s0", "kind": "start" }, { "id": "OPEN", "label": "OPEN", "sources": [] }], "edges": [{ "from": "s0", "to": "OPEN" }] }

{ "type": "er", "nodes": [{ "id": "orders", "label": "orders", "note": "and audit columns", "sources": [],
    "columns": [{ "key": "PK", "name": "id", "type": "uuid" }] }],
  "edges": [{ "from": "customer", "to": "orders", "ends": ["1", "*"], "label": "places", "logical": false }] }

{ "type": "class", "nodes": [{ "id": "Foo", "label": "Foo", "stereotype": "service", "fields": ["bar"], "methods": ["run(id) : Result"], "sources": [] }],
  "edges": [{ "from": "Foo", "to": "Bar", "kind": "uses" }] }

{ "type": "sequence", "actors": ["A", "B"], "steps": [{ "from": "A", "to": "B", "label": "…", "sources": [] }, { "from": "B", "to": "A", "label": "…", "reply": true }],
  "frames": [{ "label": "for each item", "from": 1, "to": 2 }] }
```

- `kind` in a flow is `step` (default), `decision`, `store`, `actor` or `end`. `tone` is `good` or `bad`.
- `ends` in an ER link gives how many at the `from` and `to` end: `1`, `0..1`, `*` or `1..*`. Read it from the constraints: a nullable foreign key gives `0..1`, a unique one gives `0..1` at the child.
- `kind` in a class link is `uses`, `has`, `extends` or `implements`.
- The build checks that every ER column is in that table's own SQL (or in the cited entity file), that a foreign key joins linked tables, that every class member is in its file, and that a class mentions each class it points to. Mark a link that the database doesn't enforce `"logical": true`.
- The build can't check the direction of flow arrows, the order of sequence steps, or cardinality. Confirm those by reading.

## Writing

- Write `what`, `how`, `why` and the captions for someone new to the project. Explain each term on first use or in the glossary. Put class names and edge cases in `deeper`.
- In `deeper`, explain the mechanism and the reason for it. Don't restate the summary with class names added.
- Use placeholders such as `<preimage>` or `<tenant-id>`. Never include real credentials, customer data or raw logs. If the script reports a possible secret, stop and tell the user.
- Don't commit or publish the guide unless asked.
