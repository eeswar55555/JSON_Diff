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
| **Highlighted differences** | Green is only on the right. Red is only on the left. Amber is a changed value. Orange is a changed type (for example text vs number). |
| **Jump between differences** | Use the **Prev** and **Next** buttons, the keyboard, or Alt + mouse wheel. |
| **Copy a difference across** | Copy one difference from left to right (or right to left) to merge the two files. |
| **Overview strip** | A small map between the panes shows where every difference is. Click it to jump there. |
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
2. Open the folder and **double-click `JSON Diff.cmd`**.
3. A window titled "JSON Diff" opens. You're ready to go.

> **Tip:** Windows may show a "Windows protected your PC" warning the first time you run a
> `.cmd` file you downloaded. Click **More info**, then **Run anyway**. The script only opens
> the app. You can open `JSON Diff.cmd` in Notepad to check.

---

## How to use it

1. **Load your JSON.** For each side, do one of these:
   - paste JSON into the pane,
   - click **Open Left** / **Open Right** and choose a `.json` file, or
   - drag a `.json` file onto a pane.
2. Click **Compare**.
3. **Read the colours:**
   - 🟩 **Green**: exists only on the right
   - 🟥 **Red**: exists only on the left
   - 🟨 **Amber**: same place, different value
   - 🟧 **Orange**: same place, different type
   - 🟦 **Faint blue**: an array item that only moved position (not counted as a difference)
4. **Move between differences** with the **↑ Prev** and **Next ↓** buttons. You can also use
   **Alt + ↑ / Alt + ↓**, or hold **Alt** and scroll the mouse wheel over either pane.
5. **Merge (optional).** With a difference selected, click **Copy to Right →** or
   **← Copy to Left** (or press **Alt + →** / **Alt + ←**) to make that one spot match the other
   side.

### Toolbar options

| Option | What it does |
|---|---|
| **Ignore array order** | On by default. Untick it for a strict, position-by-position comparison. |
| **Sync scroll** | Scrolls both panes together. |
| **Show moved** | Marks items that only changed position, in faint blue. |
| **Ignored Fields…** | Opens a panel where you add or remove the field names to skip everywhere. It starts with `height`, `width`, `x`, `y`. |

### Good to know

- **Compare runs only when you click it**, not on every keystroke, as in WinMerge's Refresh.
  If you edit a pane after comparing, the counter dims to tell you the result is out of date.
  Click **Compare** again to refresh it.
- **Your settings are remembered.** Ignored fields and the checkboxes are saved in the app
  window's local storage on your computer.
- **Invalid JSON** is not compared. The counter next to the Compare button shows which pane
  (Left or Right) has the problem and what the error is. Fix it and click **Compare** again.

---

## Optional: system tray icon

If you want JSON Diff always one click away, you can run it from the Windows system tray
(the area near the clock).

| File | What it does |
|---|---|
| `Start-JsonDiff-Tray.vbs` | Double-click it to put a "JSON Diff" icon in the tray. Left-click opens the app. Right-click gives **Open** and **Quit**. |
| `setup-tray-startup.ps1` | Makes the tray icon start automatically when you log in. Run `powershell -ExecutionPolicy Bypass -File .\setup-tray-startup.ps1`. Add `-Remove` at the end to undo it. |

To use your own tray icon, save a PNG as `src/source.png`. Without one, Windows uses a
generic icon.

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

### Project layout

```
JSON Diff.cmd              Double-click to start the app
launch-json-diff.ps1       Opens the app in an Edge app window
Start-JsonDiff-Tray.vbs    Starts the tray icon with no console window
tray-host.ps1              The system-tray icon itself (Open / Quit)
setup-tray-startup.ps1     Adds/removes "start at login" for the tray icon
package.json               Build scripts and dependency list

app-src/                   Source code you edit
  main.js                    Wires together the editors, toolbar and Compare button
  parser.js                  Reads JSON while keeping key order
  printer.js                 Pretty-prints JSON and maps each value to its line numbers
  hash.js                    Fingerprints values so matching items can be found in any order
  diff-engine.js             The comparison algorithm
  merge.js                   Copy-left / copy-right logic
  editor-setup.js            Editor panes and keyboard shortcuts
  diff-decorations.js        Colours the differences
  diff-nav.js                Prev / Next / jump-to-difference
  overview-strip.js          The diff map between the panes
  ignore-list.js             "Ignored Fields" panel
  settings-store.js          Saves your settings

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
