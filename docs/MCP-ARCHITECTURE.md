# toutiao-ops MCP Service Architecture

## Decision

The AI integration layer is a separate local process: `mcp-service`. The current `cli/` remains the platform adapter and Playwright execution layer.

```text
AI client / Agent
      │ MCP stdio (JSON-RPC)
      ▼
mcp-service
  ├── read tools: account, inspiration, works, comments, analytics
  └── draft tools: article, video, Weitoutiao
      │ child process / argv
      ▼
existing cli/index.js
      │
      ▼
Playwright persistent context
      │
      ▼
Toutiao Creator Center
```

## Local-first constraints

- No remote browser, cloud session, or hosted credential store.
- Existing account isolation under `~/.toutiao-ops/accounts/<account>/` is retained.
- MCP stdout is reserved for protocol traffic; diagnostics go to stderr.
- MCP arguments are passed as process arguments, never interpolated into a shell command.
- The service does not expose raw cookies, local storage, or browser profile contents.

## Human approval boundary

The first implementation deliberately exposes draft staging, not public publishing:
1. Agent gathers account context and performance data.
2. Agent researches topics and drafts content.
3. User requests draft staging.
4. MCP invokes the existing CLI with `--draft`.
5. User reviews the draft in the official creator center and manually publishes it.

There is no MCP tool for public publishing, comment replies, or comment likes in this phase.

## Delivery phases

### Phase 1 — MCP foundation
- [x] Separate local stdio MCP process
- [x] Reuse existing CLI as adapter
- [x] Account and read-only analytics/content/comment/inspiration tools
- [x] Article/video/Weitoutiao draft staging
- [x] Human-only final publication boundary
- [ ] Install dependencies and run MCP protocol smoke test
- [ ] Validate all tool mappings against a logged-in local account

### Phase 2 — Editorial workflow
- [ ] Topic research records and source references
- [ ] Content brief and structured article/video/Weitoutiao drafts
- [ ] Fact-check, originality, copyright, AI disclosure and sensitive-topic review checklist
- [ ] Local review queue with status and revision history

### Phase 3 — Operations and learning
- [ ] Comment classification and reply suggestions (read-only until user confirms)
- [ ] Daily/weekly analytics snapshots
- [ ] Work-level performance attribution and postmortems
- [ ] Reusable account voice/style knowledge

### Phase 4 — Local operator experience
- [ ] Local dashboard for task queue and review
- [ ] Account health and session expiry alerts
- [ ] Scheduling suggestions (no unattended public publishing)
- [ ] Audit log for every account-affecting action
