# Visual Wizards

LaTeX is powerful, but its syntax can be verbose and hard to remember. DataTex includes **Visual Wizards** to generate complex code for you.

## Table Wizard

Create professional tables without wrestling with `&` and `\\`.

1.  **Launch**: Click the Table icon in the toolbar.
2.  **Edit**:
    - Select number of rows and columns.
    - Click cells to merge them.
    - Set alignment (Left, Center, Right) visually.
3.  **Insert**: The wizard generates the `\begin{tabular}...` code and inserts it at your cursor.

## TikZ & PGFPlots Wizard

Draw vector graphics using a GUI.

- **Shapes**: Drag and drop rectangles, circles, and lines.
- **Plots**: Enter a mathematical function (e.g., `y = sin(x)`) to generate a plot.
- **Styling**: Adjust colors, line thickness, and labels using the properties panel.

## Preambles Library

Every preamble — the built-in templates and the ones you saved — is visible and manageable in one workspace, with a real LaTeX editor instead of a form.

Open it from any of these places:

- **Sidebar → Preambles**
- **Settings → Compilation → Manage preambles…**
- **Manage preambles…** next to the preamble selector in a file's metadata form
- The **Preambles** card on the Start Page

The list on the left groups **Generated** (the Auto entry), **Built-in** and **My preambles**, and has a search box. The center is the editor; **Details** on the right shows the path, collection, how many files use the preamble, and the actions.

### Built-in preambles

Built-in templates are **read-only**: the editor shows their code, but the compiler adds the engine's encoding lines when it builds (see below). You can **Set as default**, **Assign to the open file**, **Copy content**, or **Duplicate** — a duplicate becomes an ordinary saved preamble that you can edit freely.

### Saved preambles

1. Select a preamble to load its `.tex` file into the editor.
2. Edit and press **Save** (or Ctrl/Cmd+S). The code is written to the `.tex` file and the library copy in the database is refreshed. If that refresh fails, DataTex tells you the file was written and the cache will catch up on the next load.
3. **Test compile** builds the preamble against a minimal document with the default engine from **Settings > TeX Engine**; **Open test PDF** shows the result.
4. **Rename** changes only the display name; the `.tex` file keeps its name.
5. **Remove from library** deletes the preamble from the library but leaves the `.tex` file on disk. If it was the default, the default returns to Auto.
6. **Set as default** makes it the preamble for files without their own choice.

The editor rejects code that contains `\begin{document}`, `\end{document}`, or a number of `\documentclass` lines other than one. Switching to another entry with unsaved changes asks whether to save, discard or stay.

### Auto

**Auto (fragment)** is a read-only preview of the automatic preamble DataTex generates for file fragments. It is not saved anywhere — it is rebuilt from the build engine and the packages available on your system.

When a saved preamble is deleted while files still point at it, the metadata form shows **Preamble resource not found** with a **Use Auto** button, and the library lists the missing reference under its warning banner.

### Preambles for fragments

A file fragment has no preamble. DataTex compiles it with one of these, in this order:

1. The preamble chosen for the file (toolbar override or file metadata).
2. The default preamble in **Settings > Compilation > Default Preamble**.
3. The automatic fragment preamble. It uses the file's build engine and skips missing packages.

Encoding lines follow the engine: `inputenc` and `fontenc` for `pdflatex`, `fontspec` for `xelatex` and `lualatex`.

If the selected preamble resource was deleted, the metadata form shows **Preamble resource not found** with a **Use Auto** button. When a compile fails, the error names the preamble that was applied, so a broken preamble can be traced from the log.
