# Prelude

Draw a screen, point instructions at its parts, and an agent builds the prototype beside your
drawing. Prelude is a plugin for Claude Code: it opens on the project you are in, or on one inside
it, and saves everything in a folder there.

## Install

Needs Claude Code, and Node 22.12 or later.

```
/plugin install prelude --marketplace ZiruiYin/prelude
```

To run it from a copy of this repository instead, without installing it:

```bash
claude --plugin-dir path/to/prelude
```

## Use

In a project, type:

```
/prelude:design
```

Your browser opens on the project's designs. The first time, this makes a `design` folder in the
project.

If you started Claude in a bigger directory, name the project you mean: `/prelude:design apps/web`
opens on `apps/web` and saves in `apps/web/design`. The directory has to exist. You can also just
tell Claude, as in "open Prelude on the web app". Claude is told to open Prelude only when you ask
for it.

**Closing the page stops Prelude**, even if its agent is still building. Nothing else stops it: not
ending the Claude session, and not closing the terminal. Everything up to then is saved, and opening
it again on the same project shows it where you left it.

1. **Draw.** Rectangles, ellipses, lines, arrows and text. Double-click a shape to type inside it.
   Text is literal: it appears in the prototype as written.
2. **Instruct.** With the Instruction tool, drag from the thing a note is about to where the note
   should sit, and type what the agent should know ("opens a file picker", "collapses to icons").
   A note placed on empty sheet is about the whole screen. Instructions never appear in the
   prototype as text.
3. **Build.** The drawing is saved as you draw. Build prototype freezes it as a numbered revision
   and hands it to the agent, which writes a small React app. The prototype reloads as files are
   written.
4. **Talk.** Ask for changes in the agent panel, or change the drawing and choose Update prototype:
   the agent is told what changed since the last revision.

When a prototype is right, tell Claude in your project to build the real version of it. It knows
where the design is and how to read it, if you opened Prelude in that session.

Keys: `V` select, `H` pan (or hold Space), `R` `O` `L` `A` `T` tools, `I` instruction, `Enter` to
edit the selected element's text, `Ctrl+Z` / `Ctrl+Shift+Z`, `Ctrl+D` duplicate, `[` `]` order,
arrow keys to nudge, `Alt` while dragging to leave the grid, `Ctrl`+wheel to zoom.

## What is saved

Each design is a folder in `design/`:

| Path | What it is |
|---|---|
| `project.json` | Name, last built revision, the agent conversation to continue |
| `draft.json` | The drawing as it is now |
| `revisions/r<N>/` | Each draft handed to the agent: `draft.json`, `snapshot.png` and `brief.md` |
| `prototype/` | The app the agent writes |
| `chat.jsonl` | The conversation with the agent |

## The agent on the page

It is Claude Code, run through the Claude Agent SDK with your own login, so every build and message
uses your account. It can read the design and the project around it, so a prototype can match an app
that already exists. If you opened Prelude on a project inside a bigger directory, it can read all of
the directory you started Claude in, for what the project shares with the rest. It can write only
inside `prototype/src`. It has no shell, and loads none of your Claude Code settings, so rules in
them about what Claude may read do not reach it.

It does not know what you said in your Claude session, and your session does not know what you said
to it. The design folder is what they share.

## Code

| Path | What it is |
|---|---|
| `skills/design/SKILL.md` | What `/prelude:design` runs, and what Claude is told about designs |
| `open.mjs` | Starts Prelude for a project, or finds it running, and opens the browser |
| `app/src/shared/` | The draft format, geometry, text layout, the brief, and what the page and server say to each other |
| `app/src/server/` | One Node server: the API, the event stream, the agent, and two Vite servers, one for the page and one for every prototype (kept apart so a prototype reloading never reloads the page). `lifetime.ts` is what stops it |
| `app/src/web/` | The page: `editor/` is the canvas, our own React and SVG editor |
| `app/test/` | `npm test` for the shared code; `npm run e2e` for all of it, in a made-up project and a real browser with a stand-in for Claude; `npm run e2e:build` for one real build, which uses your account |

`npm run typecheck` checks the types. `PRELUDE_DEV=1` makes the page follow changes to its code, and
`PRELUDE_NO_BROWSER=1` makes `open.mjs` print the address without opening a browser.

Claude Code installs the packages when it installs the plugin, and allows 60 seconds for it. If that
was not enough, `open.mjs` installs them the first time. After changing a package, run
`npm run lock`: it also takes the Agent SDK's own copies of Claude, 340 MB each, out of the list,
because Prelude runs the Claude it was opened from. Raise `version` in `.claude-plugin/plugin.json`
with every release, or people who have Prelude are not given the new one.
