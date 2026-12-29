// Only routes declared in the public Farlook API can receive this connection's key.
const operations = require("./operations.json");

function page(value) {
  const url = typeof value === "string" && URL.parse(value);
  if (
    !url ||
    !/^https?:\/\/[^/?#\s@\\]+(?:[/?#][^\s\\]*)?$/i.test(value) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use a public HTTP(S) URL without credentials.");
  }
  return value;
}

function cutoff(value) {
  const iso = value.length === 10 ? `${value}T00:00:00.000Z` : value;
  if (
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.000Z$/.test(iso) ||
    !Number.isFinite(Date.parse(iso)) ||
    new Date(iso).toISOString() !== iso
  ) {
    throw new Error("Enter YYYY-MM-DD or a UTC capture timestamp.");
  }
  return iso;
}

function callback(settings) {
  if (
    !settings.webhookUrl?.startsWith("https://") ||
    typeof settings.webhookSecret !== "string" ||
    !/^[ -~]{32,128}$/.test(settings.webhookSecret)
  ) {
    throw new Error("Configure an HTTPS webhook and a 32–128 character signing secret.");
  }
  return { url: page(settings.webhookUrl), secret: settings.webhookSecret };
}

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function advanced(raw, allowed) {
  let obj;
  try {
    obj = JSON.parse(raw);
  } catch {
    throw new Error("Enter a JSON object for options.");
  }
  if (!isObject(obj) || Object.keys(obj).some((k) => !allowed.includes(k)))
    throw new Error("Unsupported options field.");
  const { formats } = obj;
  if (
    formats !== undefined &&
    (!Array.isArray(formats) ||
      !formats.length ||
      formats.some((v) => !["markdown", "html", "text"].includes(v)) ||
      new Set(formats).size !== formats.length)
  ) {
    throw new Error("Choose distinct formats from markdown, html and text.");
  }
  if ("schema" in obj && !isObject(obj.schema)) throw new Error("Provide a JSON Schema object.");
  if ("include_raw_html" in obj && typeof obj.include_raw_html !== "boolean")
    throw new Error("Expected a boolean for include_raw_html.");
  for (const k of ["summary", "highlights"]) {
    if (k in obj && typeof obj[k] !== "boolean" && !isObject(obj[k]))
      throw new Error(`Invalid ${k} settings.`);
  }
  if ("schema" in obj && "summary" in obj) throw new Error("Choose schema or summary.");
  for (const key of ["summary", "highlights"]) {
    const cfg = obj[key];
    if (!isObject(cfg)) continue;
    const allowed = key === "summary" ? ["query", "schema"] : ["query", "semantic", "maxCharacters"];
    if (Object.keys(cfg).some((k) => !allowed.includes(k))) throw new Error("Invalid analysis field.");
    if (
      "query" in cfg &&
      (typeof cfg.query !== "string" || [...cfg.query].length > 300 || /[\x00-\x1f]/.test(cfg.query))
    )
      throw new Error("Use a single line of at most 300 characters for analysis.");
    if ("schema" in cfg && !isObject(cfg.schema)) throw new Error("Expected a summary schema object.");
    if ("semantic" in cfg && typeof cfg.semantic !== "boolean")
      throw new Error("Expected a boolean for semantic.");
    if (
      "maxCharacters" in cfg &&
      (!Number.isInteger(cfg.maxCharacters) || cfg.maxCharacters < 1 || cfg.maxCharacters > 5000)
    )
      throw new Error("Use 1 to 5000 characters for highlights.");
  }
  return obj;
}

function prepare(name, input, settings = {}) {
  if (!Object.hasOwn(operations, name)) throw new Error("Unsupported operation.");
  const { fields, method, extra, write } = operations[name];
  if (write && !(settings.allowWrites === true && input.confirm === true)) {
    throw new Error("Operator permission and explicit confirmation are required.");
  }
  if (Object.keys(input).some((key) => !Object.hasOwn(fields, key)))
    throw new Error("Unknown operation input.");
  let path = operations[name].path;
  const headers = {};
  let data = {};
  for (const [key, f] of Object.entries(fields)) {
    let value = input[key] ?? f.default;
    if (typeof value === "string") value = value.trim();
    if (value == null || value === "") {
      if (f.required) throw new Error(`Missing ${key}.`);
      continue;
    }
    if (f.type === "str" && typeof value !== "string") throw new Error(`Expected text: ${key}.`);
    if (
      f.type === "int" &&
      (!Number.isSafeInteger(value) || value < f.bounds[0] || value > f.bounds[1])
    ) {
      throw new Error(`Enter an integer from ${f.bounds[0]} to ${f.bounds[1]} for ${key}.`);
    }
    if (f.type === "bool" && typeof value !== "boolean") throw new Error(`Expected boolean: ${key}.`);
    if (f.choices && !f.choices.includes(value)) throw new Error(`Invalid ${key}.`);
    switch (key) {
      case "platform":
      case "method":
        if (path.includes(`{${key}}`)) {
          const pattern = key === "platform" ? /^[a-z][a-z0-9_]{0,39}$/ : /^[a-z][a-z0-9_]{0,79}$/;
          if (!pattern.test(value)) throw new Error("Invalid Data identifier.");
          path = path.replace(`{${key}}`, value);
        } else data[key] = value;
        break;
      case "params_json":
        try {
          data = JSON.parse(value);
        } catch {
          throw new Error("Invalid Data JSON.");
        }
        if (!data || typeof data !== "object" || Array.isArray(data))
          throw new Error("Data input must be an object.");
        break;
      case "confirm":
        break;
      case "job_id":
      case "monitor_id":
        if (!(key === "job_id" ? /^[\w-]+$/ : /^[a-f0-9]{32}$/).test(value))
          throw new Error(`Invalid ${key}.`);
        path = path.replace("{id}", value);
        break;
      case "idempotency_key":
        if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value))
          throw new Error("Invalid idempotency key.");
        headers["Idempotency-Key"] = value;
        break;
      case "options_json":
        Object.assign(data, advanced(value, extra));
        break;
      case "url":
        data.url = page(value);
        break;
      case "urls":
      case "ids":
        if (
          !Array.isArray(value) ||
          !value.length ||
          value.length > (key === "urls" ? 20 : 10) ||
          (key === "urls" && new Set(value).size !== value.length)
        )
          throw new Error("Invalid URL list.");
        data[key] = value.map(page);
        break;
      case "snapshot_as_of":
      case "compare_as_of":
        cutoff(value);
        data[key === "snapshot_as_of" ? "snapshotAsOf" : "compareAsOf"] = value;
        break;
      case "job_type":
        data.type = value;
        break;
      case "format":
        data.formats = [value];
        break;
      case "send_alerts":
        if (value) {
          const alerts = {};
          if (settings.email) alerts.email = settings.email;
          if (settings.slack) {
            if (!settings.slack.startsWith("https://hooks.slack.com/"))
              throw new Error("Invalid Slack destination.");
            alerts.slack = settings.slack;
          }
          if (settings.webhookUrl || settings.webhookSecret) alerts.webhook = callback(settings);
          if (!Object.keys(alerts).length) throw new Error("Configure an alert destination first.");
          data.alerts = alerts;
        }
        break;
      default:
        if (key === "cursor" && !/^[1-9]\d{0,18}$/.test(value)) throw new Error("Invalid cursor.");
        if (key === "query" && name === "research" && [...value].length > 4000)
          throw new Error("Research accepts up to 4,000 characters.");
        data[key] = value;
    }
  }
  if (name === "register_webhook") Object.assign(data, callback(settings));
  if (name === "rewind") {
    const fmt = data.formats?.[0] ?? "timeline";
    data.formats = fmt === "markdown_html" ? ["markdown", "html"] : [fmt];
    if (
      (fmt !== "timeline" && !data.snapshotAsOf) ||
      (fmt === "diff") !== !!data.compareAsOf ||
      (fmt === "diff" && cutoff(data.snapshotAsOf) >= cutoff(data.compareAsOf))
    ) {
      throw new Error(
        "Use an optional cutoff for timeline, two ordered dates for diff or one date for a snapshot.",
      );
    }
  }
  if (
    ("summary" in data || "highlights" in data) &&
    ((name === "rewind" && data.formats[0] !== "markdown") || (name === "extract" && !data.snapshotAsOf))
  ) {
    throw new Error("Analysis requires a Markdown capture.");
  }
  const query = method === "GET" && Object.keys(data).length ? "?" + new URLSearchParams(data) : "";
  return {
    url: `https://farlook.dev/v1${path}${query}`,
    method,
    headers,
    body: method === "POST" && (name === "data_call" || Object.keys(data).length) ? JSON.stringify(data) : undefined,
  };
}
module.exports = { operations, prepare, callback };
