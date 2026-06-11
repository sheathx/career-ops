# Raheem Pipeline

Local, file-based lead pipeline for Raheem Burgess.

## Workflow

1. `raheem:import` reads `leads.xlsx` and normalizes every sheet into `data/raheem/leads.json`.
2. `raheem:discover` enriches leads with contactability and authorization signals.
3. `raheem:evaluate` scores fit + authorization, writes per-lead summaries in `output/raheem_pipeline/`, and marks approved targets.
4. `raheem:outreach:dry` previews Gmail drafts and DM copy without creating drafts.
5. `raheem:outreach` creates Gmail drafts only for `approved_for_outreach` leads.
6. `raheem:sync` exports `data/raheem/outreach_status.tsv`.
7. `raheem:pipeline` runs the full chain.

## Inputs

- `integrations/raheem_pipeline/leads.xlsx`
- `cv.md`
- `config/profile.yml`
- existing tracker / report / output files

## Outputs

- `data/raheem/leads.json`
- `data/raheem/outreach_status.tsv`
- `output/raheem_pipeline/<lead-id>/summary.md`
- `output/raheem_pipeline/<lead-id>/summary.json`

## Composio / Gmail

Draft creation uses Composio's Gmail draft action and never sends mail. Set:

- `COMPOSIO_API_KEY`
- `COMPOSIO_GMAIL_CONNECTED_ACCOUNT_ID`

If you prefer the MCP flow, point your Composio client at:

`https://connect.composio.dev/mcp`

## Approval rules

- No auto-submit for jobs.
- No auto-send for outreach.
- Only `approved_for_outreach` rows are drafted.
- `require_approval` stays on by default.

