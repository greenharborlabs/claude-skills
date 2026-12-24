---
name: greenharbor-feature-dashboard
description: Build a read-only, offline HTML dashboard for one feature from its Spec Kit tasks and spec and its Keel record. Use when the user asks to see, visualise or share a feature's plan, progress, blockers or review history. Not for explaining how a project works (use greenharbor-project-guide).
allowed-tools:
  - Read
  - Grep
  - Glob
  - Bash
---

# Feature dashboard

Answers: what is done, what is waiting, and what has evidence? The Markdown stays the source of truth. The HTML is a throwaway snapshot.

## Build it

1. Find the files for the feature the user named. If more than one feature could match, ask which.
   - Task list: `specs/<feature>/tasks.md`
   - Spec: `specs/<feature>/spec.md`
   - Keel record: `keel/<date>-<slug>.md`
2. Pick an output path that Git ignores (`git check-ignore <path>`), such as `out/` or `reports/`. If there is none, write outside the repository. Don't edit `.gitignore` or commit the file unless asked.
3. Run the script that sits beside this file. Pass at least one source, and leave out any that don't exist:

```sh
node <this-skill>/assets/build-dashboard.mjs --repo . \
  --tasks specs/<feature>/tasks.md --spec specs/<feature>/spec.md \
  --record keel/<record>.md --out <ignored-path>/feature-dashboard.html
```

4. Tell the user the file path, the commit, the task count, and every `conflict` and `gap` line the script printed.

To refresh, run the same command again. It uses no model calls.

## Rules

- Never edit the HTML by hand. If a fact is wrong, tell the user which Markdown line is wrong. Change it only if they ask.
- Don't fill gaps. "Unknown" is a correct answer when no source records something.
- A checked task means someone marked it done. Don't describe it as verified.
- A review pass covers only the scope and revision that review named.
- If the script refuses because of a possible secret, stop and show the user which kind it found. Don't work around it.
- Don't publish or upload the file unless asked.

## How requirements get a recorded pass

A requirement counts only when a task or Keel check line names its ID and carries a result, for example ``- [x] T031 FR-012 replay check `pass` ``. Every line naming that ID must be checked and `pass`. Suggest this format if the user wants the measure, but don't add it for them.
