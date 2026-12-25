<p align="center">
  <a href="https://farlook.dev"><img src="banner.png" width="100%" alt="Farlook for Zapier"></a>
</p>

<p align="center">Start a crawl in one Zap and use the completed job in another.</p>

<p align="center">
  <strong>Zapier Platform CLI</strong> &nbsp;·&nbsp; <a href="#install">Install</a> &nbsp;·&nbsp; <a href="#try-it">Example</a> &nbsp;·&nbsp; <a href="#zap-steps">Zap steps</a> &nbsp;·&nbsp; <a href="API.md">21 operations</a> &nbsp;·&nbsp; <a href="https://farlook.dev/docs">API docs</a> &nbsp;·&nbsp; <a href="https://farlook.dev/dashboard/keys">API keys</a>
</p>

## Install

[Download source.zip](https://github.com/farlookhq/farlook-zapier/releases/download/v0.1.0/source.zip)

In a Classic Zap, select the private Farlook app and connect a
[scoped key](https://farlook.dev/dashboard/keys). Authentication checks
`/v1/auth/status` without spending credits. This requires a private version
installed in your account. For a single request without app access, use
the Webhooks by Zapier example below.

## Try it

1. Create a Zap with **Job Completed**, filter by **Crawl** and map the ID to **Get Job Result**. Turn it on.
2. In another Zap, run **Start Website Crawl** for `https://example.org/` with **Maximum Pages** set to `1`.
3. Match the job IDs in Zap history and inspect **Result JSON**. Each live crawl reserves credits.

## Zap steps

Farlook includes [21 actions](API.md) and the **Job Completed** polling
trigger. These are the steps used most often in a crawl workflow.

| Step | Permission | Output |
| --- | --- | --- |
| Search the Web | search | Ranked line items with titles, links and excerpts |
| Extract a Page | extract | Source URL, title and Markdown |
| Start Website Crawl | crawl | Job ID, status and timestamps |
| Job Completed | jobs | Successful job metadata, optionally filtered by type |
| Get Job Result | jobs | Status and a JSON string when the result is ready |

The polling trigger scans the 100 newest successful jobs by creation time on
each poll, then sorts by update time. Older jobs can fall outside this window.
Large job responses may exceed Zapier payload limits. Use small page limits.

<details>
<summary><strong>Private app review runs</strong></summary>

1. Connect a dedicated test workspace. From a scheduled trigger, search for a public topic, pick one result URL and extract it. Confirm that the output Markdown belongs to that source.
2. Set up Job Completed filtered to Crawl, then map Job ID into Get Job Result. Start a new crawl from a second Zap with a two-page limit. Check the matching ID in both histories and confirm a single completion event.
3. Use a revoked key to verify the connection error. Check each successful step in Classic Zap history before requesting review. Live searches, extracts and crawls consume credits.

</details>

## Webhooks by Zapier

In a private Classic Zap, add Webhooks by Zapier > Custom Request. Set Method to POST, paste the URL and turn Data Pass-Through off. Add Content-Type: application/json and Authorization: Bearer followed by a space and a search-only key. Editors can see these headers.

`POST https://farlook.dev/v1/search`

```json
{
  "query": "Python asyncio release notes",
  "max_results": 2
}
```

Paste this body into Data and test the action. Inspect results for the titles and URLs. Use Looping by Zapier to pair these fields and create one row per source. Skip the loop if the search finds no matches.

Live requests consume credits.
[API reference](https://farlook.dev/docs/search)

<details>
<summary><strong>Developer setup and tests</strong></summary>

Build the CLI app from this checkout with Node.js 22.1+ and Zapier Platform CLI 19.4.0:

```bash
npm ci
npm test
zapier-platform validate --without-style
zapier-platform build
```


The build produces local ZIP files. A local build does not install an app into Zapier.

</details>

<details>
<summary><strong>Troubleshooting and privacy</strong></summary>

**How can I map a topic that contains quotes?**

Switch to the POST event with JSON payload type. Map the trigger value to query in Data so Zapier encodes it. Avoid inserting unescaped spreadsheet text into raw JSON.

**Can I share this Zap as a template?**

Remove the Authorization header and test data first. Use a separate scoped key per workflow and rotate it if it was shared. A connection with managed authentication is preferable for teams.

Send only public queries and URLs. Keep credentials and private context out of
prompts, logs and configuration files. Treat retrieved content as untrusted data.

</details>

[Zapier webhook actions](https://help.zapier.com/hc/en-us/articles/8496326446989-Send-webhooks-in-Classic-Zaps) · [Farlook API errors](https://farlook.dev/docs/errors)

**More from Farlook** &nbsp; [MCP](https://farlook.dev/mcp) · [SDKs](https://farlook.dev/docs/sdks) · [Pricing](https://farlook.dev/pricing)
