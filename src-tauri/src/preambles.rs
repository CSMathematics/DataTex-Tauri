//! Built-in preambles shared with `templates/preambles/*.tex`.
//!
//! The same files are read by the frontend (`src/data/preambles.ts`). Keep the
//! IDs and the content in sync with that module.


#[allow(dead_code)] // labels and descriptions are used by the frontend copy.
pub struct BuiltinPreamble {
    pub id: &'static str,
    pub label: &'static str,
    pub description: &'static str,
    pub content: &'static str,
}

pub const BUILTIN_PREAMBLES: &[BuiltinPreamble] = &[
    BuiltinPreamble {
        id: "builtin:article",
        label: "Article (Standard)",
        description: "Portable article class with common math and graphics packages",
        content: include_str!("../../templates/preambles/article.tex"),
    },
    BuiltinPreamble {
        id: "builtin:book",
        label: "Book",
        description: "Standard book class for longer documents",
        content: include_str!("../../templates/preambles/book.tex"),
    },
    BuiltinPreamble {
        id: "builtin:standalone",
        label: "Standalone (TikZ/Figures)",
        description: "Minimal class for compiling figures and diagrams",
        content: include_str!("../../templates/preambles/standalone.tex"),
    },
    BuiltinPreamble {
        id: "builtin:beamer",
        label: "Beamer (Presentation)",
        description: "For creating presentation slides",
        content: include_str!("../../templates/preambles/beamer.tex"),
    },
    BuiltinPreamble {
        id: "builtin:local-ffexercises",
        label: "Local: FFExercises",
        description: "Machine-specific FFExercises setup with nimbusserif and mtpro2",
        content: include_str!("../../templates/preambles/local-ffexercises.tex"),
    },
];

pub fn get(id: &str) -> Option<&'static str> {
    BUILTIN_PREAMBLES
        .iter()
        .find(|preamble| preamble.id == id)
        .map(|preamble| preamble.content)
}

pub fn is_native_engine(engine: &str) -> bool {
    let engine = engine.to_ascii_lowercase();
    engine.contains("xelatex") || engine.contains("lualatex")
}

fn engine_block(engine: &str) -> &'static str {
    if is_native_engine(engine) {
        "\\usepackage{fontspec}"
    } else {
        "\\usepackage[utf8]{inputenc}\n\\usepackage[T1]{fontenc}"
    }
}

/// Inserts the engine-specific encoding lines after the first `\documentclass`.
pub fn with_engine(content: &str, engine: &str) -> String {
    let block = engine_block(engine);
    let content = content.trim_end();

    match content.find('\n') {
        Some(index) if content.trim_start().starts_with("\\documentclass") => format!(
            "{}\n{}\n{}",
            &content[..index],
            block,
            content[index + 1..].trim_start()
        ),
        None if content.starts_with("\\documentclass") => format!("{}\n{}", content, block),
        _ => format!("{}\n{}", block, content),
    }
}

/// Validates LaTeX that is meant to be used as a preamble. The Preambles
/// Manager calls this before a test compile and before saving.
pub fn validate_preamble(content: &str) -> Result<(), String> {
    if content.trim().is_empty() {
        return Err("The preamble is empty.".to_string());
    }
    if content.contains("\\begin{document}") || content.contains("\\end{document}") {
        return Err("A preamble must stop before \\begin{document}.".to_string());
    }
    if !content.contains("\\documentclass") {
        return Err("Add one \\documentclass line before testing the preamble.".to_string());
    }
    Ok(())
}

/// A missing package is skipped at compile time instead of stopping the
/// whole fragment build.
fn optional_package(file: &str, use_line: &str) -> String {
    format!("\\IfFileExists{{{}}}{{{}}}{{}}\n", file, use_line)
}

/// Builds a preamble for a fragment. The engine decides the encoding lines;
/// every optional package is guarded with `\IfFileExists`.
pub fn auto_fragment_preamble(engine: &str) -> String {
    let native = is_native_engine(engine);
    let mut preamble = String::from("\\documentclass[11pt,a4paper]{article}\n");
    preamble.push_str(engine_block(engine));
    preamble.push('\n');

    if native {
        preamble.push_str(&optional_package(
            "babel-greek.ldf",
            "\\usepackage[english,greek]{babel}",
        ));
    } else {
        preamble.push_str(&optional_package(
            "babel-greek.ldf",
            "\\usepackage[english,greek]{babel}\n\\IfFileExists{alphabeta.sty}{\\usepackage{alphabeta}}{}",
        ));
    }
    for (file, use_line) in [
        ("amsmath.sty", "\\usepackage{amsmath}"),
        ("amssymb.sty", "\\usepackage{amssymb}"),
        ("amsthm.sty", "\\usepackage{amsthm}"),
        ("graphicx.sty", "\\usepackage{graphicx}"),
        ("xcolor.sty", "\\usepackage{xcolor}"),
        ("geometry.sty", "\\usepackage{geometry}"),
        ("multicol.sty", "\\usepackage{multicol}"),
        ("hyperref.sty", "\\usepackage{hyperref}"),
    ] {
        preamble.push_str(&optional_package(file, use_line));
    }
    preamble
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_block_is_inserted_after_documentclass() {
        let composed = with_engine("\\documentclass{article}\n\\usepackage{amsmath}\n", "xelatex");
        assert!(composed.starts_with("\\documentclass{article}\n\\usepackage{fontspec}"));
        assert!(composed.contains("\\usepackage{amsmath}"));
        assert!(!composed.contains("inputenc"));
    }

    #[test]
    fn pdflatex_gets_inputenc_and_fontenc() {
        let composed = with_engine("\\documentclass{article}\n", "pdflatex");
        assert!(composed.contains("\\usepackage[utf8]{inputenc}"));
        assert!(composed.contains("\\usepackage[T1]{fontenc}"));
    }

    #[test]
    fn every_builtin_id_resolves_once() {
        for preamble in BUILTIN_PREAMBLES {
            assert!(get(preamble.id).is_some(), "missing {}", preamble.id);
        }
        assert!(get("builtin:missing").is_none());
    }

    #[test]
    fn auto_preamble_is_engine_aware() {
        let native = auto_fragment_preamble("lualatex");
        assert!(native.contains("\\usepackage{fontspec}"));
        assert!(!native.contains("inputenc"));
        assert!(native.contains("\\IfFileExists"));

        let pdf = auto_fragment_preamble("pdflatex");
        assert!(pdf.contains("\\usepackage[utf8]{inputenc}"));
    }

    #[test]
    fn preamble_without_a_class_gets_the_engine_block_first() {
        let composed = with_engine("\\usepackage{amsmath}", "pdflatex");
        assert!(composed.starts_with("\\usepackage[utf8]{inputenc}"));
    }

    #[test]
    fn validate_preamble_accepts_a_class_with_packages() {
        assert!(validate_preamble("\\documentclass{article}\n\\usepackage{amsmath}").is_ok());
        assert!(validate_preamble("\\documentclass{book}").is_ok());
    }

    #[test]
    fn validate_preamble_rejects_empty_and_non_preamble_content() {
        assert_eq!(
            validate_preamble("  \n").unwrap_err(),
            "The preamble is empty."
        );
        assert_eq!(
            validate_preamble("\\documentclass{article}\n\\begin{document}").unwrap_err(),
            "A preamble must stop before \\begin{document}."
        );
        assert_eq!(
            validate_preamble("\\usepackage{amsmath}").unwrap_err(),
            "Add one \\documentclass line before testing the preamble."
        );
    }
}
