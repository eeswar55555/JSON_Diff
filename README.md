# JSON Diff

**A simple tool for comparing two JSON files side by side, and it understands JSON.**

Tools like WinMerge compare JSON as plain text. That causes two annoying problems:

1. If the items in a list are in a different order, the tool reports a difference, even though
   the data is exactly the same.
2. You can't tell it to ignore noisy fields such as `height`, `width`, `x` and `y`.

JSON Diff fixes both. It reads the JSON, understands its structure, and only shows you the
differences that actually matter.

---

## What it can do

| Feature | What it means for you |
|---|---|
| **Ignores list order** | `[1, 2, 3]` and `[3, 1, 2]` count as the same. This works at any depth. You can turn it off if order matters. |
| **Ignored fields** | Give it a list of field names (for example `height`, `width`, `x`, `y`). They are skipped everywhere in the file. |
| **Highlighted differences** | Green is only on the right. Red is only on the left. Amber is a changed value, and the value itself is marked. Violet is a changed type (for example text vs number). The side that is missing content shows hatched filler rows. |
| **Jump between differences** | Use the arrow buttons, the keyboard, or Alt + mouse wheel. The status bar shows the JSON path of the selected difference (click it to copy). |
| **Copy a difference across** | Copy one difference from left to right (or right to left) to merge the two files. |
| **Overview ruler** | The column between the panes is a map of every difference and the scrollbar for both panes. Drag it, click it, or scroll over it. |
| **Light and dark theme** | Follows Windows by default. The button at the top right switches between system, light and dark. |
| **Works offline** | Nothing is uploaded and there is no server. Your JSON stays on your computer. |

---

## What you need

- **Windows 10 or 11**
- **Microsoft Edge** (already installed on Windows). If Edge is missing, the app opens in your
  default browser instead.

That's all. You do **not** need to install Node.js, Python or anything else just to *use* the
app.

---

## How to run it

1. Get the project folder onto your computer (see [Getting the code](#getting-the-code) below).
2. Open the folder and **double-click `JSON Diff.exe`** (or `JSON Diff.cmd`, which does the same).
3. A window titled "JSON Diff" opens. You're ready to go.

It is an ordinary window: close it with the **X** and the app is gone. Nothing keeps running in
the background and there is no tray icon.

> If `JSON Diff.exe` is missing, run `powershell -ExecutionPolicy Bypass -File scriptsuild-launcher.ps1`
> once. It builds it with the compiler that comes with Windows.

> **Tip:** Windows may show a "Windows protected your PC" warning the first time you run a
> `.cmd` file you downloaded. Click **More info**, then **Run anyway**. The script only opens
> the app. You can open `JSON Diff.cmd` in Notepad to check.

---

## How to use it

1. **Load your JSON.** For each side, do one of these:
   - paste JSON into the pane,
   - click **Open** in the pane's header (or press **Ctrl + O**) and choose a `.json` file, or
   - drag a `.json` file onto a pane.
2. Click **Compare** (or press **F5** or **Ctrl + Enter**). Opening a file compares straight
   away when the other pane already has content.
3. **Read the colours:**
   - 🟩 **Green**: exists only on the right
   - 🟥 **Red**: exists only on the left
   - 🟨 **Amber**: same place, different value
   - 🟪 **Violet**: same place, different type
   - 🟦 **Thin blue bar**: an array item that changed position relative to the others (not
     counted as a difference). Items that only shifted because something was inserted before
     them are not marked.
4. **Move between differences** with the up and down arrow buttons. You can also use
   **Alt + ↑ / Alt + ↓**, hold **Alt** and scroll the mouse wheel over either pane, or
   double-click a mark on the overview ruler.
5. **Merge (optional).** With a difference selected, click **Copy to Right →** or
   **← Copy to Left** (or press **Alt + →** / **Alt + ←**) to make that one spot match the other
   side.

### Pane header buttons

| Button | What it does |
|---|---|
| **Open** | Loads a file into that pane. The file name is shown in the header. |
| **{ }** | Pretty-prints that pane (keeps key order and exact numbers). |
| **×** | Clears that pane. |
| **⇄** (between the panes) | Swaps left and right. |

Folding a block (the small arrows next to the line numbers) folds the same rows in both panes,
so the two sides stay aligned.

### Toolbar options

| Option | What it does |
|---|---|
| **Ignore array order** | On by default. Untick it for a strict, position-by-position comparison. |
| **Sync scroll** | Scrolls both panes together. |
| **Show moved** | Marks items that only changed position, in faint blue. |
| **Ignored fields** | Opens a panel where you add or remove the field names to skip everywhere. It starts with `height`, `width`, `x`, `y`. You can add several at once, separated by commas. |

Changing an option or the ignored fields re-runs the comparison right away, unless you have
edited a pane since the last comparison.

### Good to know

- **Compare runs only when you click it**, not on every keystroke, as in WinMerge's Refresh.
  If you edit a pane after comparing, the counter dims to tell you the result is out of date.
  Click **Compare** again to refresh it.
- **Your settings are remembered.** Ignored fields and the checkboxes are saved in the app
  window's local storage on your computer.
- **Invalid JSON** is not compared. The pane's header shows the error, and the cursor jumps to
  it. Click the error to jump there again. Fix it and click **Compare** again.
- **F5 never reloads the window.** It runs Compare, so you can't lose both panes by accident.

---

## Open files straight from Explorer

Double-click **`Install JSON Diff.cmd`** once. It needs no admin rights and adds:

| Where | What it does |
|---|---|
| **Start Menu** | Type "JSON Diff" to open the app. You can pin it to the taskbar from there. |
| **Right-click a `.json` file > Open with JSON Diff** | Opens that file in the left pane. |
| **Select two files > right-click > Send to > JSON Diff** | Opens both and compares them straight away. (On Windows 11, choose *Show more options* first.) |
| **Open with > Choose another app** | Lists JSON Diff with its icon. Pick it and tick *Always* if you want a double-click on `.json` to open it here. |

To undo all of this, double-click `Uninstall JSON Diff.cmd`. You can also run the exe from a
command line: `"JSON Diff.exe" left.json right.json`.

The icon is generated by `scripts/make-icon.ps1` into `assets/app.ico`. To use your own, replace that
file and run `scriptsuild-launcher.ps1` again.

---

## Getting the code

If you were given this project as a Git repository:

```
git clone <repository-url>
cd "JSON Diff"
```

Or, if you were given a zip file, unzip it anywhere and open the folder.

---

## For developers: changing the code

You only need this section if you want to **edit the app**. Everyday users can skip it.

The app you run is three static files in `src/`: `index.html`, `styles.css` and `bundle.js`.
`bundle.js` is **generated**. Don't edit it by hand. Edit the files in `app-src/`, then rebuild.

**One-time setup** (needs [Node.js](https://nodejs.org) 18 or newer):

```
npm install
```

**Rebuild after changing anything in `app-src/`:**

```
npm run build        # development build (includes source maps)
npm run build:prod   # smaller, minified build - use this one before committing
npm run watch        # rebuilds automatically each time you save
```

Then re-open the app (or press **Ctrl + R** in its window) to see your change.

**Tests:**

```
npm test             # unit tests for the parser, hashing, diff engine and merge (node:test)
npm run test:ui      # drives the real app in Microsoft Edge at 100/125/150% display scaling
```

`test:ui` uses `playwright-core` with the Edge that is already installed, so it downloads no
browser. It checks the things that have broken before: the overview ruler tracking the pointer
at any display scaling, dropped files, F5, fold sync and console errors.

### Project layout

```
JSON Diff.exe              The launcher: opens the app (and any files you pass it) in an Edge app window
JSON Diff.cmd              Same thing as a batch file; falls back to launch-json-diff.ps1 without the exe
Install JSON Diff.cmd      Adds Start Menu, Send to and right-click entries (Uninstall ... removes them)
launcher/JsonDiff.cs       Source of the exe (built by scripts/build-launcher.ps1, no SDK needed)
assets/app.ico             App icon (src/favicon.png is the same image for the window)
scripts/                   build-launcher, install, make-icon, smoke.mjs (UI test)
launch-json-diff.ps1       Fallback launcher that opens the app with no files
package.json               Build scripts and dependency list

app-src/                   Source code you edit
  main.js                    Wires together the editors, toolbar and Compare button
  parser.js                  Reads JSON while keeping key order
  printer.js                 Pretty-prints JSON and maps each value to its line numbers
  hash.js                    Fingerprints values so matching items can be found in any order
  diff-engine.js             The comparison algorithm
  merge.js                   Copy-left / copy-right logic
  json-path.js               Formats the JSON path shown in the status bar
  editor-setup.js            Editor panes and keyboard shortcuts
  diff-decorations.js        Colours the differences
  diff-nav.js                Prev / Next / jump-to-difference
  overview-strip.js          The overview ruler: diff map and scrollbar between the panes
  ignore-list.js             "Ignored Fields" panel
  settings-store.js          Saves your settings

tests/                     Unit tests (npm test)
scripts/smoke.mjs          Browser smoke test (npm run test:ui)

src/                       The app that actually runs
  index.html, styles.css
  bundle.js                  Generated by `npm run build:prod`. Committed so users need no Node.js
```

### How the comparison works

1. Both sides are parsed into a tree. Object keys are compared by name, so key order never
   matters.
2. Fields on the ignore list are dropped everywhere in the tree.
3. Array items are matched by content, using a structural fingerprint. This makes pure
   reordering, and even duplicates, match automatically at any depth.
4. Items that remain after exact matching are paired on a best-effort basis, by a shared
   `id` or `name` field, or by similarity, so a *changed* item shows as "modified" rather than
   "one removed and one added".
5. An item is marked "moved" only if its order relative to the other items changed (the items
   outside the longest run that kept their order), not merely because its index shifted.
6. With **Ignore array order** off, arrays are compared in order: a shared prefix and suffix
   are skipped, the changed middle is diffed (LCS), and an item edited in place shows as
   modified rather than removed plus added.

### Design notes (read before changing the build)

- The app is opened from a `file://` address, not a web server. Browsers treat these pages
  as an opaque origin and silently block ES modules and Web Workers there.
- For that reason, the code is bundled as a single **classic script** (`--format=iife`, loaded
  with a plain `<script>` tag, never `type="module"`).
- It also explains why the editors use **CodeMirror 6**, which needs no Web Worker, rather
  than Monaco, which does.

### Ideas not built yet

- Comparing numbers with a tolerance (so `1.0` and `1.0000001` can match)
- Exporting the diff as a report
- Remembering recently opened files
- Ignore rules for a specific path (for example only `items[*].x`) instead of a field name

---

## Troubleshooting

| Problem | Try this |
|---|---|
| Nothing happens when I double-click `JSON Diff.cmd` | Make sure the folder is fully unzipped, then try again. Check that `src\index.html` exists. |
| The window opens but the panes are blank | `src\bundle.js` is missing or broken. Re-download the project, or run `npm run build:prod`. |
| "Windows protected your PC" | Click **More info**, then **Run anyway**. |
| `npm` is not recognised | Install Node.js, then open a **new** terminal. You only need it for the developer steps. |
| Differences show that I expected to be ignored | Open **Ignored Fields…** and check the name matches exactly, including upper/lower case. |
| Both sides look identical but the counter shows differences | Check that **Ignore array order** is on. If a value's type differs (`"5"` vs `5`), it is reported as an orange type change. |

---

## Privacy

JSON Diff runs entirely on your computer. It makes no network requests and sends your data
nowhere.
