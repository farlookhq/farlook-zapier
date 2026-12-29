const test = require("node:test");
const assert = require("node:assert/strict");
const { compileApp, validateApp } = require("zapier-platform-core/src/tools/schema");
const app = require("./index");

const bundle = (inputData) => ({ inputData, authData: { apiKey: "test" } });
const mock = (path, data, body) => ({
  request: async (options) => {
    assert.equal(options.url, `https://farlook.dev/v1/${path}`);
    assert.equal(options.method, body ? "POST" : "GET");
    assert.equal(options.headers.Authorization, "Bearer test");
    assert.deepEqual(options.body && JSON.parse(options.body), body);
    return { data, throwForStatus() {} };
  },
});

test("Zapier accepts the app definition", () => {
  assert.deepEqual(validateApp(compileApp(app)), []);
});
test("catalog dropdowns follow pages and expose only IDs and labels", async () => {
  const urls = [];
  const z = { request: async ({url}) => {
    urls.push(url);
    return {throwForStatus() {}, data: {
      data: [{method: "item", available:true, price: {credits:3}, examples:[{}]}],
      pagination:{has_more:urls.length === 1, next_cursor:"100"},
    }};
  }};
  const items = await app.triggers.catalog_methods.operation.perform(z, bundle({platform:"shop"}));
  assert.equal(urls[1], "https://farlook.dev/v1/data/methods?limit=100&platform=shop&cursor=100");
  assert.deepEqual(items[0], {id:"item",label:"item (3 credits)"});
});

test("dropdowns offer scoped IDs without job contents", async () => {
  for (const [name, path, kind] of [
    ["recent_jobs", "jobs?limit=100", "jobs"],
    ["active_monitors", "monitors", "monitors"],
  ]) {
    const step = app.triggers[name];
    assert.equal(step.display.hidden, true);
    const row = {
      id: "b".repeat(32),
      type: "crawl",
      url: "https://example.org/",
      status: "pending",
      result: "private",
    };
    const [option] = await step.operation.perform(mock(path, { [kind]: [row] }), bundle({}));
    assert.equal(option.id, row.id);
    assert.deepEqual(Object.keys(option), ["id", "label"]);
    assert.doesNotMatch(option.label, /private/);
  }
});
test("rejects invalid callback credentials before connecting", async () => {
  await assert.rejects(
    app.authentication.test({}, { authData: { webhookUrl: "http://example.org/" } }),
    /HTTPS/,
  );
});
test("auth uses the scope-free status endpoint", async () => {
  const z = mock("auth/status", { authenticated: true, scopes: ["search"] });
  assert.deepEqual(await app.authentication.test(z, bundle()), { scopes: "search" });
});
test("search preserves line items", async () => {
  const results = [{ title: "A", url: "https://example.org/", content: "Intro" }];
  const z = mock(
    "search",
    { request_id: "1", results },
    { query: "news", max_results: 3, search_depth: "basic" },
  );
  assert.deepEqual(await app.creates.search.operation.perform(z, bundle({ query: " news " })), {
    id: "1",
    results,
  });
});
test("extraction flattens Markdown", async () => {
  const url = "https://example.org/";
  const data = [{ url, title: null, content: { markdown: "# Hello" } }];
  const z = mock("extract", { request_id: "2", data }, { url, formats: ["markdown"] });
  assert.deepEqual(await app.creates.extract.operation.perform(z, bundle({ url })), {
    id: "2",
    title: "",
    url,
    markdown: "# Hello",
  });
});
test("invalid inputs fail before a request", async () => {
  await assert.rejects(
    app.creates.search.operation.perform({}, bundle({ query: "a", limit: 12 })),
    /limit/,
  );
  await assert.rejects(
    app.creates.extract.operation.perform({}, bundle({ url: "file:///tmp/a" })),
    /public/,
  );
});
test("HTTP errors reach the caller", async () => {
  const z = {
    request: async () => ({
      throwForStatus() {
        throw new Error("429");
      },
    }),
  };
  await assert.rejects(app.creates.search.operation.perform(z, bundle({ query: "news" })), /429/);
});

test("trigger sorts completed jobs by update time and returns metadata only", async () => {
  const jobs = [
    { id: "job_b", updated_at: "2026-01-01T12:00:00Z", result: { pages: [] } },
    { id: "job_a", updated_at: "2026-01-02T12:00:00Z" },
  ];
  const z = mock("jobs?status=succeeded&limit=100&type=crawl", { jobs });
  const items = await app.triggers.completed.operation.perform(z, bundle({ job_type: "crawl" }));
  assert.deepEqual(
    items.map((j) => j.id),
    ["job_a", "job_b"],
  );
  assert.equal("result" in items[1], false);
});

test("crawl uses explicit bounds", async () => {
  const url = "https://example.org/";
  const z = mock(
    "crawl",
    { job: app.creates.crawl.operation.sample },
    { url, max_pages: 2, formats: ["markdown"] },
  );
  const start = app.creates.crawl.operation.perform;
  assert.equal((await start(z, bundle({ url, max_pages: "2" }))).id, "job_example");
  await assert.rejects(start({}, bundle({ url, max_pages: 21 })), /maximum/);
});

test("job action returns serialized results and rejects paths", async () => {
  const get = app.creates.get_job.operation.perform;
  const z = mock("jobs/job_a", { job: { id: "job_a", result: { urls: [] } } });
  const job = await get(z, bundle({ job_id: "job_a" }));
  assert.deepEqual(JSON.parse(job.result_json), { urls: [] });
  await assert.rejects(get({}, bundle({ job_id: "../usage" })), /job ID/);
});
