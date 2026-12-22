# Swagger Viewer for DevHub

The Editor's OpenAPI 3.x or Swagger 2.0 document, drawn by
[Swagger UI](https://github.com/swagger-api/swagger-ui) in a pane beside
DevHub's Editor, live as you type: as the Editor's Markdown preview draws a
Markdown buffer beside it.

## Using it

Open the document in the Editor and run **Swagger: プレビュー** (the command
palette, or `:Swagger preview`). The preview is the extension's page, a
pane of its own (since 0.3.0; it was a split of the Editor): it opens right
of the focused pane, or shows the pane it already has, and is moved,
resized, zoomed and closed as any pane (the Editor's `:q` no longer closes
it). `:Swagger` alone and `show_page:statiolake/swagger-viewer.devhub` open
it too, on the current buffer when that is a document.

- **The current buffer.** Preview takes the file the Editor is on. A file
  with no top-level `openapi` or `swagger` key in its head is said
  (`… は OpenAPI か Swagger の文書ではありません`) and nothing opens.
- **Live.** The buffer's text, saved or not, is drawn again 150 ms after it
  stops changing (`editor.onDidChange`), and so is a change to any file its
  `$ref`s reach. Swagger UI keeps what you expanded, and while what you type
  cannot be read as a document the last one that could stays, the bar saying
  so among its problems.
- **Follows the Editor.** While the preview is open, switching to another
  OpenAPI or Swagger document shows that one; any other file leaves the last
  document on screen.
- **`$ref` across files.** A ref into another file (`./schemas/pet.yaml`,
  `common.yaml#/components/schemas/Error`) is read through the Editor (its
  buffer, else the file) and brought into the document Swagger UI is given;
  a ref within the document is left for Swagger UI, which names its schema.
  A remote (`http`) ref is never fetched, and a ref that cannot be followed
  (a missing file, nothing at the pointer, a cycle across files) is said in
  the preview's problems and in the schema's description.
- **Nothing to try.** The preview has no network (DevHub's frames reach only
  their own files), so Try it out and the server picker are off.

Nothing scans the Workspace: the preview reads the document it shows and
the files its refs name, nothing else.

## How it is made

- **An Editor extension** (`"editor": true` in `manifest.json`, which its
  `:Swagger` needs) with one
  part, `ui` (`src/ui/index.ts`), a Worker with no Node: the command, the
  page, following the Editor and the buffer (`ui.read`, `editor.read`,
  `workspaces`). The document is parsed with
  [`yaml`](https://github.com/eemeli/yaml) (YAML 1.2, so JSON too) and its
  refs into other files brought in (`src/openapi/`).
- **Its own frame.** The page is one `frame` node; `page/` is the frame:
  `index.html`, `app.js` (Swagger UI fed what the part posts) and Swagger
  UI itself, `swagger-ui-dist` at the version `package.json` pins, copied
  into `page/swagger-ui/` by the build (Apache-2.0; its `LICENSE` and
  `NOTICE` go with it). DevHub draws nothing of it: it is the extension's
  own area (DevHub's decisions 26 and 27). The bar with the file and its
  problems, and what stands in the document's place (a wait, nothing to
  preview, a failure, each with its way on), are DevHub's UI parts
  (`/.devhub/parts.css`, `parts.js`), in DevHub's theme. Swagger UI has one
  look, dark ink for a light ground, so the document is on a white sheet in a
  dark DevHub too.
- **When it starts**: DevHub's extension API 4 (`apiVersion: 4`). The
  manifest lists no `activation`; DevHub starts the extension the first time
  its command runs or its page opens, and not before.

## Needs

A DevHub with extension API 4 (DevHub `adef77ea` or later;
what is on `main` since v0.3.0: `726ba606` or later, for the UI parts). Another API
refuses this release at install, and a DevHub with API 4 refuses v0.2.0,
the release for API 3. `settings.toml` takes no `page` line (DevHub refuses
one).

## Building

```sh
pnpm install          # @devhub/api is a git dependency on DevHub's repository
pnpm run check        # tsc
pnpm test             # vitest
pnpm run build        # dist/ui.js and page/swagger-ui/
scripts/devhub-extension.sh   # devhub-extension.tgz: the manifest, dist/ and page/
```

CI builds and packs it with esbuild, `yaml` and `swagger-ui-dist` alone
(`scripts/devhub-bundle.sh`; no `@devhub/api`, no token). A release is a
`v*` tag equal to the manifest's version. `.github/workflows/release.yml`
publishes it as an immutable release, which DevHub requires (decision 19).
Turn immutable releases on in the repository's settings first.
The same workflow can be started by hand on the default branch's newest
commit, once its CI is green (Actions > Release > Run workflow, with
`version` = `vX.Y.Z`): it makes the tag itself, last, with the commit's
subject as the release notes. `dry_run`, on by default, builds and checks
everything and publishes nothing.

## Install

```toml
[extensions."statiolake/swagger-viewer.devhub"]
version = "v0.3.0"
```
