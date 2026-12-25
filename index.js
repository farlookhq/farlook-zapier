const { version: platformVersion } = require("zapier-platform-core");
const { version } = require("./package.json");

async function request(z, bundle, path, body) {
  const response = await z.request({
    url: `https://farlook.dev/v1/${path}`,
    method: body ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${bundle.authData.apiKey}`,
      "Content-Type": "application/json",
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  response.throwForStatus();
  return response.data;
}

const search = {
  key: "search",
  noun: "Search",
  display: {
    label: "Search the Web",
    description: "Finds public sources and returns titles, links and excerpts.",
  },
  operation: {
    inputFields: [
      { key: "query", label: "Search Query", required: true },
      { key: "limit", label: "Maximum Results", type: "integer", default: "3" },
    ],
    perform: async (z, bundle) => {
      const query = bundle.inputData.query.trim();
      const max_results = Number(bundle.inputData.limit ?? 3);
      if (!query || !Number.isInteger(max_results) || max_results < 1 || max_results > 10) {
        throw new Error("Enter a query and a limit between 1 and 10.");
      }
      const { request_id, results } = await request(z, bundle, "search", { query, max_results });
      return { id: request_id, results };
    },
    sample: {
      id: "search_example",
      results: [{ title: "Example Domain", url: "https://example.org/", content: "Example" }],
    },
    outputFields: [
      { key: "id", label: "Request ID" },
      { key: "results", label: "Results", children: [
        { key: "title", label: "Title" }, { key: "url", label: "URL" }, { key: "content", label: "Excerpt" },
      ] },
    ],
  },
};

const extract = {
  key: "extract",
  noun: "Page",
  display: {
    label: "Extract a Page",
    description: "Reads a public page and returns its Markdown.",
  },
  operation: {
    inputFields: [{ key: "url", label: "Public Page URL", required: true }],
    perform: async (z, bundle) => {
      const url = publicUrl(bundle.inputData.url);
      const { request_id, data } = await request(z, bundle, "extract", {
        url, formats: ["markdown"],
      });
      if (!data.length) throw new Error("Farlook returned no page.");
      const [page] = data;
      return { id: request_id, url: page.url, title: page.title ?? "", markdown: page.content.markdown };
    },
    sample: {
      id: "extract_example", url: "https://example.org/", title: "Example Domain", markdown: "# Example Domain",
    },
    outputFields: [
      { key: "id", label: "Request ID" }, { key: "url", label: "Source URL" },
      { key: "title", label: "Page Title" }, { key: "markdown", label: "Page Markdown" },
    ],
  },
};

function publicUrl(value) {
  const url = URL.parse(value);
  if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new Error("Use a public HTTP or HTTPS URL without credentials.");
  }
  return url.href;
}

const jobFields = [
  { key: "id", label: "Job ID" },
  { key: "type", label: "Job Type" },
  { key: "status", label: "Status" },
  { key: "created_at", label: "Created At", type: "datetime" },
  { key: "updated_at", label: "Updated At", type: "datetime" },
  { key: "credits_charged", label: "Credits Charged", type: "integer" },
];

const sampleJob = {
  id: "job_example", type: "crawl", status: "succeeded",
  created_at: "2026-09-24T12:00:00Z", updated_at: "2026-09-24T12:01:00Z", credits_charged: 2,
};

function metadata(job) {
  return Object.fromEntries(jobFields.map(({ key }) => [key, job[key]]));
}

const completed = {
  key: "completed",
  noun: "Job",
  display: { label: "Job Completed", description: "Triggers when a background job succeeds." },
  operation: {
    type: "polling",
    inputFields: [{
      key: "job_type", label: "Job Type",
      choices: { crawl: "Crawl", research: "Research", map: "Map", batch_extract: "Batch Extract" },
      helpText: "Leave blank to watch all successful jobs. Requires jobs permission.",
    }],
    perform: async (z, bundle) => {
      const params = new URLSearchParams({ status: "succeeded", limit: "100" });
      if (bundle.inputData.job_type) params.set("type", bundle.inputData.job_type);
      const { jobs } = await request(z, bundle, `jobs?${params}`);
      return jobs.map(metadata).sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));
    },
    sample: sampleJob,
    outputFields: jobFields,
  },
};

const crawl = {
  key: "crawl",
  noun: "Crawl",
  display: { label: "Start Website Crawl", description: "Starts a bounded website crawl and returns its job ID." },
  operation: {
    inputFields: [
      { key: "url", label: "Start URL", required: true },
      { key: "max_pages", label: "Maximum Pages", type: "integer", required: true, default: "3",
        helpText: "Choose 1–20 pages. A test starts a real crawl and reserves credits." },
    ],
    perform: async (z, bundle) => {
      const url = publicUrl(bundle.inputData.url);
      const max_pages = Number(bundle.inputData.max_pages);
      if (!Number.isInteger(max_pages) || max_pages < 1 || max_pages > 20) {
        throw new Error("Enter a maximum of 1 to 20 pages.");
      }
      const { job } = await request(z, bundle, "crawl", { url, max_pages, formats: ["markdown"] });
      return metadata(job);
    },
    sample: { ...sampleJob, status: "pending", credits_charged: 0 },
    outputFields: jobFields,
  },
};

const getJob = {
  key: "get_job",
  noun: "Job",
  display: { label: "Get Job Result", description: "Retrieves a job's status and its result when available." },
  operation: {
    inputFields: [{ key: "job_id", label: "Job ID", required: true }],
    perform: async (z, bundle) => {
      const id = bundle.inputData.job_id.trim();
      if (!/^[a-zA-Z0-9_-]+$/.test(id)) throw new Error("Enter the job ID returned by Farlook.");
      const { job } = await request(z, bundle, `jobs/${id}`);
      return { ...metadata(job), result_json: job.result == null ? "" : JSON.stringify(job.result) };
    },
    sample: { ...sampleJob, result_json: '{"pages":[]}' },
    outputFields: [...jobFields, { key: "result_json", label: "Job Result (JSON)" }],
  },
};

module.exports = {
  version, platformVersion,
  authentication: {
    type: "custom",
    fields: [{ key: "apiKey", label: "Farlook API Key", type: "password", required: true }],
    test: async (z, bundle) => {
      const { authenticated, scopes } = await request(z, bundle, "auth/status");
      if (!authenticated) throw new Error("Check the Farlook API key.");
      return { scopes: scopes.join(", ") };
    },
    connectionLabel: "Permissions: {{bundle.inputData.scopes}}",
  },
  creates: { search, extract, crawl, get_job: getJob },
  triggers: { completed },
};
