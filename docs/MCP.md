# MCP for self-hosted Skedra

Skedra includes 33 MCP tools: 26 general board, canvas, diagram, access and rendering tools plus 7 layout tools. Changes remain native, editable board content. Screenshots, measurements and layout validation are read-only.

| Task | Tools |
| --- | --- |
| Manage boards | `list_boards`, `get_board`, `create_board`, `update_board`, `archive_board`, `list_archived_boards`, `restore_board`, `permanent_delete_board` |
| Read and edit the canvas | `get_board_canvas_state`, `add_board_elements`, `edit_board_elements`, `reorder_board_elements` |
| Check the layout | `measure_text`, `measure_elements`, `get_board_screenshot` |
| Plan work | `create_kanban_board`, `create_gantt_chart`, `list_gantt_charts`, `edit_gantt_chart` |
| Diagram a sequence | `create_sequence_diagram`, `list_sequence_diagrams`, `edit_sequence_diagram` |
| Manage access and review activity | `list_board_team_roles`, `invite_board_member`, `list_activity`, `list_board_activity` |
| Arrange canvas content | `validate_board_layout`, `align_elements`, `distribute_elements`, `fit_container`, `move_group`, `duplicate_group`, `auto_layout` |

## Layout tools

The seven layout tools operate on native canvas elements and use the same board permissions and encryption rules as the other canvas tools. Read `get_board_canvas_state` first and pass element, group and frame IDs returned for that board; IDs are never resolved across boards.

`validate_board_layout` is read-only. It checks a proposed layout selection and returns validation issues without writing. The other six tools are mutations. Each accepts `dryRun`; with `dryRun: true` it computes and returns the proposed changes and validation issues without appending a board update. With `dryRun: false` (the default), a valid request is applied as one atomic board mutation. A failed validation writes nothing—there is no partial alignment, move, copy or auto-layout.

Locked elements are never changed. If a requested selection includes a locked element, the operation reports a locking validation issue and leaves that element untouched; elements outside the selection are untouched as well. A dry run is therefore safe for previewing an operation, including on E2EE boards (supply `e2eeKey` when required). Mutation results identify the changed elements and update; they do not expose IDs from another board.

Validation issues identify the affected element or group when available and include an issue `type`, `severity` (`warning` or `error`), `elementIds`, and a human-readable `message`; some checks also include `overflowPx`, `suggestion` or `uncertain`. The current issue types are `text_overflow`, `text_overlap`, `frame_bounds`, `connector_crossing`, `insufficient_spacing` and `contrast`. `minSpacing` and `minContrast` can tune the spacing and contrast checks. Treat returned issues as authoritative rather than applying a partial result.

### Tool operations

- `align_elements` aligns the selected elements or groups to an `alignment` edge (`top`, `bottom`, `left`, `right`, `horizontal-center` or `vertical-center`).
- `distribute_elements` distributes three or more selected elements or groups evenly on the requested horizontal or vertical axis while preserving the outer bounds.
- `fit_container` fits selected content to a containing frame or container using the requested padding; it validates the container and selection before changing positions.
- `move_group` moves a selected group by a canvas-coordinate delta. The group membership is preserved.
- `duplicate_group` duplicates a selected group with a canvas-coordinate offset, creating new element IDs in the same board.
- `auto_layout` lays out the requested elements/groups using the selected layout mode and spacing options. It is the only layout tool that computes positions for a whole arrangement; preview it with `dryRun` before committing.

### Auto-layout example

First inspect the board and select the IDs you want to arrange. Then preview a vertical arrangement:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "elementIds": ["step-a", "step-b", "step-c"],
  "direction": "vertical",
  "gap": 32,
  "dryRun": true
}
```

If the returned validation issues are empty, repeat the same request with `dryRun: false` to append the single atomic mutation. For example, a horizontal row can be committed as:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "elementIds": ["step-a", "step-b", "step-c"],
  "direction": "horizontal",
  "gap": 24,
  "dryRun": false
}
```

For a flow-style arrangement, use the operation's supported mode and spacing fields from the tool schema; do not infer a new coordinate origin from a frame or group.

## Remote connection through OAuth

Use the endpoint on your own installation:

```text
https://YOUR-SKEDRA-INSTANCE/api/mcp
```

Add this URL as a Streamable HTTP server in your MCP client. Sign in to your Skedra instance and approve the requested scopes. OAuth discovery and authorization are served by that same installation.

The public documentation domain does not provide an MCP server. Replace examples with your actual server address.

## Local stdio adapter

Build the MCP package in a source checkout with Node.js 22.23.4 and pnpm 10.33.2:

```bash
pnpm install --frozen-lockfile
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
        "SKEDRA_MCP_WEB_URL": "https://boards.example.org/skedra",
        "SKEDRA_CHROMIUM_PATH": "/usr/bin/chromium"
      }
    }
  }
}
```

Use the actual absolute path and instance URL. Supply `SKEDRA_API_KEY` separately through the client's secret store or the adapter's environment. For remote connections, use HTTPS.

For the three layout tools, install Chromium **on the machine running the adapter**, even if the API runs in Docker. Set `SKEDRA_CHROMIUM_PATH` to the actual executable, or omit it for automatic detection of common system paths. The adapter uses `puppeteer-core` 24.40.0 from `apps/mcp/node_modules`; keep the installed workspace with `dist/index.js`. It does not download a browser. Install Noto Sans CJK, Liberation and DejaVu fonts for Chinese, Latin and monospace text. To reproduce a layout, match the Chromium version (`chromium --version`) and fonts on both hosts, or use the same image digest.

## Board links

`create_board`, `get_board` and `list_boards` return a link for each board. Set the optional `SKEDRA_MCP_WEB_URL` on the stdio adapter or HTTP MCP server to the browser-facing base URL, including any reverse proxy prefix. The example above produces `https://boards.example.org/skedra/board/<id>` even though the API runs on localhost.

The explicit web URL takes priority over a trusted `APP_URL` on the HTTP server. Without a trusted web base, MCP returns `/board/<id>`; resolve it against the installation's web base, preserving its prefix. Do not infer the browser address from `SKEDRA_API_URL` or request headers.

A board link does not enable public sharing or grant access. Never put API keys, OAuth tokens or E2EE keys in the web base or ordinary board links.

## Board links

`create_board`, `get_board`, `list_boards` and `list_archived_boards` return a `url` for each board. Set `SKEDRA_MCP_WEB_URL` to the browser-facing base URL, including any reverse-proxy prefix, when the adapter or HTTP MCP server runs behind a separate public address. It takes precedence over `APP_URL` on the HTTP server.

If neither value is configured, MCP returns a relative `/board/<id>` link. The URL builder keeps only the HTTP(S) origin and path, removes query strings and fragments, and percent-encodes the board ID. Board links do not grant access or enable public sharing; never put API keys, OAuth tokens or E2EE keys in `SKEDRA_MCP_WEB_URL` or ordinary board links.

## Permissions and encryption

API keys and OAuth grants use explicit scopes. Board membership and access rules are checked on the server. Removing subscriptions does not remove authentication, permissions or key scope checks.

Use server-encrypted boards for ordinary agent workflows. End-to-end encrypted boards require a separate board key for canvas operations; OAuth access alone does not provide it. The MCP process handles the key and plaintext, and the client can see tool inputs and results. Only use trusted clients and servers. Keep keys out of prompts and logs, including the separate key returned when creating an E2EE board.

## Native screenshots and measurements

The MCP process runs Skedra's canvas renderer in headless Chromium on the CPU. No open editor, GPU or external rendering service is needed. For HTTP this runs on the server; for stdio it runs locally. The board tools use the same read permissions and `e2eeKey` requirements as `get_board_canvas_state`.

**Before drawing**, call `measure_text` with the intended style and available space. No board ID is needed.

```json
{
  "text": "Herdr 多机器操作指南",
  "fontFamily": "Noto Sans CJK SC",
  "fontSize": 24,
  "fontWeight": "bold",
  "maxWidth": 300,
  "maxHeight": 80
}
```

Compare `naturalWidth` with the wrapped `width` and `height` in CSS pixels. Check `lineCount`, `lineHeight`, `overflowX` and `overflowY` before choosing the box size. Inspect `fontFallback` and `resolvedFont`; a null font name means the exact font could not be confirmed.

**After drawing**, use IDs from `get_board_canvas_state` to call `measure_elements`:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "elementIds": ["shape-a", "label-a"]
}
```

Use `groupId` or `frameId` instead of `elementIds` to measure a group or a frame and its contents. Compare the combined bounds with individual element bounds in canvas coordinates. For text, compare natural dimensions with the visible area to detect clipping.

**Inspect the result** with `get_board_screenshot`:

```json
{
  "boardId": "11111111-1111-4111-8111-111111111111",
  "region": "content",
  "padding": 40,
  "scale": 2,
  "maxWidth": 1920,
  "maxHeight": 1080,
  "background": "board",
  "format": "png"
}
```

| `region` | What to include |
| --- | --- |
| `content` | All board content, without editor controls or cursors. |
| `bounds` | A crop in canvas coordinates, e.g. `"bounds": {"x": 20, "y": 40, "width": 320, "height": 200}`. |
| `frame` | Only the frame identified by `frameId` and its descendants. |
| `elements` | Only the elements named in `elementIds`. |

Choose `board`, `white` or `transparent` for `background`. The result includes JSON metadata with the actual canvas bounds and pixel dimensions, plus an MCP `image` block (`image/png`). Use a client that displays image results. `scale` requests a resolution; output limits can reduce it. Crop a smaller area for more detail.

### Privacy, isolation and resource limits

Rendering uses a temporary, offline browser context for each request. The renderer does not save decrypted snapshots or fetch remote images or fonts. Assets available only by URL may be missing. A crop limits the output, not access to the board snapshot. Treat screenshots and measurements as private board data, including in client histories and logs.

The `api`, `standalone` and `server` Docker targets include Chromium and fonts. The API runtime is produced by `pnpm deploy --prod` and includes the direct `puppeteer-core` 24.40.0 dependency; the bundle keeps it external so the installed package is used at runtime. They set `SKEDRA_CHROMIUM_PATH=/usr/bin/chromium-browser` and `SKEDRA_CHROMIUM_NO_SANDBOX=1` because Chromium runs as root inside the container. **Chromium's own sandbox is disabled in these images.** Keep the container isolated: avoid privileged mode and host sockets, restrict mounts and outbound access, and set memory and CPU limits. Outside these images, use an unprivileged account and leave the sandbox enabled (the default).

Each MCP process runs at most two renders concurrently and queues up to eight more. The 30-second render deadline includes waiting and browser startup; launch itself has a 10-second timeout. An idle browser closes after 30 seconds. If the queue fills, reduce parallel requests.

`maxWidth` and `maxHeight` limit PNG dimensions, not the number of elements or the size of the input snapshot. The renderer accepts at most 10,000 elements, limits each output dimension to 8,192 pixels, and caps the output at 16,777,216 pixels. These limits are validated before browser allocation. If the snapshot exceeds the input limit, lowering `scale` won't help; reduce the board content instead.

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
