const { version: platformVersion } = require("zapier-platform-core");
const { version } = require("./package.json");

async function request(z, bundle, path, body) {
  const response = await z.request({
    url: `https://farlook.dev/v1/${path}`,
    method: body ? "POST" : "GET",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${bundle.authData.apiKey}`,
      "Content-Type": "application/json",
    },
    ...(body && { body: JSON.stringify(body) }),
  });
  response.throwForStatus();
  return response.data;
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
  id: "job_example",
  type: "crawl",
  status: "succeeded",
  created_at: "2026-09-24T12:00:00Z",
  updated_at: "2026-09-24T12:01:00Z",
  credits_charged: 2,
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
    inputFields: [
      {
        key: "job_type",
        label: "Job Type",
        choices: { crawl: "Crawl", research: "Research", map: "Map", batch_extract: "Batch Extract" },
        helpText: "Leave blank to watch all successful jobs. Requires jobs permission.",
      },
    ],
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

// Editor-only dropdowns expose identifiers and labels, never job results or alert destinations.
function dropdown(key, jobs) {
  const noun = jobs ? "Job" : "Monitor";
  return {
    key,
    noun,
    display: {
      hidden: true,
      label: jobs ? "Recent Jobs" : "Active Monitors",
      description: `Lists ${noun.toLowerCase()} IDs for the editor.`,
    },
    operation: {
      type: "polling",
      perform: async (z, bundle) => {
        const result = await request(z, bundle, jobs ? "jobs?limit=100" : "monitors");
        return (jobs ? result.jobs : result.monitors).map((row) => ({
          id: row.id,
          label: `${jobs ? row.type : row.url} (${row.status}) · ${row.id}`,
        }));
      },
      sample: {
        id: jobs ? "job_example" : "b".repeat(32),
        label: jobs ? "crawl (pending)" : "https://example.org/ (pending)",
      },
      outputFields: [
        { key: "id", label: `${noun} ID` },
        { key: "label", label: "Label" },
      ],
    },
  };
}

module.exports = {
  version,
  platformVersion,
  flags: { cleanInputData: false },
  authentication: {
    type: "custom",
    fields: [
      {
        key: "apiKey",
        label: "Farlook API Key",
        type: "password",
        required: true,
        helpText:
          "Create a [scoped API key](https://farlook.dev/dashboard/keys). Enter the key without Bearer.",
      },
      {
        key: "allowWrites",
        label: "Allow confirmed changes",
        type: "boolean",
        required: false,
        default: "false",
        helpText:
          "Allow confirmed changes to [jobs](https://farlook.dev/docs/jobs) and [monitors](https://farlook.dev/docs/monitors).",
      },
      {
        key: "webhookUrl",
        label: "Webhook URL",
        type: "password",
        required: false,
        helpText:
          "Use a public HTTPS endpoint you control for [job callbacks](https://farlook.dev/docs/jobs).",
      },
      {
        key: "webhookSecret",
        label: "Webhook signing secret",
        type: "password",
        required: false,
        helpText:
          "Use 32 to 128 random printable characters for [signed callbacks](https://farlook.dev/docs/jobs).",
      },
      {
        key: "email",
        label: "Verified alert email",
        type: "string",
        required: false,
        helpText:
          "A verified workspace member can receive [monitor alerts](https://farlook.dev/docs/monitors).",
      },
      {
        key: "slack",
        label: "Slack webhook URL",
        type: "password",
        required: false,
        helpText:
          "Use an incoming Slack webhook for [monitor alerts](https://farlook.dev/docs/monitors).",
      },
    ],
    test: async (z, bundle) => {
      if (bundle.authData.webhookUrl || bundle.authData.webhookSecret) {
        require("./request-builder").callback(bundle.authData);
      }
      const { authenticated, scopes } = await request(z, bundle, "auth/status");
      if (!authenticated) throw new Error("Check the Farlook API key.");
      return { scopes: scopes.join(", ") };
    },
    connectionLabel: "Permissions: {{bundle.inputData.scopes}}",
  },
  creates: require("./actions"),
  triggers: {
    completed,
    recent_jobs: dropdown("recent_jobs", true),
    active_monitors: dropdown("active_monitors", false),
  },
};
