const test = require("node:test");
const assert = require("node:assert/strict");
const cases = require("./cases.json");
const { prepare, operations } = require("./request-builder");
const app = require("./index");

const auth = {
  apiKey: "test",
  allowWrites: true,
  webhookUrl: "https://example.org/notify",
  webhookSecret: "s".repeat(32),
};
function verify(req, c) {
  const url = new URL(req.url);
  assert.equal(url.origin, "https://farlook.dev");
  assert.equal(url.pathname, c.path);
  assert.equal(req.method, c.method);
  assert.equal(req.headers.Authorization, "Bearer test");
  assert.equal(req.headers["Idempotency-Key"], c.args.idempotency_key);
  if (c.method === "GET") {
    assert.equal(req.body, undefined);
    assert.deepEqual(
      Object.fromEntries(url.searchParams),
      Object.fromEntries(Object.entries(c.params).map(([k, v]) => [k, String(v)])),
    );
  } else {
    assert.deepEqual(JSON.parse(req.body ?? "{}"), c.params);
    assert.equal(url.search, "");
  }
}
test("write operations require operator permission and confirmation", () => {
  const writes = Object.keys(operations).filter((k) => operations[k].write);
  assert.equal(writes.length, 4);
  for (const k of writes) {
    assert.throws(() => prepare(k, cases[k].args, {}), /permission/);
    assert.throws(() => prepare(k, { ...cases[k].args, confirm: false }, auth), /permission/);
  }
});
test("rejects unsafe request inputs before using a key", () => {
  const url = "https://example.org/";
  for (const [k, args] of [
    ["map", { url: "https://u:p@example.org/" }],
    ["crawl", { url, max_pages: 21 }],
    ["jobs", { cursor: "0" }],
    ["job", { job_id: "../usage" }],
    ["data_method", { platform: "store", method: "../usage" }],
    ["data_call", { platform: "store", method: "product", params_json: "[]" }],
    ["logs", { limit: 101 }],
    ["get_monitor", { monitor_id: "invalid" }],
    ["batch_extract", { urls: [url, url] }],
    ["rewind", { url, format: "diff", snapshot_as_of: "2026-02-29", compare_as_of: "2026-03-01" }],
    ["rewind", { url, format: "diff", snapshot_as_of: "2026-03-01", compare_as_of: "2026-01-01" }],
    ["extract", { url, options_json: '{"url":"https://other.example"}' }],
    ["contents", { ids: Array(11).fill(url), snapshot_as_of: "2026-01-01" }],
  ])
    assert.throws(() => prepare(k, args, auth));
});
test("each action dispatches its documented method and arguments", async () => {
  assert.equal(Object.keys(app.creates).length, 27);
  let count = 0;
  for (const [name, c] of Object.entries(cases)) {
    const step = app.creates[name === "job" ? "get_job" : name];
    const inputData = { ...c.args };
    for (const [k, v] of Object.entries(inputData)) if (Array.isArray(v)) inputData[k] = v.join("\n");
    if (name === "search") {
      inputData.limit = inputData.max_results;
      delete inputData.max_results;
    }
    const z = {
      request: async (req) => {
        verify(req, c);
        count++;
        return { data: require("./samples.json")[name], throwForStatus() {} };
      },
    };
    const value = await step.operation.perform(z, { authData: auth, inputData });
    assert.deepEqual(value, step.operation.sample);
  }
  assert.equal(count, 27);
});

test("combined archive formats and bounded highlights", () => {
  const args = { url: "https://example.org/", format: "markdown_html", snapshot_as_of: "2026-01-01" };
  const req = prepare("rewind", { ...args, options_json: '{"highlights":{"maxCharacters":12}}' });
  assert.deepEqual(JSON.parse(req.body).formats, ["markdown", "html"]);
  assert.throws(() =>
    prepare("rewind", { ...args, options_json: '{"highlights":{"maxCharacters":5001}}' }),
  );
});
