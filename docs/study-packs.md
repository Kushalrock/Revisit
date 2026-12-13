# Author study packs for Revisit

Revisit organizes study material as **Project → Subject → Topic → Subtopic**. A study pack is a standard ZIP for one topic, such as a chapter. Each subtopic can have an explanation, worked examples, recall cards, and graded questions. A collection ZIP groups several topic packs under one project, across one or more subjects.

## Make your first pack

The [Average Speed example](../examples/average-speed/manifest.json) has a formula, an exhibit table, a worked example, a recall card, a numeric question, and a vignette. From the repository root, package it with Python 3:

```sh
python -m zipfile -c average-speed.zip examples/average-speed/manifest.json
```

Open Revisit and choose **Library → Import a pack**. Select the ZIP, review its preview, and install it. Open the subtopic and check each stage of the session. An import preview checks the file structure and references. Check equation rendering, image readability, quiz answers, and the order of lesson blocks in a session.

## Single-pack ZIP structure

```text
manifest.json
assets/sample-chart.png
```

Put UTF-8 `manifest.json` at the root. Leave out the `assets` directory when the pack has no images. Use forward slashes, lowercase asset paths, and PNG or JPEG files. Add the actual files under `assets/` without a separate ZIP directory entry. Revisit checks that every bundled asset is referenced. Pack archives and their expanded contents each have a 24 MiB limit.

Use the [JSON Schema](../src/study-pack.schema.json) for field validation. The [importer](../src/packs.mjs) also checks ZIP integrity, image paths, unique IDs, exhibit types, and cross-references.

| Manifest field | Purpose |
|---|---|
| `format_version` | Set to the integer `1`. |
| `pack_id` | Stable lowercase ID such as `average-speed`. |
| `revision` | Positive integer. Increase it when you update the same topic. |
| `title`, `subject` | Topic title and suggested subject. |
| `subtopics` | Ordered array. Each entry has an `id`, `title`, and ordered `blocks` list. |
| `project`, `order` | Optional suggested project name and topic order within its subject. |
| `source` | Optional attribution with `filename` and inclusive `pdf_pages`. Subtopics can use inclusive `source_pages` and a compact `short_title`. |
| `recall`, `questions`, `vignettes` | Optional lists of recall prompts, standalone questions, and sets of questions that share context or exhibits. |

Use lowercase slugs for subtopics, blocks, recall cards, questions, and vignettes. Every one of those IDs must be unique within the pack. Use the same `pack_id` in future revisions, and keep item IDs when the same learning point is assessed. Give a materially different item a new ID.

### Lesson blocks

| `type` | Fields |
|---|---|
| `text` | `text` |
| `pitfall` | `text` for a common mistake and its correction |
| `equation` | `label`, `latex` |
| `table` | `caption`, `columns`, `rows` |
| `image` | `caption`, `alt`, `path` such as `assets/sample-chart.png` |
| `worked_example` | `prompt`, ordered `steps`, and `result` |

Write prose as plain text. Use LaTeX in equation blocks without surrounding math delimiters. Escape backslashes inside JSON, for example `"latex": "\\\\frac{d}{t}"`. Make table rows match the number of columns, and use strings, finite numbers, or null for cells. Label units in headings or prompts. Use meaningful captions and alt text.

For a focused revision session, begin with the idea and its assumptions, walk through a worked example, add a retrieval prompt, and end with an independent question using fresh inputs. Additional examples or questions can provide more practice in the longer session.

### Recall, questions, and vignettes

- Each recall card and quiz question needs an `id`, `subtopic_id`, `feedback_block_id`, and `prompt`. Point feedback to a block in the same subtopic. Recall cards also need a plain-text `answer`.
- Multiple-choice questions use `options` and `correct_option_id`. Each option has an `id`, `text`, and `rationale`. Option IDs are scoped to one question.
- Numeric questions use a number for `answer`, a nonnegative absolute `tolerance`, and optional `unit`. State the requested scale and rounding in the prompt.
- A vignette has an `id`, `title`, `setup`, an ordered list of `exhibit_ids`, and one or more `questions`. Refer to existing equation, image, or table blocks. Keep solutions and answer keys out of exhibits.

## Collection ZIPs

Place the individual pack ZIPs at the root or under `packs/`. A root `collection.json` sets the collection title, project, and subject for each member:

```json
{
  "format_version": 1,
  "title": "Everyday Physics",
  "project": "Physics",
  "packs": [
    {"path": "packs/average-speed.zip", "subject": "Motion"},
    {"path": "packs/energy-budget.zip", "subject": "Energy"}
  ]
}
```

Every listed path must correspond to one ZIP in the collection. Each member needs a distinct pack ID. With no `collection.json`, Revisit uses subjects from individual manifests and their common suggested project, if present. You can also build a collection by importing individual packs and choosing **Export project ZIP** or **Export subject ZIP** in Revisit.

The limit is 160 packs, 48 MiB for the outer ZIP, 24 MiB per pack, and 96 MiB for total expanded pack contents. Import can run offline and defaults to **Private**. If you choose **Public on this server**, Revisit queues sharing to signed-in members when sync is available. Archives carry the material and its structure. Review history belongs to your library.

## Using ChatGPT or another authoring tool

Give the tool your source material, the [schema](../src/study-pack.schema.json), and the [sample manifest](../examples/average-speed/manifest.json). Ask for one pack per chapter, a focused session per subtopic, and one outer collection ZIP when you want them together. Ask it to write original examples and questions, check every keyed answer, and cite physical PDF page ranges when known. Import the resulting ZIP and review it before sharing.
