// Swagger Viewer's frame: Swagger UI (swagger-ui-dist, vendored by the build
// into swagger-ui/) drawing what the ui part posts (src/ui/index.ts,
// `ToFrame`). DevHub's frame script gives `devhub` ({ post, onMessage }).
// The frame has no network (its CSP's connect-src is its own origin), so the
// document comes whole, refs to other files brought in, and Try it out is off.
//
// Around it, the bar, the states and the problems are DevHub's UI parts.
import "/.devhub/parts.js";

const $ = (id) => document.getElementById(id);
const root = $("swagger");
let ui;

function showProblems(list) {
  $("problems-button").hidden = list.length === 0;
  if (list.length === 0) $("problems").hidePopover();
  $("problems-count").textContent = `問題 ${list.length} 件`;
  $("problems").replaceChildren(
    ...list.map((problem) => {
      const item = document.createElement("div");
      item.className = "dh-float-section dh-selectable";
      const file = document.createElement("p");
      file.className = "dh-caption";
      file.textContent = problem.file;
      const message = document.createElement("p");
      message.textContent = problem.message;
      item.append(file, message);
      return item;
    }),
  );
}

/** What stands in the document's place: a wait, nothing to show, or a failure, with its way on. */
function showState({ kind, title, message, answer }) {
  const TAGS = { waiting: "dh-wait", empty: "dh-empty", failure: "dh-failure" };
  const state = document.createElement(TAGS[kind]);
  if (kind === "waiting") state.setAttribute("label", message);
  else {
    state.setAttribute("heading", title);
    state.setAttribute("message", message);
  }
  if (answer !== undefined) {
    const answers = document.createElement("div");
    answers.className = "dh-empty-actions dh-answers";
    const button = document.createElement("button");
    button.className = "dh-button";
    button.textContent = answer.label;
    button.addEventListener("click", () => devhub.post({ kind: answer.post }));
    answers.append(button);
    state.append(answers);
  }
  $("state").replaceChildren(state);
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
  $("bar").hidden = typeof message.file !== "string";
  $("file").textContent = message.file?.slice(message.file.lastIndexOf("/") + 1) ?? "";
  $("file").title = message.file ?? "";
  const drawn = message.kind === "spec";
  root.hidden = !drawn;
  $("state").hidden = drawn;
  showProblems(message.problems ?? []);
  if (drawn) {
    $("state").replaceChildren();
    draw(message.spec);
  } else showState(message);
});

// Swagger UI's own dark look is a class on the root: worn while the frame's
// scheme, which is DevHub's theme's, is the dark one. `data-recoloring` is on
// the root while DevHub gives it another theme.
const wearScheme = () => {
  const style = document.documentElement;
  style.classList.toggle("dark-mode", getComputedStyle(style).colorScheme.includes("dark"));
};
wearScheme();
new MutationObserver(wearScheme).observe(document.documentElement, { attributeFilter: ["data-recoloring"] });

devhub.post({ kind: "ready" });
