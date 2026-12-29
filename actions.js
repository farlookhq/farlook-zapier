const { operations, prepare } = require("./request-builder");
const samples = require("./samples.json");

const keyFor = (name) => (name === "job" ? "get_job" : name);
const fieldFor = (name, key) => (name === "search" && key === "max_results" ? "limit" : key);
const title = (s) =>
  s
    .replaceAll("_", " ")
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bUrl\b/g, "URL")
    .replace(/\bId\b/g, "ID")
    .replace(/\bJson\b/g, "JSON");
const truth = (v) => v === true || v === "true";

function fields(name, def) {
  return Object.entries(def.fields).map(([key, f]) => {
    const input = {
      key: fieldFor(name, key),
      label: title(key),
      type: { int: "integer", str: "string", bool: "boolean", list: "text" }[f.type],
      required: f.required,
      helpText: f.help,
    };
    if (f.type === "list") input.helpText += " Enter one URL per line.";
    if (key === "job_id") input.dynamic = "recent_jobs.id.label";
    if (key === "monitor_id") input.dynamic = "active_monitors.id.label";
    if (name.startsWith("data_")) {
      if (key === "category") {
        input.dynamic = "catalog_categories.id.label";
        input.altersDynamicFields = true;
      }
      if (key === "platform") {
        input.dynamic = "catalog_platforms.id.label";
        input.altersDynamicFields = true;
      }
      if (key === "method") input.dynamic = "catalog_methods.id.label";
      if (key === "params_json") input.type = "text";
    }
    if (f.default != null) input.default = String(f.default);
    if (f.choices) input.choices = Object.fromEntries(f.choices.map((v) => [v, title(v)]));
    return input;
  });
}

function normalize(name, def, input) {
  const args = {};
  for (const [key, f] of Object.entries(def.fields)) {
    let value = input[fieldFor(name, key)];
    if (value == null || value === "") continue;
    if (f.type === "int" && typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
    if (f.type === "bool" && ["true", "false"].includes(value)) value = truth(value);
    if (f.type === "list" && typeof value === "string")
      value = value
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
    args[key] = value;
  }
  if (
    name === "search" &&
    (!Number.isInteger(args.max_results ?? 3) || args.max_results < 1 || args.max_results > 10)
  )
    throw new Error("Enter a search limit from 1 to 10.");
  if (name === "crawl" && (args.max_pages < 1 || args.max_pages > 20))
    throw new Error("Enter a maximum of 1 to 20 pages.");
  if (name === "job" && !/^[\w-]+$/.test(args.job_id ?? "")) throw new Error("Enter a valid job ID.");
  if (["extract", "crawl"].includes(name) && !args.options_json)
    args.options_json = '{"formats":["markdown"]}';
  return args;
}

function output(name, data) {
  if (name === "search")
    return {
      id: data.request_id,
      results: data.results,
      ...(data.content ? { content_json: JSON.stringify(data.content) } : {}),
    };
  if (name === "extract") {
    const page = data.data[0];
    if (!page) throw new Error("Farlook returned no page.");
    const advanced =
      Object.keys(page).some((k) => !["url", "title", "content"].includes(k)) ||
      Object.keys(page.content ?? {}).some((k) => k !== "markdown");
    return {
      id: data.request_id,
      title: page.title ?? "",
      url: page.url,
      markdown: page.content?.markdown ?? "",
      ...(advanced ? { page_json: JSON.stringify(page) } : {}),
    };
  }
  if (data.job) {
    const { result, error, ...job } = data.job;
    return {
      ...job,
      ...(name === "job"
        ? {
            result_json: result == null ? "" : JSON.stringify(result),
            error_json: error == null ? "" : JSON.stringify(error),
          }
        : {}),
      ...(name === "cancel_job" ? { cancelled: data.cancelled } : {}),
    };
  }
  return data.monitor ?? data;
}

function create(name, def) {
  const sample = output(name, samples[name]);
  const labels = {
    search: "Search the Web",
    extract: "Extract a Page",
    crawl: "Start Website Crawl",
    job: "Get Job Result",
  };
  return {
    key: keyFor(name),
    noun: title(name),
    display: {
      label: labels[name] ?? title(def.title).replace(" A ", " a "),
      description: def.description,
    },
    operation: {
      inputFields: fields(name, def),
      perform: async (z, bundle) => {
        const auth = bundle.authData;
        const params = normalize(name, def, bundle.inputData);
        const req = prepare(name, params, { ...auth, allowWrites: truth(auth.allowWrites) });
        const response = await z.request({
          ...req,
          redirect: "error",
          headers: {
            ...req.headers,
            Authorization: `Bearer ${auth.apiKey}`,
            "Content-Type": "application/json",
          },
        });
        response.throwForStatus();
        return output(name, response.data);
      },
      sample,
      outputFields: Object.keys(sample).map((key) => {
        const f = { key, label: title(key) };
        if (typeof sample[key] === "boolean") f.type = "boolean";
        if (typeof sample[key] === "number") f.type = "integer";
        if (Array.isArray(sample[key])) {
          f.list = true;
          const keys = {
            results:
              name === "search"
                ? ["title", "url", "content", "engine", "score"]
                : ["id", "url", "title", "text", "capturedAt", "summary"],
            statuses: ["id", "status", "source", "error"],
            jobs: ["id", "type", "status", "created_at", "updated_at", "credits_charged"],
            logs: ["request_id", "operation", "status_code", "credits", "duration_ms", "created_at"],
            monitors: ["id", "url", "interval_seconds", "status", "next_check_at"],
            changes: ["id", "at", "change"],
          }[key];
          if (keys) f.children = keys.map((k) => ({ key: k, label: title(k) }));
        } else if (sample[key] && typeof sample[key] === "object") f.dict = true;
        return f;
      }),
    },
  };
}
module.exports = Object.fromEntries(
  Object.entries(operations).map(([name, def]) => [keyFor(name), create(name, def)]),
);
