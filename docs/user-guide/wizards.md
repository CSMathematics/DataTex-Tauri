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

## Preamble Wizard

Manage your document settings globally.

- **Packages**: Checkbox list to enable common packages (`amsmath`, `geometry`, etc.).
- **Page Layout**: Set margins and paper size visually.
- **Fonts**: Choose your document fonts without remembering package names.
- **Manage Preambles**: Open the manager to list, edit and create saved preambles.

### Manage Preambles

1. Click **Manage Preambles** at the bottom of the wizard.
2. Select a saved preamble to edit its LaTeX code.
3. Click **Save**. The code is written to the preamble file.
4. Click **Set as default** to use it for files without their own preamble.
5. Click **New** to create a preamble from a built-in template, a collection and a file path.

The manager rejects code that has `\begin{document}`, `\end{document}` or a number of `\documentclass` lines other than one.

### Preambles for fragments

A file fragment has no preamble. DataTex compiles it with one of these, in this order:

1. The preamble selected in the file metadata.
2. The default preamble in **Settings > Compilation > Default Preamble**.
3. The automatic fragment preamble. It uses the file's build engine and skips missing packages.

Encoding lines follow the engine: `inputenc` and `fontenc` for `pdflatex`, `fontspec` for `xelatex` and `lualatex`.
