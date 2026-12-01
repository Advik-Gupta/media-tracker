/* ============================================================
   TITLE SEARCH - the type-ahead used by My List and the universe
   editor. Matches against every catalogued title first (instant,
   offline), then asks ratingraph for anything else after a pause.

   TitleSearch.attach({ input, box, onPick, onEnter, isAdded, foot })
     onPick(pick)     a row was chosen. pick.source is "local" or
                      "remote"; a remote hit that matches a catalogued
                      title is handed over as that local entry instead.
     onEnter(text)    Enter with nothing highlighted (optional).
     isAdded(pick)    true -> the row shows as already added.
     foot             footer text under the results (optional).
     inline           true -> results sit in the flow, not a dropdown.
   ============================================================ */

window.TitleSearch = (() => {
  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  const norm = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/^(the|a|an)\s+/, "")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();

  const initials = (t) =>
    String(t || "")
      .replace(/^(The|A|An)\s+/i, "")
      .split(/[\s:\-–]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();

  let INDEX = null;

  function uniNames() {
    const out = {};
    (typeof UNIVERSES !== "undefined" ? UNIVERSES : []).forEach(
      (u) => (out[u.id] = u),
    );
    return out;
  }

  function build() {
    const out = [];
    const seen = new Set();
    const cats = window.CATALOGUES || {};
    const unis = uniNames();

    Object.entries(cats).forEach(([uni, cat]) => {
      resolvedItems(cat).forEach((it) => {
        if (it.alias || !it.title) return;
        const ref = progressRef(uni, it).join("/");
        if (seen.has(ref)) return;
        seen.add(ref);
        const file = it.poster || (cat.posters && cat.posters[it.id]);
        const poster = !file
          ? null
          : /^https?:\/\//.test(file) || file.startsWith("assets/")
            ? file
            : (cat.imgDir || "") + file;
        out.push({
          source: "local",
          uni,
          uniName: (unis[uni] || {}).name || "",
          id: it.film || it.id,
          film: it.film || null,
          title: it.title,
          sub: it.sub || "",
          year: (it.release || "").slice(0, 4),
          mins: it.mins,
          eps: it.eps,
          link: it.link,
          poster,
          n: norm(it.title),
        });
      });
    });

    /* Universe pages only load their own catalogue; the film registry is on
       every page and covers the rest. */
    if (typeof FILMS !== "undefined") {
      for (const [key, f] of Object.entries(FILMS)) {
        if (!f || !f.title || seen.has(`${SHARED_BUCKET}/${key}`)) continue;
        seen.add(`${SHARED_BUCKET}/${key}`);
        out.push({
          source: "local",
          uni: null,
          uniName: "",
          id: key,
          film: key,
          title: f.title,
          sub: "",
          year: (f.release || "").slice(0, 4),
          mins: f.mins,
          tv: f.type === "tv",
          poster: f.poster || null,
          n: norm(f.title),
        });
      }
    }
    return out;
  }

  const index = () => INDEX || (INDEX = build());
  const reset = () => {
    INDEX = null;
  };

  function search(q, limit = 8) {
    const nq = norm(q);
    if (nq.length < 2) return [];
    const terms = nq.split(" ").filter(Boolean);

    return index()
      .map((e) => {
        let score;
        if (e.n === nq) score = 1000;
        else if (e.n.startsWith(nq)) score = 800;
        else if (e.n.includes(nq)) score = 600;
        else {
          const tokens = e.n.split(" ");
          let exact = 0;
          const all = terms.every((t) => {
            const hit = tokens.find(
              (tok) => tok === t || (t.length >= 3 && tok.startsWith(t)),
            );
            if (hit === t) exact += 1;
            return !!hit;
          });
          if (!all) return null;
          score = 300 + exact * 40;
        }
        return { e, score: score - Math.abs(e.n.length - nq.length) * 0.4 };
      })
      .filter(Boolean)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit)
      .map((x) => x.e);
  }

  /* Same title (and year, give or take one) already catalogued? */
  function match(title, year) {
    const nt = norm(title);
    const hits = index().filter((e) => e.n === nt);
    if (!hits.length) return null;
    if (!year) return hits[0];
    const exact = hits.find((e) => String(e.year) === String(year));
    if (exact) return exact;
    return (
      hits.find((e) => Math.abs(Number(e.year) - Number(year)) <= 1) || null
    );
  }

  const thumb = (p) => `
    <span class="wl-sugg-thumb${p.poster ? "" : " ph"}">
      <span class="ph-init">${esc(initials(p.title))}</span>
      ${p.poster ? `<img src="${esc(p.poster)}" alt="" loading="lazy" onerror="this.closest('.wl-sugg-thumb').classList.add('ph');this.remove();">` : ""}
    </span>`;

  function attach(opts) {
    const { input, box } = opts;
    if (!input || !box) return null;
    const DEBOUNCE = opts.debounce || 1200;

    let local = [];
    let remote = [];
    let rows = [];
    let active = -1;
    let state = "idle";
    let timer = null;
    let abort = null;

    const added = (p) => !!(opts.isAdded && opts.isAdded(p));

    function extras() {
      const known = new Set(local.map((e) => norm(e.title)));
      return remote.filter((r) => !known.has(norm(r.title)));
    }

    function render() {
      const typed = input.value.trim();
      local = search(typed, opts.limit || 8);
      const more = extras();
      rows = [...local, ...more];
      if (active >= rows.length) active = -1;

      const row = (p, i) => {
        const done = added(p);
        const meta =
          p.source === "remote"
            ? `${p.year || "-"}${p.endYear ? `–${p.endYear}` : ""} · ${p.kind === "series" ? "Series" : "Film"}`
            : `${p.sub ? esc(p.sub) + " · " : ""}${p.year || "-"}${p.uniName ? ` · ${esc(p.uniName)}` : p.tv ? " · Series" : ""}`;
        return `
          <button type="button" class="wl-sugg${p.source === "remote" ? " wl-remote" : ""}${done ? " is-added" : ""}${i === active ? " active" : ""}"
                  data-row="${i}"${done ? " aria-disabled=\"true\"" : ""}>
            ${thumb(p)}
            <span class="wl-sugg-text"><b>${esc(p.title)}</b><small>${meta}</small></span>
            ${done ? '<span class="wl-sugg-cta">Added</span>' : opts.cta ? `<span class="wl-sugg-cta">${esc(opts.cta)}</span>` : p.source === "remote" ? '<span class="wl-sugg-cta">Add</span>' : ""}
          </button>`;
      };

      const localRows = local.map((p, i) => row(p, i)).join("");
      const remoteRows = more.map((p, i) => row(p, local.length + i)).join("");

      const banner =
        state === "waiting" && typed.length >= 2
          ? `<div class="wl-sugg-state">Searching further in a moment…</div>`
          : state === "loading"
            ? `<div class="wl-sugg-state"><i class="spinner"></i>Searching ratingraph…</div>`
            : state === "failed"
              ? `<div class="wl-sugg-state">Could not reach ratingraph. Catalogued titles still work.</div>`
              : state === "done" && !more.length && typed.length >= 2
                ? `<div class="wl-sugg-state">Nothing else found.</div>`
                : "";

      if (!localRows && !remoteRows && !banner) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }

      const foot =
        typeof opts.foot === "function" ? opts.foot(typed) : opts.foot;
      box.innerHTML =
        localRows +
        (remoteRows
          ? `<div class="wl-sugg-head">Elsewhere</div>${remoteRows}`
          : "") +
        banner +
        (foot ? `<div class="wl-sugg-foot">${foot}</div>` : "");
      box.hidden = false;
    }

    function scheduleRemote() {
      clearTimeout(timer);
      if (abort) abort.abort();
      remote = [];
      const q = input.value.trim();
      if (q.length < 2 || typeof RatingGraph === "undefined") {
        state = "idle";
        return;
      }
      state = "waiting";
      timer = setTimeout(async () => {
        state = "loading";
        render();
        abort = new AbortController();
        try {
          const found = await RatingGraph.search(q, { signal: abort.signal });
          if (input.value.trim() !== q) return;
          remote = found.map((r) => ({
            ...r,
            source: "remote",
            rgId: r.id,
          }));
          state = "done";
        } catch (e) {
          if (e.name === "AbortError") return;
          state = "failed";
        }
        render();
      }, DEBOUNCE);
    }

    function pick(i) {
      const p = rows[i];
      if (!p || added(p)) return;
      if (p.source === "remote") {
        const known = match(p.title, p.year);
        if (known) return opts.onPick(known, p);
      }
      opts.onPick(p);
    }

    function highlight() {
      box.querySelectorAll(".wl-sugg").forEach((b) =>
        b.classList.toggle("active", Number(b.dataset.row) === active),
      );
      const cur = box.querySelector(".wl-sugg.active");
      if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
    }

    input.addEventListener("input", () => {
      active = -1;
      scheduleRemote();
      render();
    });
    input.addEventListener("focus", () => {
      if (input.value.trim().length >= 2) render();
    });
    input.addEventListener("keydown", (ev) => {
      if (ev.key === "ArrowDown" && rows.length) {
        ev.preventDefault();
        active = (active + 1) % rows.length;
        highlight();
      } else if (ev.key === "ArrowUp" && rows.length) {
        ev.preventDefault();
        active = (active - 1 + rows.length) % rows.length;
        highlight();
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        if (active >= 0) pick(active);
        else if (opts.onEnter) opts.onEnter(input.value.trim());
        else if (rows.length) pick(0);
      } else if (ev.key === "Escape" && !opts.inline) {
        box.hidden = true;
      }
    });
    box.addEventListener("mousedown", (ev) => {
      if (ev.target.closest(".wl-sugg")) ev.preventDefault();
    });
    box.addEventListener("click", (ev) => {
      const b = ev.target.closest(".wl-sugg");
      if (b) pick(Number(b.dataset.row));
    });
    if (!opts.inline) {
      document.addEventListener("click", (ev) => {
        if (!ev.target.closest || (ev.target !== input && !box.contains(ev.target)))
          box.hidden = true;
      });
    }

    return {
      refresh: render,
      highlighted: () => (active >= 0 ? rows[active] : null),
      clear() {
        input.value = "";
        clearTimeout(timer);
        if (abort) abort.abort();
        remote = [];
        local = [];
        rows = [];
        active = -1;
        state = "idle";
        box.hidden = true;
        box.innerHTML = "";
      },
    };
  }

  return { attach, search, match, norm, reset, index, initials, esc };
})();
