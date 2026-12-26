# Prelude

I’d often get halfway through describing a user interface to Claude and think, I could’ve drawn this by now. Prelude is a Claude plugin that lets users sketch a screen, attach instructions to individual parts of it, and have Claude build a React prototype from the drawing.

## Install

Needs Claude Code, and Node 22.12 or later.

Prelude has only been tested on Windows. Mac and Linux are not tested yet.

```
/plugin install prelude --marketplace ZiruiYin/prelude
```

## Use

| Command | What it does |
|---|---|
| `/prelude:design` | Opens Prelude in your browser, on the project you are in |
| `/prelude:design apps/web` | Opens it on a project inside that one |

You can also ask Claude to open Prelude. Closing the page stops it, and the same command opens it again where you left it.

| Key | What it does |
|---|---|
| `V` | Select |
| `H`, or hold `Space` | Pan |
| `R` `O` `L` `A` `T` | Rectangle, ellipse, line, arrow, text |
| `I` | Instruction: drag from the part it is about |
| `Enter` | Edit the selected element's text |
| `Ctrl+Z` / `Ctrl+Shift+Z` | Undo / redo |
| `Ctrl+C` / `Ctrl+V` / `Ctrl+D` | Copy / paste / duplicate |
| `Delete` | Delete |
| `[` / `]` | Send to back / bring to front |
| Arrow keys | Nudge, or further with `Shift` |
| `Alt` while dragging | Ignore the grid |
| `Ctrl`+wheel | Zoom |

On a Mac, `Cmd` works in place of `Ctrl`.

## What is saved

Everything is in the project's `design` folder, with a folder for each design:

| Path | What it is |
|---|---|
| `project.json` | The design's name and last built revision |
| `draft.json` | The drawing as it is now |
| `revisions/r<N>/` | The drawing as it was for each build |
| `prototype/` | The React prototype |
| `chat.jsonl` | The conversation with Claude on the page |
