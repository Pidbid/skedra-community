# MCP for self-hosted Skedra

Skedra includes 23 MCP tools for creating, reading and editing boards, canvas elements, Kanban plans, Gantt timelines and diagrams. Changes remain native, editable board content.

## Remote connection through OAuth

Use the endpoint on your own installation:

```text
https://YOUR-SKEDRA-INSTANCE/api/mcp
```

Add this URL as a Streamable HTTP server in your MCP client. Sign in to your Skedra instance and approve the requested scopes. OAuth discovery and authorization are served by that same installation.

The public documentation domain does not provide an MCP server. Replace examples with your actual server address.

## Local stdio adapter

Build the MCP package in a source checkout:

```bash
pnpm install
pnpm --filter @skedra/mcp build
```

Create an API key in **Settings > API Keys & MCP** on your instance. Use the generated client configuration there, or configure the local adapter:

```json
{
  "mcpServers": {
    "skedra": {
      "command": "node",
      "args": ["/absolute/path/to/skedra-community/apps/mcp/dist/index.js"],
      "env": {
        "SKEDRA_API_URL": "http://localhost:3000/api/v1",
        "SKEDRA_MCP_WEB_URL": "https://boards.example.org/skedra"
      }
    }
  }
}
```

Use the actual absolute path and instance URL. Supply `SKEDRA_API_KEY` separately through the client's secret store or the adapter's environment. For remote connections, use HTTPS.

## Board links

`create_board`, `get_board` and `list_boards` return a link for each board. Set the optional `SKEDRA_MCP_WEB_URL` on the stdio adapter or HTTP MCP server to the browser-facing base URL, including any reverse proxy prefix. The example above produces `https://boards.example.org/skedra/board/<id>` even though the API runs on localhost.

The explicit web URL takes priority over a trusted `APP_URL` on the HTTP server. Without a trusted web base, MCP returns `/board/<id>`; resolve it against the installation's web base, preserving its prefix. Do not infer the browser address from `SKEDRA_API_URL` or request headers.

A board link does not enable public sharing or grant access. Never put API keys, OAuth tokens or E2EE keys in the web base or ordinary board links.

## Permissions and encryption

API keys and OAuth grants use explicit scopes. Board membership and access rules are checked on the server. Removing subscriptions does not remove authentication, permissions or key scope checks.

Use server-encrypted boards for ordinary agent workflows. End-to-end encrypted boards require a separate board key for canvas operations; OAuth access alone does not provide it. The MCP process handles the key and plaintext, and the client can see tool inputs and results. Only use trusted clients and servers. Keep keys out of prompts and logs, including the separate key returned when creating an E2EE board.

## Example prompts

- Create a project board with To do, Doing and Done Kanban columns.
- Read my architecture board and add a sequence diagram for sign-in.
- Add a Gantt timeline with explicit dates and dependencies.
- Summarize recent activity on a board I can access.

Ask the agent to read back the canvas after writing and use board IDs and links returned by your installation.

## Canvas tool calls

These JSON arguments use fictional IDs. Start with `list_boards` (`{}`), then call `get_board_canvas_state` with the selected `boardId` to find existing elements and free space. Replace all example IDs with your own.

**Card with title, multiline Chinese body and three layers** — `add_board_elements`:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "elements": [
    {"type":"rectangle","x":40,"y":60,"width":260,"height":144,"fill":"#e0f2fe","zIndex":-1},
    {"type":"rectangle","x":52,"y":72,"width":236,"height":40,"fill":"#bae6fd"},
    {"type":"text","x":64,"y":78,"width":212,"height":32,"text":"Review","fontSize":20,"fontWeight":"bold","zIndex":1},
    {"type":"text","x":64,"y":124,"width":212,"height":64,"text":"确认需求\n安排评审","fontSize":18,"zIndex":1}
  ]
}
```

`x` and `y` locate the unrotated box's top-left corner relative to canvas `(0,0)`, not the viewport. Right and down are positive. Allow room for each line of text. `zIndex` sorts only this new batch, back to front; omitted values default to `0` and ties keep request order. Use `reorder_board_elements` for existing layers.

**Horizontal and vertical arrows plus an elbow connector** — `add_board_elements`:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "elements": [
    {"type":"arrow","x":320,"y":120,"width":100,"height":1,"points":[[0,0],[100,0]],"arrowMode":"straight","arrowHeadEnd":"arrow"},
    {"type":"arrow","x":170,"y":224,"width":1,"height":80,"points":[[0,0],[0,80]],"arrowMode":"straight","arrowHeadEnd":"arrow"},
    {"type":"arrow","x":320,"y":180,"width":120,"height":80,"points":[[0,0],[60,0],[60,80],[120,80]],"arrowMode":"elbow","arrowHeadEnd":"arrow"}
  ]
}
```

Both dimensions must be positive. Each point is a local `[dx,dy]` offset from `(x,y)`, so the first arrow ends at canvas `(420,120)`. Omitting points on a new line or arrow generates `[0,0]` to `[width,height]`, not an axis-aligned path.

**Group two elements inside an existing frame** — `edit_board_elements`:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "edits": [
    {"elementId":"shape-a","changes":{"groupId":"review-pair","frameId":"frame-a","x":520,"y":100}},
    {"elementId":"label-a","changes":{"groupId":"review-pair","frameId":"frame-a","x":532,"y":112}}
  ]
}
```

A shared `groupId` lets users select and move the pair together. `frameId` identifies the containing frame, not a group or a new coordinate origin. Use canvas coordinates for each member.

**Batch add vs. batch edit:** `elements` creates 1–100 new elements above existing content. Repeating the call creates duplicates. To change existing content, read back the IDs and send 1–100 `edits` in one atomic call, specifying only the fields to change. Read back the canvas after writing.
