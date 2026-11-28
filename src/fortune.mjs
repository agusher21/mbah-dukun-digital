/**
 * Mbah Dukun Digital — fortune engine.
 *
 * Layer 0 (always works, zero keys): a local template generator.
 * Layer 1 (optional): a Groq-first, OpenAI-compatible chat completions
 *   endpoint behind LLM_BASE_URL (default https://api.groq.com/openai;
 *   the writer appends /v1/chat/completions) writes the fortune instead.
 *   LLM_API_KEY is optional: when set it is sent as the Bearer token;
 *   when unset NO Authorization header is sent, because on the Sprite
 *   the request goes through the Sprites gateway, which handles auth.
 *   Groq sits behind Cloudflare and blocks non-browser User-Agents, so
 *   every request carries an explicit browser User-Agent header.
 * Layer 2 (optional): TypeSafe Jev behind JEV_GATEWAY_URL calibrates the
 *   confidence; otherwise a deterministic hash gives the spirits' confidence.
 * Layer 3 (optional): Pinecone behind PINECONE_GATEWAY_URL stores and
 *   recalls fortunes; the SQLite ledger is always the source of truth.
 *
 * Every optional layer fails silently into the local path. Nothing here
 * ever throws for a missing or broken gateway.
 */

const WEEKDAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function pickTargetDate() {
  const days = 1 + Math.floor(Math.random() * 14);
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d;
}

export function formatDate(d) {
  return `${WEEKDAY[d.getDay()]}, ${d.getDate()} ${MONTH[d.getMonth()]} ${d.getFullYear()}`;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// --- Javanese pasaran (the 5-day week) ---
// Anchor verified against live Javanese calendars: 1 January 2026 was
// Kamis Pon (Thursday, Pon) — see https://wetonin.com/kalender-jawa/2026,
// https://jawakalender.com/?tahun=2026 and
// https://kalenderin.com/kalender-jawa/2026. Cross-checked against the
// same sources: 3 Jan 2026 = Sabtu Kliwon, 23 Jan 2026 = Jumat Kliwon,
// 27 Feb 2026 = Jumat Kliwon, 4 Dec 2026 = Jumat Kliwon. The 5-day cycle
// (Legi, Pahing, Pon, Wage, Kliwon) reproduces every one of them.
export const PASARAN = ["Legi", "Pahing", "Pon", "Wage", "Kliwon"];
const PASARAN_ANCHOR_MS = Date.UTC(2026, 0, 1); // 2026-01-01 = Pon
const PASARAN_ANCHOR_INDEX = 2; // "Pon" in PASARAN

export function pasaranFor(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const days = Math.floor(
    (Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - PASARAN_ANCHOR_MS) /
      86_400_000
  );
  const index = (((PASARAN_ANCHOR_INDEX + days) % 5) + 5) % 5;
  return PASARAN[index];
}

/**
 * Sacred-night info for a date (UTC calendar day).
 * sacred is true on any Kliwon day; fridayKliwon is the extra-spooky
 * Jumat Kliwon — the sacred Friday, when the spirits are closest.
 */
export function pasaranInfo(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  const pasaran = pasaranFor(d);
  const fridayKliwon = d.getUTCDay() === 5 && pasaran === "Kliwon";
  return { pasaran, sacred: pasaran === "Kliwon", fridayKliwon };
}

const AMOUNTS = [
  "Rp 50,000", "Rp 137,000", "Rp 20,000", "exactly Rp 8,000",
  "three coins", "a single banknote, folded twice", "a coin from 1998",
];
const PLACES = [
  "an old jacket", "the pocket of jeans you have not worn since March",
  "behind the rice cooker", "under the motorbike seat",
  "inside a shoe you thought you had lost",
  "the glove box of a car you do not own",
  "the bottom drawer of your desk",
];
const PEOPLE = [
  "a neighbour you have never spoken to", "your cousin's friend's uncle",
  "the noodle seller", "a stranger in a yellow raincoat", "your old teacher",
  "the security guard at the market",
];
const OBJECTS = [
  "an umbrella that opens by itself", "a phone charger that actually works",
  "a key that opens a door you forgot existed", "a pair of socks that match",
  "a pen that never runs out", "a spoon with a tiny dent in it",
];
const MISHAPS = [
  "you will trip over nothing, in public, twice",
  "your phone will fall face-down and survive",
  "a bird will judge you from a wire",
  "you will wave back at someone who was waving at someone else",
  "your shoelace will come undone at the worst possible moment",
  "you will call your teacher 'mum' in front of everyone",
];
const OMENS = [
  "a black cat will cross your path and then think better of it",
  "a gecko will fall from the ceiling and land on your shoulder",
  "three crows will hold a meeting on your roof",
  "a butterfly will follow you for exactly one street",
];

// Indonesian spirit lore — every term is named in English with its gloss,
// so the fortune stays readable to anyone. These slots feed both the
// everyday templates and the darker Jumat Kliwon pool below.
const SPIRITS = [
  "a kuntilanak — the wailing woman ghost",
  "a pocong — the hopping shrouded ghost",
  "a tuyul — the mischievous child spirit who steals coins",
  "a genderuwo — the towering forest spirit",
  "a wewe gombel — the night spirit who lures children with sweets",
  "Nyai Roro Kidul, Queen of the South Sea",
];
const SPIRIT_PLACES = [
  "an old banyan tree at midnight",
  "an abandoned house at the end of the lane",
  "the south beach where the waves whisper",
  "a haunted crossroads after midnight",
  "a rice field at midnight",
];
const SPIRIT_OBJECTS = [
  "a kris dagger — the wavy ceremonial blade",
  "burning kemenyan — sacred incense",
  "a sesajen — a small offering of flowers and rice",
  "jasmine flowers for the ancestors",
];

const TEMPLATES = [
  (s) => `On ${s.weekday}, you will find ${s.amount} in ${s.place}. Do not spend it on snacks. The spirits are watching.`,
  (s) => `A ${s.person} will offer you ${s.object} on ${s.weekday}. Accept it. Refuse, and your Wi-Fi will die for seven days.`,
  (s) => `${s.weekday} brings this: ${s.mishap}. Walk tall. The ancestors find it funny.`,
  (s) => `On ${s.weekday}, ${s.omen}. This is a good omen, probably. Do not ask what it means.`,
  (s) => `Someone will ask you for ${s.amount} on ${s.weekday}. Say yes, and the spirits will owe you one. Say no, and nothing happens — but the spirits will remember.`,
  (s) => `On ${s.weekday}, you will discover ${s.object} in ${s.place}. It has been waiting for you. It is slightly cursed, but only on Tuesdays.`,
  (s) => `The spirits say: on ${s.weekday}, ${s.mishap}. Afterwards, you will find ${s.amount} in ${s.place}. Balance is restored.`,
  (s) => `A ${s.person} will tell you a secret on ${s.weekday}. Pretend you already knew. The secret is about ${s.object}.`,
  (s) => `On ${s.weekday}, your luck changes at noon. Before noon: ${s.mishap}. After noon: you find ${s.amount} in ${s.place}.`,
  (s) => `Do not buy anything on ${s.weekday}. Instead, look in ${s.place}. There you will find ${s.amount}, and also ${s.object}. The spirits provide.`,
  (s) => `On ${s.weekday}, ${s.spirit} will appear at ${s.spiritPlace}. Leave ${s.spiritObject} and walk away slowly.`,
  (s) => `${s.spirit} has marked ${s.weekday} for you. Bring ${s.spiritObject} to ${s.spiritPlace} — or do not go there at all.`,
  (s) => `On ${s.weekday}, you will hear ${s.spirit} near ${s.spiritPlace}. Do not follow the sound. The spirits are watching.`,
  (s) => `A ${s.spirit} will borrow ${s.amount} from you on ${s.weekday}. Say yes, and the spirits will owe you one.`,
  (s) => `On ${s.weekday}, ${s.spirit} will test you at ${s.spiritPlace}. Pass, and your luck turns. Fail, and your Wi-Fi dies for seven days.`,
];

// Darker pool, used mostly on Jumat Kliwon — the sacred Friday.
// Still funny and harmless: no harm ever befalls the asker, only
// spooky encounters, lost Wi-Fi and borrowed coins.
const DARK_TEMPLATES = [
  (s) => `On ${s.weekday}, the night is sacred — Jumat Kliwon, the sacred Friday. ${s.spirit} is already waiting at ${s.spiritPlace}. Bring ${s.spiritObject}, and do not look back.`,
  (s) => `Jumat Kliwon: ${s.spirit} will knock three times on ${s.weekday}. Answer with ${s.spiritObject} in your hand, or pretend you are asleep.`,
  (s) => `The sea is listening on ${s.weekday}. Nyai Roro Kidul, Queen of the South Sea, has read your question — and she laughed. Bring ${s.spiritObject} to the south beach before midnight.`,
  (s) => `On ${s.weekday}, a pocong — the hopping shrouded ghost — will follow you home from ${s.spiritPlace}. Walk fast. Do not count its hops.`,
  (s) => `Jumat Kliwon turns ${s.weekday} dark: ${s.spirit} will trade you ${s.amount} for a secret. The spirits will remember what you say.`,
];

const DARK_VERDICTS = [
  "The night is sacred. Do not argue with the spirits.",
  "The smoke is thick tonight. The smoke is rarely wrong.",
  "Mbah has seen it — and even Mbah locked the door.",
  "Write it down before the candle burns out.",
];

const VERDICTS = [
  "The spirits have spoken. Do not argue with the spirits.",
  "This is what the smoke says. The smoke is rarely wrong.",
  "Mbah has seen it. The future is stubborn, but so are you.",
  "Write it down. The spirits hate it when you forget.",
  "That is the fortune. No refunds, no exchanges.",
];

export function templateFortune(question, now = new Date()) {
  const target = pickTargetDate();
  const info = pasaranInfo(now);
  const slots = {
    weekday: WEEKDAY[target.getDay()],
    amount: pick(AMOUNTS),
    place: pick(PLACES),
    person: pick(PEOPLE),
    object: pick(OBJECTS),
    mishap: pick(MISHAPS),
    omen: pick(OMENS),
    spirit: pick(SPIRITS),
    spiritPlace: pick(SPIRIT_PLACES),
    spiritObject: pick(SPIRIT_OBJECTS),
  };
  // On Jumat Kliwon — the sacred Friday — the fortunes lean darker.
  const dark = info.fridayKliwon && Math.random() < 0.7;
  const pool = dark ? DARK_TEMPLATES : TEMPLATES;
  const verdicts = dark ? DARK_VERDICTS : VERDICTS;
  return {
    fortune: `${pick(pool)(slots)} ${pick(verdicts)}`,
    target,
  };
}

/** Deterministic 41–97% "spirits' confidence" from a hash of the text. */
export function spiritsConfidence(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 41 + (Math.abs(h) % 57);
}

function timeoutSignal(ms) {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  return { signal: c.signal, done: () => clearTimeout(t) };
}

async function postJson(url, body, ms, headers = {}) {
  const { signal, done } = timeoutSignal(ms);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch {
    return null;
  } finally {
    done();
  }
}

// Groq sits behind Cloudflare: a non-browser User-Agent gets a 403
// (error code 1010). Every Groq request carries a browser User-Agent.
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

export const LLM_MODEL = process.env.LLM_MODEL || "openai/gpt-oss-120b";
// NOTE: the writer appends "/v1/chat/completions", so the base must be the
// parent of that path — "https://api.groq.com/openai", NOT ".../openai/v1"
// (a base already ending in /v1 would double it to /v1/v1 and 404).
// For the Sprites gateway (Custom API connector "groq"): the gateway
// appends the path after the connection ID to the connector's base URL,
// so LLM_BASE_URL is the gateway URL WITHOUT any /openai suffix:
// https://api.sprites.dev/v1/gateway/custom_api/<connection_id>
// (with /openai appended, Groq sees /openai/openai/v1/... and 404s —
// verified live 28 Nov: shape B works, shape A returns unknown_url).
export const LLM_BASE_URL =
  (process.env.LLM_BASE_URL || "https://api.groq.com/openai").replace(/\/+$/, "");

/**
 * Optional Groq-first LLM writer. Base URL defaults to Groq's
 * OpenAI-compatible endpoint; point LLM_BASE_URL at a Sprites gateway
 * URL on the Sprite and leave LLM_API_KEY unset (the gateway carries
 * the credential). Returns null on any failure — the caller falls back
 * to the template engine.
 */
export async function llmFortune(question, target, now = new Date()) {
  const dateLabel = formatDate(target);
  const headers = { "User-Agent": BROWSER_UA };
  if (process.env.LLM_API_KEY) {
    headers.Authorization = `Bearer ${process.env.LLM_API_KEY}`;
  }
  // The night itself is part of the lore: on Kliwon nights the veil is
  // thin, and on Jumat Kliwon — the sacred Friday — the spirits speak
  // loudest and the fortune turns darker (still harmless).
  const info = pasaranInfo(now);
  const nightNote = info.fridayKliwon
    ? " Tonight is Jumat Kliwon — the sacred Friday, when the spirits speak loudest. Make the fortune darker and more ominous, still harmless."
    : info.sacred
      ? " Tonight is a Kliwon night — the veil between worlds is thin, so the spirits whisper louder than usual."
      : "";
  const data = await postJson(
    `${LLM_BASE_URL}/v1/chat/completions`,
    {
      model: LLM_MODEL,
      messages: [
        {
          role: "system",
          content:
            "You are Mbah Dukun Digital, a Javanese shaman fortune-teller who speaks English. " +
            "You consult the old spirits of Java: kuntilanak whispers, pocong hops, " +
            "and Nyai Roro Kidul, Queen of the South Sea. Your incense is kemenyan, " +
            "your offerings are sesajen, and your blade is a kris dagger. " +
            "Write ONE absurdly specific fortune for the user's question. It must be about the date " +
            "given below — name the weekday and the date in the text. Keep it to 2-3 sentences, " +
            "funny, characterful, harmless. No medical, legal, or financial advice. " +
            "Do not break character. Do not ask a question back.",
        },
        {
          role: "user",
          content: `The fortune must be about ${dateLabel}. The question is: ${question}${nightNote}`,
        },
      ],
      temperature: 0.9,
      // 400 tokens: the lore-heavy system prompt makes 2-3 sentence
      // fortunes longer; 220 cut them off mid-sentence live (28 Nov:
      // "will tug at", "will guard"). A cut-off reply is rejected below
      // and the caller falls back to the template engine.
      max_tokens: 400,
    },
    20000,
    headers
  );
  const text = data?.choices?.[0]?.message?.content?.trim?.();
  if (!text || text.length < 40 || text.length > 1200) return null;
  if (/as an ai|i cannot|i can't|i am not able/i.test(text)) return null;
  // A fortune cut off mid-sentence (token cap hit) must never reach the
  // board — reject it so the caller falls back to a complete template.
  if (!/[.!?"'…]$/.test(text)) return null;
  return text.replace(/^["']|["']$/g, "").trim();
}

/**
 * Optional TypeSafe Jev calibration. Best-effort: the request shape is
 * the public Jev /v1/decide shape; any failure or unparseable answer
 * returns null and the caller falls back to the spirits' confidence.
 * Returns a percentage 1–99 or null.
 */
export async function jevConfidence(question, fortune) {
  const base = (process.env.JEV_GATEWAY_URL || "").replace(/\/+$/, "");
  if (!base) return null;
  const data = await postJson(
    `${base}/v1/decide`,
    {
      model: "jev-latest",
      questions: [
        {
          id: "come_true",
          type: "noul",
          question: "Will this fortune come true?",
        },
      ],
      context: { question, fortune },
    },
    8000
  );
  if (!data) return null;
  const candidates = [
    data?.questions?.[0]?.answer,
    data?.questions?.[0]?.p,
    data?.questions?.[0]?.probability,
    data?.answers?.come_true,
    data?.come_true,
    data?.p,
    data?.probability,
    data?.value,
  ];
  for (const c of candidates) {
    const n = typeof c === "number" ? c : Number(c);
    if (Number.isFinite(n) && n >= 0 && n <= 1) {
      return Math.min(99, Math.max(1, Math.round(n * 100)));
    }
  }
  return null;
}

/**
 * Optional Pinecone recall/store, best-effort via integrated inference.
 * Returns an array of recalled fortune texts (possibly empty).
 * Never throws; never blocks the local path.
 */
export async function pineconeRecall(question) {
  const base = (process.env.PINECONE_GATEWAY_URL || "").replace(/\/+$/, "");
  if (!base) return [];
  const emb = await postJson(
    `${base}/embed`,
    { model: "multilingual-e5-large", inputs: [{ text: question }] },
    8000
  );
  const values = emb?.data?.[0]?.embedding || emb?.data?.[0]?.values || null;
  if (!Array.isArray(values) || values.length === 0) return [];
  const data = await postJson(
    `${base}/indexes/mbah-memory/query`,
    { vector: values, topK: 3, includeMetadata: true },
    8000
  );
  const matches = data?.matches || [];
  return matches
    .filter((m) => (m.score ?? 0) > 0.5)
    .map((m) => m.metadata?.fortune)
    .filter(Boolean);
}

export async function pineconeStore(id, question, fortune, targetDate) {
  const base = (process.env.PINECONE_GATEWAY_URL || "").replace(/\/+$/, "");
  if (!base) return;
  const emb = await postJson(
    `${base}/embed`,
    { model: "multilingual-e5-large", inputs: [{ text: `${question} ${fortune}` }] },
    8000
  );
  const values = emb?.data?.[0]?.embedding || emb?.data?.[0]?.values || null;
  if (!Array.isArray(values) || values.length === 0) return;
  await postJson(
    `${base}/indexes/mbah-memory/vectors/upsert`,
    {
      vectors: [
        {
          id: String(id),
          values,
          metadata: { question, fortune, target_date: targetDate },
        },
      ],
    },
    8000
  );
}

export function connectorStatus() {
  const llm = Boolean(process.env.LLM_BASE_URL || true); // Groq default always set
  const pinecone = Boolean(process.env.PINECONE_GATEWAY_URL);
  const jev = Boolean(process.env.JEV_GATEWAY_URL);
  return {
    llm: {
      configured: llm,
      mode: process.env.LLM_API_KEY
        ? "Groq direct (key in env)"
        : process.env.LLM_BASE_URL
          ? "Sprites gateway"
          : "Groq default (no key — falls back to templates)",
    },
    pinecone: { configured: pinecone, mode: pinecone ? "Sprites gateway" : "local fallback" },
    jev: { configured: jev, mode: jev ? "Sprites gateway" : "local fallback" },
  };
}
