---
name: document-specialist-expert
description: >-
  Router skill for Office, PDF & LaTeX Document Squad. Pure Domain Skill Plugin for pure-Python/Node.js DOCX, XLSX, PPTX, PDF automation and local LaTeX/BibTeX compilation without LibreOffice.
  Loads deep domain guides lazily from references/ on demand to keep context lean.
---

# document-specialist-expert

Consolidated domain router for **Office, PDF & LaTeX Document Squad** (Pure Domain Skill Plugin — executed by primary agent or core `implementer`/`implementer-pro`).

**MANDATORY**: Before writing code or giving domain advice, read the matching reference file(s) below (and use bundled helper scripts where listed):

| Topic | Reference File | Helper Scripts | Summary |
|---|---|---|---|
| `docx` | `references/docx.md` | `scripts/docx/` | Create, inspect, edit, and fill Word documents (.docx, .dotx). Pure Node.js (docx-js) for creating structured  |
| `file-conversion` | `references/file-conversion.md` | — | Use when the user needs a local file converted between common image, audio, video, document, or data formats.  |
| `latex-paper-writing` | `references/latex-paper-writing.md` | `scripts/latex-paper-writing/` | End-to-end Overleaf-style workflow for authoring, formatting, citing, and compiling LaTeX documents and techni |
| `pdf` | `references/pdf.md` | `scripts/pdf/` | Read, create, and transform PDF files. Covers pulling text and tables out of PDFs, generating new PDFs, mergin |
| `pptx` | `references/pptx.md` | `scripts/pptx/` | Create, inspect, edit, and restyle PowerPoint presentations (.pptx). Uses pure Node.js (pptxgenjs) and OOXML t |
| `xlsx` | `references/xlsx.md` | `scripts/xlsx/` | Create, read, edit, analyze, and format Excel spreadsheets (.xlsx, .xlsm, .csv, .tsv). Validates formulas and  |
