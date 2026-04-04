import { useState, useRef, useCallback } from "react";

// ── Fonts ──────────────────────────────────────────────────────────────────
const fontLink = document.createElement("link");
fontLink.rel = "stylesheet";
fontLink.href = "https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=DM+Sans:wght@300;400;500&display=swap";
document.head.appendChild(fontLink);

// ── SM-2 Algorithm ─────────────────────────────────────────────────────────
function sm2(card, quality) {
  let { easeFactor = 2.5, interval = 1, repetitions = 0 } = card;
  if (quality >= 3) {
    if (repetitions === 0) interval = 1;
    else if (repetitions === 1) interval = 6;
    else interval = Math.round(interval * easeFactor);
    repetitions += 1;
  } else { repetitions = 0; interval = 1; }
  easeFactor = Math.max(1.3, easeFactor + 0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
  const nextReview = new Date();
  nextReview.setDate(nextReview.getDate() + interval);
  return { easeFactor, interval, repetitions, nextReview: nextReview.toISOString() };
}

// ── Claude API ─────────────────────────────────────────────────────────────
async function generateFlashcards(text) {
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: 1000,
      messages: [{ role: "user", content: `You are a study assistant. Read the following notes and generate exactly 10 flashcards.\nReturn ONLY a valid JSON array with no markdown, no backticks, no explanation.\nFormat: [{"question":"...","answer":"..."}]\nCover key concepts, definitions, and important facts.\n\nNOTES:\n${text.slice(0, 3000)}` }]
    })
  });
  const data = await response.json();
  const raw = data.content.map(b => b.text || "").join("");
  return JSON.parse(raw.replace(/```json|```/g, "").trim());
}

// ── CDN Loader + File Parsers ───────────────────────────────────────────────
function loadScript(src) {
  return new Promise((res, rej) => {
    if (document.querySelector(`script[src="${src}"]`)) return res();
    const s = document.createElement("script");
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.appendChild(s);
  });
}
function parseTxt(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = e => res(e.target.result); r.onerror = rej; r.readAsText(file); });
}
async function parseDocx(file) {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js");
  const result = await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
  if (!result.value.trim()) throw new Error("No text found in DOCX");
  return result.value;
}
async function parsePdf(file) {
  await loadScript("https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js");
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  const pdf = await window.pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(it => it.str).join(" ") + "\n";
  }
  if (!text.trim()) throw new Error("No text found in PDF");
  return text;
}
async function parseFile(file) {
  const ext = file.name.split(".").pop().toLowerCase();
  if (ext === "txt") return parseTxt(file);
  if (ext === "docx") return parseDocx(file);
  if (ext === "pdf") return parsePdf(file);
  throw new Error(`Unsupported file type: .${ext}`);
}

// ── Deck factory ───────────────────────────────────────────────────────────
let _id = 1;
const newDeck = () => ({
  id: _id++, title: "New Deck", screen: "upload",
  cards: [], reviews: {}, currentIdx: 0, flipped: false,
  tab: "study", filter: "all", fileName: "", notes: "", dragOver: false,
});

// ── Styles ─────────────────────────────────────────────────────────────────
const S = `
  *,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
  html,body,#root{width:100%;min-height:100vh}
  :root{
    --ink:#0f0f0f;--paper:#faf8f3;--cream:#f2ede2;
    --amber:#c8862a;--amber-light:#e8a83e;--amber-pale:#fdf3e0;
    --muted:#7a7060;--border:#d8d0be;
    --shadow:0 8px 40px rgba(0,0,0,0.12);--radius:16px;
  }
  body{font-family:'DM Sans',sans-serif;background:var(--paper);color:var(--ink);min-height:100vh}
  h1,h2,h3{font-family:'Playfair Display',serif}
  .app{min-height:100vh;display:flex;flex-direction:column;width:100%}

  .header{padding:16px 32px;display:flex;align-items:center;justify-content:space-between;
    border-bottom:1px solid var(--border);background:var(--paper);position:sticky;top:0;z-index:100;width:100%}
  .logo{display:flex;align-items:center;gap:10px}
  .logo-icon{width:36px;height:36px;background:var(--ink);border-radius:8px;
    display:flex;align-items:center;justify-content:center;color:var(--amber);font-size:18px}
  .logo-text{font-family:'Playfair Display',serif;font-size:20px;font-weight:700}

  /* Deck tab bar */
  .tab-bar{display:flex;align-items:center;background:var(--cream);
    border-bottom:1.5px solid var(--border);padding:0 24px;;width:100%
    overflow-x:auto;position:sticky;top:69px;z-index:99;gap:2px}
  .tab-bar::-webkit-scrollbar{height:3px}
  .tab-bar::-webkit-scrollbar-thumb{background:var(--border);border-radius:99px}
  .dtab{display:flex;align-items:center;gap:7px;padding:11px 16px;border:none;
    background:none;cursor:pointer;font-family:'DM Sans',sans-serif;font-size:13px;
    font-weight:500;color:var(--muted);border-bottom:2.5px solid transparent;
    white-space:nowrap;transition:all 0.15s;margin-bottom:-1.5px;flex-shrink:0}
  .dtab:hover{color:var(--ink);background:rgba(200,134,42,0.06)}
  .dtab.active{color:var(--ink);border-bottom-color:var(--amber);background:var(--paper)}
  .dtab-dot{width:7px;height:7px;min-width:7px;min-height:7px;max-width:7px;max-height:7px;border-radius:50%;background:var(--border);flex-shrink:0;display:inline-block}
  .dtab-dot.loading{background:var(--amber);animation:pulse 1s ease-in-out infinite}
  .dtab-dot.ready{background:#4caf7d}
  .dtab-badge{font-size:11px;color:var(--muted);background:var(--cream);
    border-radius:99px;padding:1px 7px;border:1px solid var(--border)}
  .dtab-x{width:18px;height:18px;border-radius:50%;border:none;background:none;
    display:flex;align-items:center;justify-content:center;cursor:pointer;
    font-size:13px;color:var(--muted);transition:all 0.15s;padding:0;flex-shrink:0}
  .dtab-x:hover{background:var(--border);color:var(--ink)}
  .add-tab{display:flex;align-items:center;gap:6px;padding:9px 14px;
    border:1.5px dashed var(--border);border-radius:8px;background:none;cursor:pointer;
    font-family:'DM Sans',sans-serif;font-size:13px;color:var(--muted);
    white-space:nowrap;margin-left:6px;transition:all 0.18s;flex-shrink:0}
  .add-tab:hover{border-color:var(--amber);color:var(--amber);background:var(--amber-pale)}
  @keyframes pulse{0%,100%{opacity:1}50%{opacity:0.4}}

  /* Buttons */
  .btn{padding:10px 20px;border-radius:10px;border:none;cursor:pointer;
    font-family:'DM Sans',sans-serif;font-size:14px;font-weight:500;
    transition:all 0.2s;display:inline-flex;align-items:center;gap:6px}
  .btn-primary{background:var(--ink);color:#fff}
  .btn-primary:hover{background:#2a2a2a;transform:translateY(-1px)}
  .btn-outline{background:transparent;color:var(--ink);border:1.5px solid var(--border)}
  .btn-outline:hover{border-color:var(--ink);background:var(--cream)}
  .btn-amber{background:var(--amber);color:#fff}
  .btn-amber:hover{background:var(--amber-light);transform:translateY(-1px)}
  .btn-ghost{background:transparent;color:var(--muted);border:none;padding:8px 12px}
  .btn-ghost:hover{color:var(--ink);background:var(--cream);border-radius:8px}
  .btn:disabled{opacity:0.4;cursor:not-allowed;transform:none!important}

  .main{flex:1;padding:40px 32px;max-width:960px;width:100%;margin-left:auto;margin-right:auto;display:block}

  /* Upload */
  .hero{text-align:center;padding:48px 0 36px}
  .hero h1{font-size:clamp(28px,5vw,48px);line-height:1.15;margin-bottom:12px}
  .hero h1 span{color:var(--amber)}
  .hero p{color:var(--muted);font-size:16px;font-weight:300;max-width:440px;margin:0 auto}
  .drop-zone{border:2px dashed var(--border);border-radius:var(--radius);
    padding:52px 32px;text-align:center;transition:all 0.25s;
    background:var(--cream);position:relative}
  .drop-zone:hover,.drop-zone.over{border-color:var(--amber);background:var(--amber-pale)}
  .drop-zone input{position:absolute;inset:0;opacity:0;width:100%;height:100%}
  .drop-icon{font-size:44px;margin-bottom:14px}
  .drop-zone h3{font-size:18px;margin-bottom:6px}
  .drop-zone p{color:var(--muted);font-size:14px}
  .ftypes{display:flex;gap:8px;justify-content:center;margin-top:16px;flex-wrap:wrap}
  .badge{padding:4px 12px;border-radius:20px;font-size:12px;font-weight:500;
    background:var(--paper);border:1px solid var(--border);color:var(--muted)}
  .badge.a{background:var(--amber-pale);border-color:var(--amber);color:var(--amber)}
  .divider{display:flex;align-items:center;gap:16px;margin:26px 0;color:var(--muted);font-size:14px}
  .divider::before,.divider::after{content:'';flex:1;height:1px;background:var(--border)}
  textarea{width:100%;min-height:140px;padding:16px;border-radius:var(--radius);
    border:1.5px solid var(--border);background:var(--cream);
    font-family:'DM Sans',sans-serif;font-size:15px;color:var(--ink);
    resize:vertical;transition:border-color 0.2s;line-height:1.6}
  textarea:focus{outline:none;border-color:var(--amber)}
  textarea::placeholder{color:var(--muted)}
  .gen-row{display:flex;justify-content:flex-end;margin-top:14px}

  /* Loading */
  .loading{text-align:center;padding:100px 20px}
  .spinner{width:52px!important;height:52px!important;min-width:52px;min-height:52px;max-width:52px;max-height:52px;border:3px solid var(--border);
    border-top-color:var(--amber);border-radius:50%;
    animation:spin 0.9s linear infinite;margin:0 auto 22px;display:block;flex-shrink:0}
  @keyframes spin{to{transform:rotate(360deg)}}
  .loading h2{font-size:24px;margin-bottom:10px}
  .loading p{color:var(--muted);font-size:15px}
  .dots span{display:inline-block;width:6px;height:6px;border-radius:50%;
    background:var(--amber);margin:0 3px;animation:bonce 1.2s ease-in-out infinite}
  .dots span:nth-child(2){animation-delay:0.2s}
  .dots span:nth-child(3){animation-delay:0.4s}
  @keyframes bonce{0%,80%,100%{transform:scale(0)}40%{transform:scale(1)}}

  /* Deck */
  .deck-hdr{display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:26px;flex-wrap:wrap;gap:14px}
  .deck-hdr h2{font-size:28px}
  .deck-meta{color:var(--muted);font-size:13px;margin-top:4px}
  .deck-acts{display:flex;gap:8px;flex-wrap:wrap}
  .prog-lbl{display:flex;justify-content:space-between;font-size:13px;color:var(--muted);margin-bottom:7px}
  .prog-bar{background:var(--border);border-radius:999px;height:6px;margin-bottom:26px;overflow:hidden}
  .prog-fill{height:100%;background:linear-gradient(90deg,var(--amber),var(--amber-light));border-radius:999px;transition:width 0.5s ease}
  .cnav{display:flex;align-items:center;justify-content:center;gap:20px;margin-bottom:22px}
  .ccnt{font-size:14px;color:var(--muted);font-weight:500;min-width:80px;text-align:center}
  .flip-card{perspective:1200px;width:100%;max-width:620px;height:300px;margin:0 auto 26px;cursor:pointer}
  .flip-inner{position:relative;width:100%;height:100%;transform-style:preserve-3d;
    transition:transform 0.55s cubic-bezier(0.4,0.2,0.2,1)}
  .flip-inner.flipped{transform:rotateY(180deg)}
  .flip-face{position:absolute;inset:0;backface-visibility:hidden;border-radius:var(--radius);
    padding:36px;display:flex;flex-direction:column;align-items:center;justify-content:center;
    box-shadow:var(--shadow);text-align:center}
  .ff{background:var(--ink);color:#fff}
  .fb{background:var(--amber-pale);color:var(--ink);transform:rotateY(180deg);border:1.5px solid var(--amber)}
  .clbl{font-size:11px;font-weight:600;letter-spacing:2px;text-transform:uppercase;opacity:0.5;margin-bottom:14px}
  .ctxt{font-size:clamp(15px,2.5vw,20px);line-height:1.5}
  .chint{font-size:12px;opacity:0.4;margin-top:18px}
  .rating{text-align:center;margin-bottom:26px}
  .rating-lbl{font-size:13px;color:var(--muted);margin-bottom:10px;font-weight:500}
  .rbtns{display:flex;gap:8px;justify-content:center;flex-wrap:wrap}
  .rbtn{padding:8px 14px;border-radius:8px;border:1.5px solid var(--border);
    cursor:pointer;font-family:'DM Sans',sans-serif;font-size:13px;font-weight:500;
    transition:all 0.18s;background:var(--paper);color:var(--ink)}
  .rbtn:hover{transform:translateY(-2px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
  .stats{display:flex;gap:14px;margin-bottom:22px;flex-wrap:wrap}
  .scard{flex:1;min-width:90px;background:var(--cream);border-radius:12px;
    padding:14px 18px;border:1.5px solid var(--border);text-align:center;
    transition:all 0.2s;cursor:pointer}
  .scard:hover{transform:translateY(-2px);box-shadow:0 4px 16px rgba(0,0,0,0.08)}
  .snum{font-family:'Playfair Display',serif;font-size:26px;color:var(--amber)}
  .slbl{font-size:12px;color:var(--muted);margin-top:2px;font-weight:500}
  .stabs{display:flex;gap:4px;border-bottom:1.5px solid var(--border);margin-bottom:22px}
  .stab{padding:10px 18px;border:none;background:none;cursor:pointer;
    font-family:'DM Sans',sans-serif;font-size:14px;font-weight:500;
    color:var(--muted);border-bottom:2px solid transparent;margin-bottom:-1.5px;transition:all 0.18s}
  .stab.on{color:var(--ink);border-bottom-color:var(--amber)}
  .stab:hover:not(.on){color:var(--ink)}
  .clist{display:flex;flex-direction:column;gap:10px}
  .citem{background:var(--cream);border-radius:12px;padding:18px 22px;
    border:1.5px solid var(--border);display:flex;gap:14px;align-items:flex-start;transition:border-color 0.2s}
  .citem:hover{border-color:var(--amber)}
  .cnum{font-family:'Playfair Display',serif;font-size:20px;color:var(--amber);min-width:28px}
  .cq{font-size:14px;font-weight:500;margin-bottom:5px}
  .ca{font-size:13px;color:var(--muted)}
  .sdot{width:10px;height:10px;border-radius:50%}
  .sdot.known{background:#4caf7d}.sdot.review{background:#ef9a4e}.sdot.new{background:var(--border)}
  .toast{position:fixed;bottom:24px;right:24px;z-index:300;
    background:var(--ink);color:#fff;padding:12px 20px;border-radius:10px;
    font-size:14px;font-weight:500;animation:tin 0.3s ease,tout 0.3s ease 2.5s forwards;
    box-shadow:0 8px 24px rgba(0,0,0,0.2)}
  @keyframes tin{from{opacity:0;transform:translateY(10px)}}
  @keyframes tout{to{opacity:0;transform:translateY(10px)}}
  @media(max-width:600px){
    .main{padding:22px 14px}.header{padding:14px 16px}
    .tab-bar{padding:0 12px}.flip-card{height:240px}.flip-face{padding:22px}
    .deck-hdr{flex-direction:column}
  }
`;

export default function App() {
  const [decks, setDecks] = useState(() => { const d = newDeck(); return [d]; });
  const [activeId, setActiveId] = useState(() => decks[0]?.id ?? 1);
  const [toast, setToast] = useState(null);
  const fileRefs = useRef({});

  const showToast = msg => { setToast(msg); setTimeout(() => setToast(null), 3000); };
  const upd = (id, patch) => setDecks(ds => ds.map(d => d.id === id ? { ...d, ...(typeof patch === "function" ? patch(d) : patch) } : d));
  const deck = decks.find(d => d.id === activeId) || decks[0];

  const addDeck = () => { const d = newDeck(); setDecks(ds => [...ds, d]); setActiveId(d.id); };

  const closeDeck = (id, e) => {
    e.stopPropagation();
    if (decks.length === 1) { const d = newDeck(); setDecks([d]); setActiveId(d.id); return; }
    const idx = decks.findIndex(d => d.id === id);
    const rest = decks.filter(d => d.id !== id);
    setDecks(rest);
    if (activeId === id) setActiveId(rest[Math.max(0, idx - 1)].id);
  };

  const handleFile = async (id, file) => {
    if (!file) return;
    upd(id, { fileName: "⏳ Parsing " + file.name + "..." });
    try {
      const text = await parseFile(file);
      upd(id, { notes: text, fileName: file.name });
      showToast(`✅ ${file.name} loaded!`);
    } catch (err) { upd(id, { fileName: "" }); showToast("❌ " + err.message); }
  };

  const handleDrop = useCallback((id, e) => {
    e.preventDefault(); upd(id, { dragOver: false });
    const file = e.dataTransfer.files[0]; if (file) handleFile(id, file);
  }, []);

  const handleGenerate = async (id) => {
    const d = decks.find(x => x.id === id);
    if (!d?.notes.trim()) return showToast("Please paste or upload notes first.");
    upd(id, { screen: "loading" });
    try {
      const cards = (await generateFlashcards(d.notes)).map((c, i) => ({ ...c, id: `${id}-${i}` }));
      const title = d.fileName && !d.fileName.startsWith("⏳") ? d.fileName.replace(/\.\w+$/, "") : "My Flashcard Deck";
      upd(id, { cards, title, screen: "deck", currentIdx: 0, flipped: false, reviews: {} });
    } catch { showToast("Error generating cards. Check API key & try again."); upd(id, { screen: "upload" }); }
  };

  const handleRating = (id, quality) => {
    const d = decks.find(x => x.id === id);
    const card = d.cards[d.currentIdx];
    const prev = d.reviews[card.id] || {};
    const updated = sm2(prev, quality);
    const status = quality >= 4 ? "known" : "review";
    const isLast = d.currentIdx >= d.cards.length - 1;
    upd(id, dx => ({
      reviews: { ...dx.reviews, [card.id]: { ...updated, status } },
      flipped: false,
      currentIdx: isLast ? dx.currentIdx : dx.currentIdx + 1,
    }));
    if (isLast) showToast("🎉 You've reviewed all cards!");
  };

  const { id, screen, cards, reviews, currentIdx, flipped, tab, filter, fileName, notes, dragOver, title } = deck;
  const known = Object.values(reviews).filter(r => r.status === "known").length;
  const rev = Object.values(reviews).filter(r => r.status === "review").length;
  const progress = cards.length ? Math.round((known / cards.length) * 100) : 0;

  return (
    <>
      <style>{S}</style>
      <div className="app">

        {/* Header */}
        <header className="header">
          <div className="logo">
            <div className="logo-icon">🧠</div>
            <span className="logo-text">Flashwise</span>
          </div>
          <span style={{ fontSize: 13, color: "var(--muted)" }}>{decks.length} deck{decks.length !== 1 ? "s" : ""} open</span>
        </header>

        {/* Deck Tab Bar */}
        <div className="tab-bar">
          {decks.map(d => {
            const dk = Object.values(d.reviews).filter(r => r.status === "known").length;
            const dotCls = d.screen === "loading" ? "loading" : d.screen === "deck" ? "ready" : "";
            return (
              <button key={d.id} className={`dtab${d.id === activeId ? " active" : ""}`} onClick={() => setActiveId(d.id)}>
                <div style={{ width: 7, height: 7, borderRadius: "50%", flexShrink: 0, background: dotCls === "loading" ? "#c8862a" : dotCls === "ready" ? "#4caf7d" : "#d8d0be", animation: dotCls === "loading" ? "pulse 1s ease-in-out infinite" : "none" }} />
                <span style={{ maxWidth: 130, overflow: "hidden", textOverflow: "ellipsis" }}>
                  {d.screen === "loading" ? "Generating…" : d.screen === "deck" ? d.title : d.fileName && !d.fileName.startsWith("⏳") ? d.fileName : "New Deck"}
                </span>
                {d.screen === "deck" && <span className="dtab-badge">{dk}/{d.cards.length}</span>}
                <span className="dtab-x" onClick={e => closeDeck(d.id, e)} title="Close deck">×</span>
              </button>
            );
          })}
          <button className="add-tab" onClick={addDeck}>＋ New Deck</button>
        </div>

        <main className="main">

          {/* ── Upload ── */}
          {screen === "upload" && (
            <>
              <div className="hero">
                <h1>Turn notes into<br /><span>smart flashcards</span></h1>
                <p>Upload your study material and let's generate a complete flashcard deck in seconds.</p>
              </div>

              <div
                className={`drop-zone${dragOver ? " over" : ""}`}
                onDragOver={e => { e.preventDefault(); upd(id, { dragOver: true }); }}
                onDragLeave={() => upd(id, { dragOver: false })}
                onDrop={e => handleDrop(id, e)}
              >
                <input
                  ref={el => fileRefs.current[id] = el}
                  type="file" accept=".txt,.pdf,.docx"
                  onClick={e => e.stopPropagation()}
                  onChange={e => { if (e.target.files[0]) handleFile(id, e.target.files[0]); }}
                />
                <div className="drop-icon">{fileName && !fileName.startsWith("⏳") ? "✅" : "📄"}</div>
                <h3
                  style={{ cursor: fileName && !fileName.startsWith("⏳") ? "default" : "pointer" }}
                  onClick={() => { if (!fileName || fileName.startsWith("⏳")) { const r = fileRefs.current[id]; if (r) { r.value = ""; r.click(); } } }}
                >
                  {fileName || "Drop your file here"}
                </h3>
                <p style={{ marginBottom: fileName && !fileName.startsWith("⏳") ? 14 : 0 }}>
                  {fileName && !fileName.startsWith("⏳") ? "File loaded — ready to generate!" : "or click to browse"}
                </p>
                {fileName && !fileName.startsWith("⏳") ? (
                  <button className="btn btn-outline"
                    style={{ marginTop: 4, fontSize: 13, padding: "6px 16px", color: "#e57373", borderColor: "#e57373" }}
                    onClick={e => { e.stopPropagation(); const r = fileRefs.current[id]; if (r) r.value = ""; upd(id, { fileName: "", notes: "" }); }}
                  >✕ Remove & upload different file</button>
                ) : !fileName ? (
                  <div className="ftypes">
                    <span className="badge a">.TXT</span>
                    <span className="badge">.PDF</span>
                    <span className="badge">.DOCX</span>
                  </div>
                ) : null}
              </div>

              <div className="divider">or paste your notes</div>
              <textarea placeholder="Paste your lecture notes, textbook excerpts, or any study material here..."
                value={notes} onChange={e => upd(id, { notes: e.target.value })} />
              <div className="gen-row">
                <button className="btn btn-amber" onClick={() => handleGenerate(id)} disabled={!notes.trim()}>
                  ✨ Generate Flashcards
                </button>
              </div>
            </>
          )}

          {/* ── Loading ── */}
          {screen === "loading" && (
            <div style={{ textAlign: "center", padding: "100px 20px" }}>
              <div style={{
                width: 52, height: 52, borderRadius: "50%",
                border: "3px solid #d8d0be", borderTopColor: "#c8862a",
                animation: "spin 0.9s linear infinite",
                margin: "0 auto 24px"
              }} />
              <h2 style={{ fontSize: 24, marginBottom: 10, fontFamily: "'Playfair Display', serif" }}>Generating your flashcards</h2>
              <p style={{ color: "#7a7060", fontSize: 15 }}>Reading your notes and creating study cards</p>
              <div style={{ display: "flex", justifyContent: "center", gap: 6, marginTop: 16 }}>
                {[0, 0.2, 0.4].map((delay, i) => (
                  <div key={i} style={{
                    width: 8, height: 8, borderRadius: "50%", background: "#c8862a",
                    animation: `bonce 1.2s ease-in-out ${delay}s infinite`
                  }} />
                ))}
              </div>
            </div>
          )}

          {/* ── Deck ── */}
          {screen === "deck" && (
            <>
              <div className="deck-hdr">
                <div>
                  <h2>{title}</h2>
                  <p className="deck-meta">{cards.length} cards</p>
                </div>
                <div className="deck-acts">
                  <button className="btn btn-ghost" onClick={() => upd(id, { currentIdx: 0, flipped: false })}>↺ Reset</button>
                  <button className="btn btn-outline" onClick={() => {
                    upd(id, { cards: [...cards].sort(() => Math.random() - 0.5), currentIdx: 0, flipped: false });
                    showToast("Cards shuffled!");
                  }}>🔀 Shuffle</button>
                </div>
              </div>

              {/* Stats */}
              <div className="stats">
                {[
                  { key: "all", label: "Total Cards", value: cards.length, color: "var(--amber)" },
                  { key: "known", label: "Known", value: known, color: "#4caf7d" },
                  { key: "review", label: "Review", value: rev, color: "#ef9a4e" },
                  { key: "mastered", label: "Mastered", value: `${progress}%`, color: "var(--amber)" },
                ].map(({ key, label, value, color }) => {
                  const fkey = key === "mastered" ? "known" : key;
                  return (
                    <div key={key} className="scard"
                      onClick={() => upd(id, d => ({ filter: d.filter === fkey ? "all" : fkey, tab: "list" }))}
                      style={{ border: filter === fkey ? `2px solid ${color}` : undefined, background: filter === fkey ? "var(--amber-pale)" : undefined }}
                      title={`Filter by ${label}`}
                    >
                      <div className="snum" style={{ color }}>{value}</div>
                      <div className="slbl">{label}</div>
                      <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 3, opacity: 0.7 }}>click to filter</div>
                    </div>
                  );
                })}
              </div>

              {/* Progress */}
              <div className="prog-lbl"><span>Progress</span><span>{known} / {cards.length} known</span></div>
              <div className="prog-bar"><div className="prog-fill" style={{ width: `${progress}%` }} /></div>

              {/* Sub-tabs */}
              <div className="stabs">
                <button className={`stab${tab === "study" ? " on" : ""}`} onClick={() => upd(id, { tab: "study" })}>Study Mode</button>
                <button className={`stab${tab === "list" ? " on" : ""}`} onClick={() => upd(id, { tab: "list" })}>All Cards</button>
              </div>

              {/* Study */}
              {tab === "study" && cards.length > 0 && (
                <>
                  <div className="cnav">
                    <button className="btn btn-outline" style={{ padding: "8px 14px" }}
                      onClick={() => upd(id, d => ({ currentIdx: Math.max(0, d.currentIdx - 1), flipped: false }))}
                      disabled={currentIdx === 0}>←</button>
                    <span className="ccnt">{currentIdx + 1} / {cards.length}</span>
                    <button className="btn btn-outline" style={{ padding: "8px 14px" }}
                      onClick={() => upd(id, d => ({ currentIdx: Math.min(d.cards.length - 1, d.currentIdx + 1), flipped: false }))}
                      disabled={currentIdx === cards.length - 1}>→</button>
                  </div>

                  <div className="flip-card" onClick={() => upd(id, d => ({ flipped: !d.flipped }))}>
                    <div className={`flip-inner${flipped ? " flipped" : ""}`}>
                      <div className="flip-face ff">
                        <div className="clbl">Question</div>
                        <div className="ctxt">{cards[currentIdx].question}</div>
                        <div className="chint">Click to reveal answer</div>
                      </div>
                      <div className="flip-face fb">
                        <div className="clbl">Answer</div>
                        <div className="ctxt">{cards[currentIdx].answer}</div>
                        <div className="chint">Rate your recall below</div>
                      </div>
                    </div>
                  </div>

                  {flipped && (
                    <div className="rating">
                      <div className="rating-lbl">How well did you know this?</div>
                      <div className="rbtns">
                        {[{ q: 1, l: "😵 Blackout" }, { q: 2, l: "😕 Hard" }, { q: 3, l: "😐 Okay" }, { q: 4, l: "🙂 Good" }, { q: 5, l: "🎯 Perfect" }]
                          .map(({ q, l }) => <button key={q} className={`rbtn r${q}`} onClick={() => handleRating(id, q)}>{l}</button>)}
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* List */}
              {tab === "list" && (
                <>
                  <div style={{ display: "flex", gap: 8, marginBottom: 18, flexWrap: "wrap", alignItems: "center" }}>
                    <span style={{ fontSize: 13, color: "var(--muted)", fontWeight: 500 }}>Filter:</span>
                    {[
                      { key: "all", label: `All (${cards.length})` },
                      { key: "known", label: `✅ Known (${known})` },
                      { key: "review", label: `🔄 Review (${rev})` },
                      { key: "new", label: `🆕 New (${cards.length - known - rev})` },
                    ].map(({ key, label }) => (
                      <button key={key} onClick={() => upd(id, { filter: key })} style={{
                        padding: "6px 14px", borderRadius: 20, border: "1.5px solid",
                        borderColor: filter === key ? "var(--amber)" : "var(--border)",
                        background: filter === key ? "var(--amber-pale)" : "var(--paper)",
                        color: filter === key ? "var(--amber)" : "var(--muted)",
                        cursor: "pointer", fontSize: 13, fontWeight: 500,
                        fontFamily: "'DM Sans',sans-serif", transition: "all 0.18s",
                      }}>{label}</button>
                    ))}
                  </div>
                  <div className="clist">
                    {cards
                      .map((c, i) => ({ c, i, r: reviews[c.id] }))
                      .filter(({ r }) => filter === "all" || (r?.status || "new") === filter)
                      .map(({ c, i, r }) => (
                        <div key={c.id} className="citem">
                          <div className="cnum">{i + 1}</div>
                          <div style={{ flex: 1 }}>
                            <div className="cq">{c.question}</div>
                            <div className="ca">{c.answer}</div>
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
                            <div className={`sdot ${r?.status || "new"}`} />
                            <span style={{ fontSize: 10, color: "var(--muted)", textTransform: "capitalize" }}>{r?.status || "new"}</span>
                          </div>
                        </div>
                      ))
                    }
                    {filter !== "all" && cards.filter(c => (reviews[c.id]?.status || "new") === filter).length === 0 && (
                      <div style={{ textAlign: "center", padding: "40px 20px", color: "var(--muted)" }}>
                        <div style={{ fontSize: 32, marginBottom: 12 }}>🃏</div>
                        <p>No cards in this category yet.<br />Study some cards to see them here!</p>
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          )}
        </main>

        {toast && <div className="toast">{toast}</div>}
      </div>
    </>
  );
}
