# toutiao-ops MCP Service

A local stdio MCP server that exposes the existing `cli/` capabilities to an AI client. It does not replace the Playwright CLI or move browser sessions to a server.

## Requirements

- Node.js 22.13+
- Existing repository checkout with `cli/`
- A Toutiao creator account logged in locally

## Install and run

From the repository root:

```bash
cd cli
npm install
npx playwright install chromium

cd ../mcp-service
npm install
npm start
```

The MCP server communicates over stdio. Do not run it in a terminal that is also being used for interactive CLI output.

## MCP client configuration

Example configuration for an MCP client that supports stdio:

```json
{
  "mcpServers": {
    "toutiao-ops": {
      "command": "node",
      "args": ["/absolute/path/to/toutiao-ops/mcp-service/src/server.js"],
      "env": {
        "TOUTIAO_CLI_TIMEOUT_MS": "120000"
      }
    }
  }
}
```

Use an absolute path on the local computer. The service starts the repository's `cli/index.js` as a child process and inherits the local user's home directory, so the existing account sessions under `~/.toutiao-ops/accounts/` are reused.

Optional environment variables:

- `TOUTIAO_CLI_ENTRY`: override the CLI entry file.
- `TOUTIAO_CLI_TIMEOUT_MS`: command timeout in milliseconds (default 120000).
- `NODE_BINARY`: override the Node executable.

## Exposed tools

### Read-only operations

- `toutiao_accounts_list`
- `toutiao_auth_check`
- `toutiao_get_inspiration`
- `toutiao_list_content`
- `toutiao_list_comments`
- `toutiao_analytics_works`
- `toutiao_analytics_fans`
- `toutiao_analytics_income`
- `toutiao_analytics_content_detail`

### Draft staging (not public publishing)

- `toutiao_stage_article_draft`
- `toutiao_stage_video_draft`
- `toutiao_stage_weitoutiao_draft`

All staging tools pass the existing CLI's `--draft` option. Their intended outcome is a draft in the creator platform, never a public post. The human creator must review the draft and perform the final publish action manually.

Comment listing is read-only in this first release. There is no comment-reply, comment-like, or public-publish MCP tool.

## Safety and operational boundaries

- Account sessions and browser data remain local; cookies are not returned by MCP tools.
- Arguments are passed to Node using `execFile` argv arrays, not a shell command string.
- Use a dedicated local OS account/profile if multiple people share the computer.
- Draft tools can upload files and create platform drafts, so invoke them only when the user requests that action.
- Never treat a successful draft save as a successful public publication.
- Platform UI/API changes can break the underlying CLI; validate login and each operation against the live account before relying on it.
