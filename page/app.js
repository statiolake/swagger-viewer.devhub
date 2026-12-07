// Swagger Viewer's frame: Swagger UI (swagger-ui-dist, vendored by the build
// into swagger-ui/) drawing what the ui part posts (src/ui/index.ts,
// `ToFrame`). DevHub's frame script gives `devhub` ({ post, onMessage }).
// The frame has no network (its CSP's connect-src is its own origin), so the
// document comes whole, refs to other files brought in, and Try it out is off.
"use strict";

const bar = document.getElementById("bar");
const fileLabel = document.getElementById("file");
const problems = document.getElementById("problems");
const messageLine = document.getElementById("message");
const root = document.getElementById("swagger");
let ui;

function showProblems(list) {
  problems.hidden = list.length === 0;
  problems.querySelector("summary").textContent =
    list.length === 1 ? "1 problem" : `${list.length} problems`;
  const items = problems.querySelector("ul");
  items.replaceChildren(
    ...list.map((problem) => {
      const item = document.createElement("li");
      item.textContent = `${problem.file}: ${problem.message}`;
      return item;
    }),
  );
}

function draw(spec) {
  if (ui === undefined) {
    ui = SwaggerUIBundle({
      spec,
      domNode: root,
      presets: [SwaggerUIBundle.presets.apis],
      layout: "BaseLayout",
      deepLinking: false,
      supportedSubmitMethods: [],
      tryItOutEnabled: false,
      validatorUrl: null,
      defaultModelsExpandDepth: 1,
    });
  } else {
    // The same Swagger UI, so what is expanded stays expanded.
    ui.specActions.updateSpec(JSON.stringify(spec));
  }
}

devhub.onMessage((message) => {
  if (message === null || typeof message !== "object") return;
  bar.hidden = typeof message.file !== "string";
  fileLabel.textContent = message.file ?? "";
  if (message.kind === "spec") {
    messageLine.hidden = true;
    root.hidden = false;
    showProblems(message.problems ?? []);
    draw(message.spec);
  } else if (message.kind === "message") {
    showProblems([]);
    messageLine.textContent = message.text;
    messageLine.hidden = false;
    root.hidden = true;
  }
});

devhub.post({ kind: "ready" });
