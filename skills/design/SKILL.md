---
name: design
description: Open Prelude, a page in the browser where the person draws a screen and an agent there builds the prototype. Use only when they ask for Prelude, not for design work in general. To open it on one project inside a bigger root, pass that project's directory as the only argument, from the root or in full, such as apps/web. Pass the project itself, not the design folder in it. With no argument it opens on the root.
argument-hint: "[project directory, if not this one]"
allowed-tools: Bash(node "${CLAUDE_PLUGIN_ROOT}/open.mjs" *)
---

The person asked for Prelude, a drawing page for a project. This command opened it:

```!
node "${CLAUDE_PLUGIN_ROOT}/open.mjs" "${CLAUDE_PROJECT_DIR}" "$ARGUMENTS"
```

If it says there is no such directory, find the one they meant and open Prelude on it with the command below, in place of DIRECTORY. If more than one fits, ask which. Never make the directory yourself.

`node "${CLAUDE_PLUGIN_ROOT}/open.mjs" "${CLAUDE_PROJECT_DIR}" "DIRECTORY"`

Tell them, in a sentence or two, the address and the designs folder. If it did not open, say why in plain words and what would fix it. Then stop: they draw in the browser, and an agent on that page builds the prototypes. Do not draw or build anything yourself, and do not wait for them.

Prelude stops by itself when its page is closed, even if its agent is still building. Everything up to then is saved. Opening it again on the same directory shows it where they left it.

## What is in the designs folder

It is the `design` folder of the project Prelude was opened on.

Use this if they later ask you about a design or a prototype. Each design has its own folder:

| Path | What it is |
|---|---|
| `project.json` | The design's name and its last built revision |
| `draft.json` | The drawing as it is now |
| `revisions/r<N>/` | What the agent was given for each build: `brief.md` (the drawing in words, with the person's instructions), `snapshot.png` (its picture) and `draft.json` |
| `prototype/src/` | The prototype, a small React and TypeScript app that starts at `App.tsx` |
| `chat.jsonl` | The conversation with the agent on the page |

- To learn what a design should do, read the `brief.md` of the last revision and look at its `snapshot.png`, then read `prototype/src`.
- When they ask for the real version of a prototype, build it in the project's own code, in the project's own way. The prototype shows the look and the behaviour. Its data is made up, and it is not code to import.
- Do not change files in the designs folder unless they ask you to. Prelude may have them open.
