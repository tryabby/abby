// Run with Node 22 after building core and vue. No external requests.
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const { window } = new JSDOM("<div id='app'></div>", {
  url: "https://example.invalid/",
});
for (const key of ["window", "document", "Node", "Element", "SVGElement"])
  globalThis[key] = window[key];
globalThis.fetch = () => {
  throw new Error("Unexpected network request");
};
const { createApp, ref, nextTick, h } = await import("vue");
const { HttpService, AbbyEventType } = await import("@tryabby/core");
const { createAbby } = await import("@tryabby/vue");
const history = [];
HttpService.sendData = ({ type, data }) => {
  history.push([AbbyEventType[type], data.selectedVariant].join(" "));
};

const steps = [];
const target = document.querySelector("#app");
const view = () =>
  Array.from(target.querySelectorAll("button"), (el) => el.textContent);
function record(heading, detail) {
  const lines = [
    `Mounted buttons  ${view().length}`,
    ...view().map((v, i) => `Button ${i + 1}         ${v}`),
    `Event log        ${history.join("  >  ")}`,
  ];
  steps.push({ heading, detail, lines });
  console.log(heading);
  for (const line of lines) console.log(line);
}

const plugin = createAbby({
  projectId: "demo",
  currentEnvironment: "demo",
  environments: ["demo"],
  tests: { banner: { variants: ["A", "B"] } },
  flags: ["offer"],
  remoteConfig: { amount: "Number" },
});
const both = ref(true);
const Card = {
  setup() {
    const { variant, onAct } = plugin.useAbby("banner");
    const offer = plugin.useFeatureFlag("offer");
    const amount = plugin.useRemoteConfig("amount");
    return () =>
      h(
        "button",
        { onClick: onAct },
        [variant.value, `offer=${offer.value}`, `amount=${amount.value}`].join(
          "   "
        )
      );
  },
};
let client;
const app = createApp({
  setup() {
    client = plugin.useAbbyClient();
    return () => h("main", [both.value ? h(Card) : null, h(Card)]);
  },
});
app.use(plugin, {
  initialData: {
    tests: [{ name: "banner", weights: [1, 0] }],
    flags: [{ name: "offer", value: false }],
    remoteConfig: [{ name: "amount", value: 0 }],
  },
});
app.mount(target);
await nextTick();
assert.deepEqual(view(), [
  "A   offer=false   amount=0",
  "A   offer=false   amount=0",
]);
assert.deepEqual(history, ["PING A"]);
record(
  "Two views, one impression",
  "Mount two consumers of the same experiment in Vue 3."
);
both.value = false;
await nextTick();
client.updateFlag("offer", true);
client.updateRemoteConfig("amount", 42);
await nextTick();
assert.deepEqual(view(), ["A   offer=true   amount=42"]);
assert.deepEqual(history, ["PING A"]);
record(
  "One view stays live",
  "Remove a component and change the flag and amount. No new PING."
);
const current = target.querySelector("button");
client.updateLocalVariant("banner", "B");
current.click();
assert.deepEqual(history, ["PING A", "ACT A"]);
record(
  "Click before the DOM updates",
  "Core has selected B. The button still shows A, so this click reports A."
);
await nextTick();
current.click();
assert.deepEqual(view(), ["B   offer=true   amount=42"]);
assert.deepEqual(history, ["PING A", "ACT A", "PING B", "ACT B"]);
record(
  "Click after the DOM updates",
  "Wait for Vue to render B, then click the same button."
);
app.unmount();
client.updateLocalVariant("banner", "A");
await nextTick();
assert.equal(view().length, 0);
assert.equal(history.length, 4);
record(
  "Unmount the app",
  "Another change after unmount leaves the event log untouched."
);
if (process.argv[2])
  writeFileSync(process.argv[2], `${JSON.stringify({ steps }, null, 2)}\n`);
