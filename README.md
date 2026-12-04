# Swagger Viewer for DevHub

The Workspace's OpenAPI 3.x and Swagger 2.0 documents as a page in DevHub's
right area. The page shows only in a Workspace that has one: the manifest's
`files.openapi` kind (a `.yaml`, `.yml` or `.json` file with a top-level
`openapi` or `swagger` key) and `page.when`. DevHub's machine host keeps that
fact live, so the tab comes when the first document is created and goes when
the last one is deleted.

## What it does

- **Follows the Editor.** When the current file is an OpenAPI or Swagger
  document, the page shows it. Any other file leaves the last document on
  screen. The palette's *Swagger: Preview Current File* shows the current
  file and says so if it is not a document.
- **Reloads live.** The `machine` part watches the document and every file
  its `$ref`s reach. A save of any of them reloads the page and keeps the
  focused row. That includes a schema in another file, and a `git checkout`.
- **Reads `$ref` across files.** A ref is resolved relative to the file
  that has it, through a JSON pointer, and a cycle is marked as circular. A
  remote (`http`) ref is never fetched. A file outside the Workspace is not
  read, because the part's seat belt is `${root}`. Both are shown as
  unresolved, with why.
- **Draws with DevHub's own components:**
  - operations as a list, a section per tag;
  - the detail as Markdown, with tables for parameters and responses;
  - the schemas as YAML in a read-only `codeView`.

  So the theme, the person's fonts (the UI font, and their editor font for
  the schemas), the keys and the focus rings are DevHub's. There is no web
  renderer and no colour of its own.

## Keys

| Key | Does |
| --- | --- |
| `j` `k` `gg` `G` `/` | move and filter the operations, as in every DevHub list |
| `<CR>` / `o` | show the operation's detail |
| `gd` | open the Editor at the operation's line |
| `<Tab>` | move between the list, the detail and the schemas |
| in the schemas | DevHub's read-only Vim keys (`/`, `y`, `v`, …) |

## Why no Swagger UI or Redoc

A web renderer would need a sandboxed frame. DevHub passes a frame its theme
colours only, frozen when the frame loads, and no fonts. The frame's keys
would be the library's own. Every candidate also brings its own look:

- **swagger-ui** (Apache-2.0, about 1.4 MB): method-coloured side bars,
  `cursor: pointer`, and hardcoded font stacks.
- **Redoc** (MIT, about 1 MB): its search uses a Web Worker, which the frame
  refuses.
- **Scalar** (MIT, about 3 MB) and **Stoplight Elements** (Apache-2.0, about
  2 MB): their own design systems, and they need the network.
- **RapiDoc** (MIT, about 800 KB): coloured method bars, and fonts only by
  name.

The page components meet DevHub's rules for free. The one library is the
parser, [`yaml`](https://github.com/eemeli/yaml) (ISC, no dependencies). It
reads YAML 1.2, and so JSON too, and gives source positions for `gd`.

## Needs

A DevHub with file kinds and `when` (`files`, `page.when`; DevHub's
`docs/editor-extensions.md`, "As built (file kinds and `when`)"). An older
DevHub refuses the manifest's `files` key.

## Building

```sh
pnpm install          # @devhub/api is a git dependency on DevHub's repository
pnpm run check        # tsc
pnpm test             # vitest
scripts/devhub-extension.sh   # devhub-extension.tgz: the manifest and dist/
```

A release is a `v*` tag equal to the manifest's version.
`.github/workflows/release.yml` publishes it as an immutable release, which
DevHub requires (decision 19). Turn immutable releases on in the
repository's settings first.

## Install

```toml
[extensions."statiolake/swagger-viewer.devhub"]
version = "v0.1.0"
```
