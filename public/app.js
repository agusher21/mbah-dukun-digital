/* Mbah Dukun Digital — front end. No build step, no external assets. */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const questionInput = $("question");
  const askBtn = $("ask-btn");
  const askError = $("ask-error");
  const fortuneCard = $("fortune-card");
  const boardList = $("board-list");
  const sacredBanner = $("sacred-banner");
  const ritual = $("ritual");
  const incenseBtn = $("incense-btn");
  const askCard = document.querySelector(".ask-card");

  // Manual incense toggle — the ritual also lights itself while asking.
  let incenseLit = false;

  function setRitual(on) {
    ritual.hidden = !on;
    ritual.setAttribute("aria-hidden", String(!on));
    incenseBtn.setAttribute("aria-pressed", String(on));
    incenseBtn.textContent = on ? "Put out the incense" : "Light the incense";
  }

  function applyPasaran(p) {
    if (!p || typeof p.pasaran !== "string") return;
    document.body.classList.toggle("sacred-night", Boolean(p.sacred));
    document.body.classList.toggle("friday-kliwon", Boolean(p.fridayKliwon));
    if (p.fridayKliwon) {
      sacredBanner.hidden = false;
      sacredBanner.textContent =
        "Sacred Night: Jumat Kliwon — the sacred Friday. The spirits are closest tonight.";
    } else if (p.sacred) {
      sacredBanner.hidden = false;
      sacredBanner.textContent = "Kliwon Night — the veil is thin tonight.";
    } else {
      sacredBanner.hidden = true;
      sacredBanner.textContent = "";
    }
  }

  async function loadPasaran() {
    try {
      const data = await api("/connected");
      applyPasaran(data.pasaran);
    } catch (e) {
      // Non-fatal: the page works fine without the sacred-night theme.
    }
  }

  const STATUS_LABEL = { pending: "Waiting", terjadi: "Came true", meleset: "Missed" };

  function esc(s) {
    return String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  }

  function niceDate(iso) {
    const d = new Date(iso + "T12:00:00");
    return d.toLocaleDateString("en-US", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  async function api(path, opts) {
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || ("Request failed: " + res.status));
    return data;
  }

  function renderTally(tally) {
    $("tally-total").textContent = tally.total;
    $("tally-pending").textContent = tally.pending;
    $("tally-true").textContent = tally.terjadi;
    $("tally-missed").textContent = tally.meleset;
  }

  function renderBoard(fortunes) {
    if (!fortunes.length) {
      boardList.innerHTML =
        '<p class="empty">No fortunes yet. Be the first to ask — the spirits are bored.</p>';
      return;
    }
    boardList.innerHTML = fortunes
      .map((f) => {
        const status = STATUS_LABEL[f.status] || f.status;
        const vote = f.due
          ? `<div class="vote-row"><span>Did it come true?</span>
               <button type="button" data-vote="yes" data-id="${f.id}">Yes, it happened</button>
               <button type="button" data-vote="no" data-id="${f.id}">No, it missed</button>
               <span>${f.votes_yes} yes · ${f.votes_no} no</span></div>`
          : `<div class="vote-row"><span>Due ${esc(niceDate(f.target_date))} — voting opens then.</span></div>`;
        return `<article class="board-item">
          <p class="q">“${esc(f.question)}”</p>
          <p class="f">${esc(f.fortune)}</p>
          <div class="board-row">
            <span class="status ${esc(f.status)}">${esc(status)}</span>
            <span>${esc(niceDate(f.target_date))} · ${f.confidence}% confidence</span>
          </div>
          <div style="height:10px"></div>
          ${vote}
        </article>`;
      })
      .join("");
  }

  async function loadBoard() {
    try {
      const data = await api("/api/board");
      renderTally(data.tally);
      renderBoard(data.fortunes);
    } catch (e) {
      boardList.innerHTML = '<p class="empty">The board could not be loaded. ' + esc(e.message) + "</p>";
    }
  }

  function showFortune(f) {
    fortuneCard.hidden = false;
    fortuneCard.classList.add("lit");
    $("fortune-text").textContent = f.fortune;
    $("fortune-date").textContent = niceDate(f.target_date);
    $("fortune-confidence").textContent = f.confidence + "%";
    $("fortune-confidence-source").textContent =
      f.confidence_source === "jev" ? "Jev-calibrated" : "spirits' confidence";
    $("fortune-source").textContent =
      f.source === "llm"
        ? "Groq model" + (f.llm_model ? " (" + f.llm_model + ")" : "")
        : "Mbah's own template book";
    $("fortune-meter").style.width = Math.max(0, Math.min(100, f.confidence)) + "%";
    const recalledEl = $("fortune-recalled");
    if (f.recalled && f.recalled.fortune) {
      recalledEl.hidden = false;
      recalledEl.textContent = "You asked about this before… Mbah remembers: “" + f.recalled.fortune + "”";
    } else {
      recalledEl.hidden = true;
    }
    applyPasaran(f.pasaran);
    fortuneCard.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  async function ask() {
    const question = questionInput.value.trim();
    if (question.length < 3) {
      askError.hidden = false;
      askError.textContent = "Ask a real question — at least a few words.";
      return;
    }
    askError.hidden = true;
    askBtn.disabled = true;
    askBtn.textContent = "Consulting the spirits…";
    // Light the incense while the fortune loads — pure ceremony, never
    // blocks the request: any failure below still hides the ritual.
    setRitual(true);
    askCard.classList.add("lit");
    try {
      const f = await api("/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question }),
      });
      showFortune(f);
      await loadBoard();
      questionInput.value = "";
    } catch (e) {
      askError.hidden = false;
      askError.textContent = e.message;
    } finally {
      askBtn.disabled = false;
      askBtn.textContent = "Ask Mbah";
      askCard.classList.remove("lit");
      setRitual(incenseLit);
    }
  }

  incenseBtn.addEventListener("click", () => {
    incenseLit = !incenseLit;
    setRitual(incenseLit);
  });

  askBtn.addEventListener("click", ask);
  questionInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") ask();
  });

  boardList.addEventListener("click", async (e) => {
    const btn = e.target.closest("button[data-vote]");
    if (!btn) return;
    btn.disabled = true;
    try {
      const data = await api("/api/vote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: Number(btn.dataset.id), outcome: btn.dataset.vote }),
      });
      renderTally(data.tally);
      const board = await api("/api/board");
      renderBoard(board.fortunes);
    } catch (err) {
      btn.disabled = false;
      alert(err.message);
    }
  });

  // Bats fly on CSS alone; on load, jitter each bat's pace a little so
  // they never move in lockstep. Purely cosmetic — if this fails, the
  // CSS defaults still fly them.
  function scatterBats() {
    document.querySelectorAll(".bat-flight").forEach((bat) => {
      const duration = 13 + Math.random() * 13; // 13–26s
      bat.style.animationDuration = duration.toFixed(1) + "s";
      bat.style.animationDelay = (-Math.random() * duration).toFixed(1) + "s";
    });
  }

  scatterBats();
  loadBoard();
  loadPasaran();
})();
