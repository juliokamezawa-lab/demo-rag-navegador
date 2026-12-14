// Demo de RAG 100% no navegador: recuperação BM25 (MiniSearch) + resposta extrativa com citação.
(function () {
  const $ = (s) => document.querySelector(s);
  const log = $("#log"), form = $("#form"), input = $("#q"), send = $("#send");

  const STOP = new Set(("a o e é de da do das dos em no na nos nas um uma uns umas para pra por com sem que se " +
    "como qual quais quando onde porque por que eu me meu minha você voce seu sua isso isto esse essa este esta " +
    "ao aos à às mais muito muita já não nao sim ou mas tem ter ser estar foi sobre fazer faço diz dizer lidar " +
    "algo alguma algum coisa coisas sobre ele ela eles elas lhe lhes há ha também tambem só so nos nós").split(" "));

  // sinônimos simples: aproximam a pergunta do vocabulário dos e-books (a parte "híbrida" da busca)
  const SYN = {
    ansiedade: ["medo", "preocupacao", "pior", "futuro", "imagina"],
    ansioso: ["medo", "preocupacao", "pior"],
    preocupacao: ["depende", "controla", "medo"],
    raiva: ["ira", "reacao", "calma", "irritacao"],
    irritacao: ["ira", "raiva", "reacao"],
    acordar: ["amanhecer", "manha", "acordo"],
    manha: ["amanhecer", "acordar"],
    noite: ["exame", "dia", "seneca"],
    controle: ["depende", "controla", "controlei"],
    controlar: ["depende", "controla"],
    morte: ["morrer", "tempo", "perda"],
    perda: ["perdeu", "demissao", "termino"],
    tristeza: ["dor", "sofrimento", "fase", "dificil"],
    sofrimento: ["dor", "julgamento", "obstaculo"],
    dificuldade: ["obstaculo", "dificil", "fase"],
    coragem: ["medo", "corajosos"],
    disciplina: ["habito", "treino", "pratica"],
    habitos: ["habito", "treino", "pratica"],
    desconforto: ["minimo", "pobreza", "conforto"],
  };

  const norm = (t) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const tokens = (t) => norm(t).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w));

  let ms = null, docs = [];

  fetch("index.json")
    .then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then((data) => {
      docs = data.docs;
      ms = new MiniSearch({
        fields: ["text", "section", "book"],
        storeFields: ["book", "page", "section", "text"],
        processTerm: (term) => { const w = norm(term); return w.length > 1 && !STOP.has(w) ? w : null; },
        searchOptions: { boost: { section: 2.2 }, fuzzy: 0.2, prefix: true, combineWith: "OR" },
      });
      ms.addAll(docs);
      const books = new Set(docs.map((d) => d.book)).size;
      $("#stat").textContent = `${docs.length} trechos · ${books} e-books`;
      send.disabled = false;
    })
    .catch(() => {
      $("#stat").textContent = "erro ao carregar";
      addBot(`<p class="err">Não consegui carregar o índice. Recarregue a página.</p>`);
    });

  function retrieve(q) {
    const base = tokens(q);
    if (!base.length) return { hits: [], terms: [] };
    const extra = base.flatMap((w) => SYN[w] || []);
    const query = base.join(" ") + (extra.length ? " " + extra.join(" ") : "");
    const hits = ms.search(query, {
      boostDocument: (id, term) => (base.includes(norm(term)) ? 1.6 : 1),
    });
    return { hits, terms: [...new Set([...base, ...extra])] };
  }

  // limpa rótulos de layout: "DIA 2 DE 30 · LIÇÃO DO DIA", atribuições em caixa alta, "A ideia."
  function tidy(t, section) {
    t = t.replace(/\s*\[…\]$/, "");
    t = t.replace(/(?:^|\s)(?:[A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9][A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9.,:]+\s+|·\s+)+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ“"][a-záéíóúâêôãõç]|“|$)/g, " ");
    t = t.replace(/(A ideia|Por que funciona)\.\s*/g, "");
    if (section && t.trim().startsWith(section)) t = t.trim().slice(section.length);
    return t.replace(/\s+/g, " ").trim();
  }

  // 1–2 frases do trecho que mais cobrem os termos da pergunta
  function bestSentence(text, terms, section) {
    const clean = tidy(text, section);
    const sents = clean.split(/(?<=[.!?”])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ“"])/).filter((x) => x.length > 20);
    if (!sents.length) return clean;
    let bi = 0, bestScore = -1;
    sents.forEach((x, i) => {
      const n = norm(x);
      const sc = terms.reduce((a, t) => a + (n.includes(t.slice(0, Math.max(4, t.length - 2))) ? 1 : 0), 0) - i * 0.05;
      if (sc > bestScore) { bestScore = sc; bi = i; }
    });
    let out = sents[bi];
    if (out.length < 170 && sents[bi + 1]) out += " " + sents[bi + 1];
    return out;
  }

  function highlight(text, terms) {
    let html = esc(text);
    const stems = terms.filter((t) => t.length > 3).map((t) => t.slice(0, Math.max(4, t.length - 2)));
    if (!stems.length) return html;
    // destaca palavras cuja forma sem acento começa com algum radical da pergunta
    return html.replace(/[\p{L}]+/gu, (w) => (stems.some((s) => norm(w).startsWith(s)) ? `<mark>${w}</mark>` : w));
  }

  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function answer(q) {
    const { hits, terms } = retrieve(q);
    const top = hits[0];
    if (!top || top.score < 4) {
      return `<p>Não encontrei isso nos e-books. Tente perguntar sobre ansiedade, controle, rotina da manhã, raiva, perdas ou o exame da noite.</p>
        <p class="empty">Sem trecho relevante, o bot diz que não encontrou em vez de inventar.</p>`;
    }
    const chosen = hits.filter((h) => h.score >= top.score * 0.45).slice(0, 3);
    const lines = chosen.map((h, i) => {
      const s = bestSentence(h.text, terms, h.section);
      const lead = i === 0 ? `Em <b>${esc(h.book)}</b>, na seção “${esc(h.section)}”:` : i === 1 ? `Em ${esc(h.book)} aparece também:` : `E ainda:`;
      return `<p>${lead} ${esc(s)} <button class="cite" data-k="${i}" aria-label="Abrir fonte ${i + 1}">[${i + 1}]</button></p>`;
    });
    const sources = chosen.map((h, i) => `
      <div class="src" data-k="${i}">
        <button type="button" aria-expanded="false"><span class="k">[${i + 1}]</span>
          <span>${esc(h.book)} · ${esc(h.section)}</span><span class="pg">p. ${h.page}<span class="chev">›</span></span></button>
        <div class="ex">${highlight(h.text, terms)}<div class="score mono">relevância BM25 ${h.score.toFixed(1)}</div></div>
      </div>`).join("");
    return lines.join("") + `<div class="sources">${sources}</div>`;
  }

  function addUser(text) {
    const el = document.createElement("div");
    el.className = "msg user"; el.textContent = text;
    log.appendChild(el); log.scrollTop = log.scrollHeight;
  }
  function addBot(html) {
    const el = document.createElement("div");
    el.className = "msg bot"; el.innerHTML = `<div class="body">${html}</div>`;
    log.appendChild(el); log.scrollTop = log.scrollHeight;
    return el;
  }

  function ask(q) {
    q = q.trim();
    if (!q || !ms) return;
    addUser(q);
    input.value = ""; send.disabled = true;
    const wait = addBot(`<div class="skel" aria-label="buscando"><i></i><i></i><i></i></div>`);
    setTimeout(() => {
      wait.querySelector(".body").innerHTML = answer(q);
      send.disabled = false; input.focus();
      log.scrollTop = log.scrollHeight;
    }, 450);
  }

  form.addEventListener("submit", (e) => { e.preventDefault(); ask(input.value); });
  $("#examples").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); });
  log.addEventListener("click", (e) => {
    const cite = e.target.closest(".cite");
    const head = e.target.closest(".src > button");
    let src = null;
    if (cite) src = cite.closest(".body").querySelector(`.src[data-k="${cite.dataset.k}"]`);
    if (head) src = head.parentElement;
    if (!src) return;
    const open = cite ? true : !src.classList.contains("open");
    src.classList.toggle("open", open);
    src.querySelector("button").setAttribute("aria-expanded", open);
    if (cite) src.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
})();
