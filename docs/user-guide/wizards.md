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
- **View in Preamble Library** next to the selector in file or document metadata
- The **Preambles** card on the Start Page

**Browse preambles** opens a searchable list of **Generated** (Auto), **Built-in** and **My preambles**. **Details** shows the file path, collection, explicit file assignments and library actions. In a narrow window these panels open over the editor and can be closed to return to the source.

### Built-in preambles

Built-in templates are **read-only**. The editor shows the original code, and test and document compilation both add the engine-specific encoding lines. Use **Create a copy** to make an editable version.

### Saved preambles

1. Select a preamble to load its `.tex` file into the editor.
2. Edit and press **Save** (or Ctrl/Cmd+S). The code is written to the `.tex` file and the library copy in the database is refreshed. If only the database update fails, use **Retry library sync**.
3. **Test compile** builds a minimal document using the engine shown above the source. It uses the target file’s engine when there is a target, or the configured default otherwise. **Open test PDF** shows the result.
4. **Rename** changes only the display name; the `.tex` file keeps its name.
5. Before you **Remove from library**, change or clear any explicit file assignments listed in **Details**. Removal leaves the `.tex` file on disk. If it was the compilation default, the default returns to Auto.
6. **Set as compilation default** changes the fallback for file fragments without their own selection.

The editor requires exactly one `\documentclass` and no `\begin{document}` or `\end{document}`. When you switch entries or leave the workspace with unsaved edits, you can save, discard or keep editing.

### Auto

**Auto (fragment)** is a read-only preview of what DataTex generates from the selected engine and the available packages. Assigning Auto to a file stores the selection, and DataTex generates the code again when the file compiles.

### Preambles for fragments

A `.tex` file that declares its own `\documentclass` uses its embedded preamble. For a registered fragment, the metadata selector and the library show the effective choice:

- **Explicit selection:** the chosen built-in, saved preamble, or **Auto** for that file.
- **Use the compilation default:** for a File resource with no explicit choice, use **Settings → Compilation → Default Preamble**.
- **Automatic fallback:** use Auto when there is no applicable default. This includes Document fragments without a file-specific selection.

The workspace identifies the file that receives the assignment. **Clear assignment** restores the fallback. If an old reference points to an unavailable preamble, choose another or use Auto for that file.

Encoding lines follow the engine: `inputenc` and `fontenc` for `pdflatex`, `fontspec` for `xelatex` and `lualatex`.

When a fragment compile fails, the error names the preamble that was applied so you can trace it from the log.
