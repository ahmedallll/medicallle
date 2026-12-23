# MediFlow DZ — Cloudflare Worker (Gemini Interactions API)

This Worker proxies MediFlow DZ's AI Assistant chat, 3-stage document table extraction (`/vision/analyze`), and non-diagnostic visual Q&A (`/vision/ask`) to the **Gemini Interactions API** (`https://generativelanguage.googleapis.com/v1beta/interactions`) with `store: false` so patient data is never retained.

## Required Secret

Never put your Gemini API key in `wrangler.toml` or client code. Configure it as a Cloudflare Worker secret:

```bash
cd worker
wrangler secret put GEMINI_API_KEY
```

## Model Configuration (`wrangler.toml`)

All model IDs and thinking levels are non-secret environment variables in `worker/wrangler.toml`:

| Variable | Default | Notes |
| --- | --- | --- |
| `GEMINI_VISION_MODEL` | `gemini-4-carbon` | Primary Stage A (structure) & Stage B (extraction) model |
| `GEMINI_VISION_VERIFY_MODEL` | `gemini-4-carbon` | Stage C independent verification model |
| `GEMINI_CHAT_MODEL` | `gemini-helium` | Chat assistant model |
| `GEMINI_VISION_STRUCTURE_THINKING` | `high` | Thinking level for Stage A (`low` \| `medium` \| `high`) |
| `GEMINI_VISION_EXTRACT_THINKING` | `medium` | Thinking level for Stage B |
| `GEMINI_VISION_VERIFY_THINKING` | `high` | Thinking level for Stage C |
| `GEMINI_CHAT_THINKING` | `medium` | Default chat thinking level |
| `GEMINI_VISION_TIMEOUT_MS` | `180000` | Server-side timeout for multi-stage vision calls |
| `GEMINI_CHAT_TIMEOUT_MS` | `45000` | Server-side timeout for chat calls |

### Billing / Free-Tier Note

- `gemini-4-carbon` requires a **paid / billing-enabled Gemini API key** and only accepts `thinking_level` values `low`, `medium`, or `high` (`minimal` and `xhigh` are rejected by the API; the adapter clamps `minimal` → `low` automatically).
- For a low-cost or free-tier alternative for vision extraction/verification, set:
  ```toml
  GEMINI_VISION_MODEL = "gemini-3.5-flash-lite"
  GEMINI_VISION_VERIFY_MODEL = "gemini-3.5-flash-lite"
  ```
- Legacy `temperature`, `top_p`, `top_k`, and `thinking_budget` parameters are never sent to Gemini 4 / Helium models.

## Deployment

```bash
cd worker
wrangler deploy
```

Excel files (`.xlsx` / `.xls`) are **never** sent to this Worker — they are parsed strictly locally inside the desktop application.
