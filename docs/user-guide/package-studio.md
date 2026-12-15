# Package Studio

The **Package Studio** replaced the old Package Gallery. It is a set of native
builders that generate package-aware LaTeX and can apply the result to your
current document.

## Opening it

Select **Packages** in the Activity Bar. The sidebar lists every available
builder, grouped by category and searchable by name, package or description.
Pick a builder to open it in the main area, or use **Open Studio** for the full
workspace.

## Categories

Layout, Code, Tables, Math, Graphics, Bibliography and Document. Each builder
declares the packages it needs, so the generated code includes the required
`\usepackage` lines where necessary.

## What a builder does

1. Configure the options you need (for example table columns, colors, listing
   style).
2. The builder shows a live preview of the generated LaTeX.
3. Review the proposed edits, which may touch both the preamble (package
   declarations, global settings) and the document body.
4. Apply or discard the review. Applied edits go through the editor's normal
   save flow, so you can still undo them.
5. If minted is involved, the builder warns you about the required
   shell-escape compilation flag.

## Current document

The **Current document** panel reports the packages your open file already
declares, missing builder requirements, and diagnostics with quick fixes. Use
it to see what a builder would add before generating anything.
