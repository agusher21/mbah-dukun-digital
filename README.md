# Mbah Dukun Digital

A Javanese dukun (shaman) fortune-telling agent in the browser — built for
[Fly.io Hacksgiving 2026](https://fly.io/hacksgiving/).

Ask Mbah anything. You get an absurdly specific fortune, a target date, and
a confidence meter. Every fortune lands on a public track-record board, and
when its day passes, visitors vote: did it come true? The spirits keep
receipts — Mbah scores himself in public, no excuses.

## How it works

- **Fortune engine (always on):** a local template generator writes
  absurdly specific fortunes — amounts, places, weekdays, objects, people,
  mishaps. Zero keys, zero network, never fails.
- **LLM writer (optional layer):** when a Groq-compatible endpoint answers,
  the fortune is written by the model instead (`openai/gpt-oss-120b` by
  default). On any failure it falls back to the template engine silently.
- **Memory:** every fortune is stored in SQLite. A new question recalls
  past fortunes that share keywords ("You asked about this before…").
  Pinecone is an optional recall layer on top — the ledger is the truth.
- **Confidence:** TypeSafe Jev calibrates it when connected ("Jev-calibrated");
  otherwise a deterministic hash gives the spirits' confidence (41–97%).
  The label always says honestly which one is shown.
- **The board:** pending / came true / missed, with a public tally. Voting
  opens once a fortune's day has arrived.
- **Sacred nights:** the server computes the Javanese 5-day pasaran cycle
  (Legi, Pahing, Pon, Wage, Kliwon — anchored to 1 Jan 2026 = Kamis Pon,
  verified against live Javanese calendars). On Kliwon days the page turns
  darker with a blood moon; on Jumat Kliwon — the sacred Friday — the
  template fortunes lean darker and the LLM is told the spirits speak
  loudest. `GET /connected` and `POST /api/ask` both report the current
  `pasaran` (`{pasaran, sacred, fridayKliwon}`).
- **Incense ritual:** asking lights the incense — a candle flickers and
  kemenyan (sacred incense) smoke rises while the fortune loads. There is
  also a "Light the incense" button to light it by hand. Cosmetic only;
  it never blocks a question.

## Run it locally

```bash
node src/server.mjs          # listens on http://127.0.0.1:8080
```

Node 22+ required, zero npm dependencies. Data lives in `data/` (SQLite).

## Environment variables

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `8080` | HTTP port |
| `HOST` | `0.0.0.0` | Bind address |
| `MBAH_DATA_DIR` | `./data` | SQLite ledger location |
| `LLM_BASE_URL` | `https://api.groq.com/openai` | OpenAI-compatible chat completions base for the fortune writer (the writer appends `/v1/chat/completions`). On a Sprite, point this at the Sprites gateway URL for the Groq Custom API connector — with NO `/openai` suffix, because the gateway appends the path to the connector's base URL. |
| `LLM_MODEL` | `openai/gpt-oss-120b` | Model for the fortune writer |
| `LLM_API_KEY` | _(unset)_ | Bearer token for the LLM endpoint. When unset, no `Authorization` header is sent — the Sprites gateway handles auth. |
| `PINECONE_GATEWAY_URL` | _(unset)_ | Sprites gateway base for Pinecone recall/store (index `mbah-memory`). Optional; the local ledger always works without it. |
| `JEV_GATEWAY_URL` | _(unset)_ | Sprites gateway base for TypeSafe Jev confidence calibration (`/v1/decide`). Optional; the spirits' confidence is the fallback. |

No secrets live in this repo. Keys arrive only through environment variables
or the Sprites gateway — never commit one.

Note: Groq's API sits behind Cloudflare, which blocks non-browser
User-Agents (HTTP 403, error 1010). The server sends an explicit browser
User-Agent header on every Groq request.

## API

- `GET /healthz` → `{"ok":true, ...}`
- `GET /connected` → connector booleans (no keys or URLs), fortune counts, board stats
- `GET /api/board` → all fortunes + tally
- `POST /api/ask` `{question}` → `{fortune, target_date, confidence, confidence_source, recalled, ...}`
- `POST /api/vote` `{id, outcome: "yes" | "no"}` → updated fortune + tally (past-due fortunes only)

Asks are rate-limited to 30/minute per IP (votes 60/minute); localhost is exempt.

## Deploy on a Sprite

```bash
sprite create mbah-dukun
# push this repo onto the Sprite, then inside it:
bash scripts/setup-sprite.sh
sprite config update --url-auth public
```

`scripts/setup-sprite.sh` registers the wake-on-HTTP service on port 8080
and takes a baseline checkpoint. Add connectors in the Fly.io dashboard
(org → Sprites → Connectors): a Groq Custom API connector (set its gateway
URL as `LLM_BASE_URL`), a Pinecone connector (`PINECONE_GATEWAY_URL`), and
a TypeSafe AI connector (`JEV_GATEWAY_URL`). The Sprite never holds a token.

Verify live: `curl https://<your-sprite-url>/healthz` and `/connected`.

## Tests

```bash
npm test
```

Spawns the real server on a temp data dir and exercises health, connected,
ask (templates + bogus-gateway fallback), recall, and validation.
