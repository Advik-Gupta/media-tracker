(() => {
  const UNIVERSE = document.body.dataset.universe;
  const CAT = (window.CATALOGUES || {})[UNIVERSE];
  if (!CAT) {
    if (document.body.dataset.mine === "1") return;
    console.error(
      `No catalogue registered for "${UNIVERSE}". Is its data file loaded?`,
    );
    return;
  }

  Store.migrateLinks();

  /* Re-read on reload(): the universe editor can change the catalogue
     (and, for your own universes, its groupings) while the page is open. */
  let DATA, TYPE_META, REL_META, SAGA_META, PHASE_META, WATCH_BLOCKS, ERAS;
  function readCatalogue() {
    DATA = CAT.items.map((it) =>
      typeof resolveFilm === "function" && it.film ? resolveFilm(it) : it,
    );
    TYPE_META = CAT.types;
    REL_META = CAT.rel;
    SAGA_META = CAT.saga;
    PHASE_META = CAT.phase;
    WATCH_BLOCKS = CAT.watchBlocks;
    ERAS = CAT.eras;
  }
  readCatalogue();

  const refOf = (it) => progressRef(UNIVERSE, it);
  const isWatched = (it) => {
    if (Store.has(...refOf(it))) return true;
    const reg = typeof FILMS !== "undefined" ? FILMS[it.film] : null;
    if (it.type !== "show" && !(reg && reg.type === "tv")) return false;
    const tracked = trackedProgress(it);
    return !!(tracked && tracked.total > 0 && tracked.done >= tracked.total);
  };
  const sameWork = (a, b) => {
    const x = refOf(a),
      y = refOf(b);
    return x[0] === y[0] && x[1] === y[1];
  };

  const posterKey = (it) =>
    it.film || it.link || `${UNIVERSE}/${it.alias || it.id}`;

  const posterSrc = (it) => {
    const own = Store.posterOf(posterKey(it));
    if (own) return own;
    const f = it.poster || (CAT.posters && CAT.posters[it.id]);
    if (!f) return null;
    if (/^https?:\/\//.test(f) || f.startsWith("assets/")) return f;
    return CAT.imgDir + f;
  };

  const initials = (title) =>
    title
      .replace(/^(The|A|Star Wars:?)\s+/i, "")
      .split(/[\s:-–-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();

  function posterHTML(it, cls) {
    const src = posterSrc(it);
    const fallback = `<span class="ph-init">${initials(it.title)}</span>`;
    const stamp = STAMP;
    if (!src) return `<div class="${cls} ph">${fallback}${stamp}</div>`;
    return `<div class="${cls}">${fallback}<img src="${src}" alt="Poster for ${esc(it.title)}"
      loading="lazy" decoding="async"
      onerror="this.closest('.${cls}').classList.add('ph'); this.remove();">${stamp}</div>`;
  }

  const esc = (s) =>
    String(s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  const KIND = document.body.dataset.kind || "movie";
  const IS_TIMELINE_KIND = KIND === "movie";
  const VIEWS = IS_TIMELINE_KIND ? ["timeline", "rows"] : ["grid", "rows"];
  const VIEW_KEY = IS_TIMELINE_KIND ? "wv.view" : "wv.view.list";

  const savedView = localStorage.getItem(VIEW_KEY);

  const state = {
    view: VIEWS.includes(savedView) ? savedView : VIEWS[0],
    sort: "watch",
    reversed: false,
    rel: new Set(),
    type: new Set(),
    phase: new Set(),
    genre: new Set(),
    minRating: 0,
    status: null,
    query: "",
  };

  /* How you like this universe sorted is remembered with your other prefs. */
  const SORT_KEY = "mediavault.sort";
  const readSorts = () => {
    try {
      return JSON.parse(localStorage.getItem(SORT_KEY) || "{}") || {};
    } catch {
      return {};
    }
  };
  if (document.querySelector(`#sortChips [data-sort="${readSorts()[UNIVERSE]}"]`))
    state.sort = readSorts()[UNIVERSE];
  document
    .querySelectorAll("#sortChips .chip[data-sort]")
    .forEach((c) => c.classList.toggle("active", c.dataset.sort === state.sort));

  const el = {
    list: document.getElementById("list"),
    empty: document.getElementById("empty"),
    drawer: document.getElementById("drawer"),
    filterToggle: document.getElementById("filterToggle"),
    search: document.getElementById("search"),
    sheet: document.getElementById("sheet"),
    sheetBody: document.getElementById("sheetBody"),
    sheetBackdrop: document.getElementById("sheetBackdrop"),
  };

  const SORTERS = {
    watch: (a, b) => a.w - b.w,
    release: (a, b) => a.release.localeCompare(b.release) || a.w - b.w,
    chrono: (a, b) => a.chrono - b.chrono || a.w - b.w,
    relevance: (a, b) => relOf(a).rank - relOf(b).rank || a.w - b.w,
    rating: (a, b) => (ratingOf(b) ?? -1) - (ratingOf(a) ?? -1) || a.w - b.w,
    mine: (a, b) => Journal.stars(refOf(b)) - Journal.stars(refOf(a)) || a.w - b.w,
  };

  const ratingOf = (it) =>
    typeof it.rgRating === "number"
      ? it.rgRating
      : typeof it.score === "number"
        ? it.score
        : null;

  const genresOf = (it) => (Array.isArray(it.genres) ? it.genres : []);

  const GROUPERS = {
    watch: (it) => {
      const side = CAT.sideGroup;
      if (side && it.saga === side.saga) {
        return { key: "side", title: side.title, sub: side.sub };
      }
      const n = (
        WATCH_BLOCKS.find((b) => it.w <= b.max) ||
        WATCH_BLOCKS[WATCH_BLOCKS.length - 1]
      ).phase;
      const p = PHASE_META[n] || { label: "Other", sub: "" };
      return { key: "p" + n, title: p.label, sub: p.sub };
    },
    release: (it) => {
      const y = it.release.slice(0, 4);
      return {
        key: y,
        title: y,
        sub: isFuture(it.release) ? "Upcoming" : "Released",
      };
    },
    chrono: (it) => {
      const e = ERAS.find((x) => it.chrono < x.max) || ERAS[ERAS.length - 1];
      return { key: e.key, title: e.title, sub: e.sub };
    },
    relevance: (it) => {
      const r = relOf(it);
      return { key: it.rel, title: r.label, sub: r.blurb };
    },

    rating: (it) => {
      const r = ratingOf(it);
      if (r == null) return { key: "unrated", title: "Not rated", sub: "" };
      const band = Math.floor(r);
      return {
        key: `r${band}`,
        title: `${band}.0 and up`,
        sub: "",
      };
    },

    mine: (it) => {
      const n = Journal.stars(refOf(it));
      return n
        ? { key: `m${n}`, title: Journal.WORDS[n], sub: `${n} of 5` }
        : { key: "m0", title: "Not rated by you", sub: "" };
    },
  };

  function visible() {
    const q = state.query.trim().toLowerCase();

    return DATA.filter((it) => {
      if (state.rel.size && !state.rel.has(it.rel)) return false;
      if (state.type.size && !state.type.has(it.type))
        return false;

      if (state.genre.size) {
        const g = genresOf(it);
        if (!g.some((x) => state.genre.has(x))) return false;
      }

      if (state.minRating) {
        const r = ratingOf(it);
        if (r == null || r < state.minRating) return false;
      }

      if (state.phase.size) {
        const tokens = [it.saga, it.phase ? "p" + it.phase : null].filter(
          Boolean,
        );
        if (!tokens.some((t) => state.phase.has(t))) return false;
      }

      const isDone = isWatched(it);
      if (state.status === "unwatched" && isDone) return false;
      if (state.status === "watched" && !isDone) return false;
      if (state.status === "released" && isFuture(it.release)) return false;

      if (q) {
        const hay =
          `${it.title} ${it.sub || ""} ${it.note || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  /* Only the anime library stamps what you have seen; elsewhere the filled
     tick says it. */
  const STAMP = document.body.dataset.mode === "anime" ? '<span class="stamp">Seen</span>' : "";
  const CHECK_SVG =
    '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5 5.5 11 12 3.5"/></svg>';

  function indexLabel(it) {
    return {
      watch: it.w > 200 ? `X${it.w - 200}` : it.w,
      release: it.release.slice(0, 4),
      chrono: it.cLabel,
      relevance: it.w > 200 ? `X${it.w - 200}` : it.w,
    }[state.sort] ?? it.w;
  }

  const typeOf = (it) =>
    TYPE_META[it.type] || {
      label: it.type,
      short: String(it.type).toUpperCase(),
      color: "var(--dim)",
    };
  const relOf = (it) =>
    REL_META[it.rel] || {
      label: it.rel,
      rank: 9,
      color: "var(--dim)",
      blurb: "",
    };

  const metaLine = (it, type) =>
    [
      it.release ? it.release.slice(0, 4) : "",
      it.eps ? `${it.eps} episodes` : it.mins ? fmtRuntime(it.mins) : "",
      type.label === "Film" ? "" : esc(type.label),
    ]
      .filter(Boolean)
      .join(" · ");

  function timelineItem(it, i) {
    const watched = isWatched(it);
    const type = typeOf(it);
    const rel = relOf(it);

    const wrap = document.createElement("div");
    wrap.className = `tl-item${i % 2 ? " right" : ""}${watched ? " done" : ""}`;
    wrap.style.setProperty("--rc", rel.color);
    wrap.dataset.id = it.film || it.id;
    wrap.dataset.flip = it.id;

    wrap.innerHTML = `
      <span class="tl-node"></span>
      <article class="tl-card" tabindex="0" role="button" aria-label="${esc(it.title)} - open details">
        <span class="tl-num">${indexLabel(it)}</span>
        ${posterHTML(it, "tl-poster")}
        <div class="tl-body">
          <h3 class="tl-title">${esc(it.title)}</h3>
          ${it.sub ? `<p class="tl-sub">${esc(it.sub)}</p>` : ""}
          <div class="tl-badges">
            <span class="badge rel">${rel.label}</span>
            ${it.upcoming ? '<span class="badge up">Upcoming</span>' : ""}
            <span class="tl-meta-text">${metaLine(it, type)}</span>
            ${Journal.mark(refOf(it))}
          </div>
          ${it.note ? `<p class="tl-note">${esc(it.note)}</p>` : ""}
        </div>
        <button class="tl-check" aria-label="${watched ? "Mark unwatched" : "Mark watched"}">${CHECK_SVG}</button>
      </article>`;

    bindCard(wrap, it, wrap.querySelector(".tl-card"));
    return wrap;
  }

  const SERIES_BY_TMDB = (() => {
    const map = new Map();
    const counts = window.SERIES_COUNTS || {};
    for (const [uni, meta] of Object.entries(counts)) {
      (meta.perShow || []).forEach((sh) => map.set(sh.id, { uni, show: sh }));
    }
    return map;
  })();

  const EP_RE = /^e(\d+)-\d+x\d+$/;

  const mineCache = new Map();
  if (Store.onChange) Store.onChange(() => mineCache.clear());

  function trackedProgress(it) {
    const tmdb = it.tmdb || (typeof FILMS !== "undefined" && FILMS[it.film] && FILMS[it.film].tmdb);
    if (!tmdb) return null;

    if (typeof UserVault !== "undefined" && UserVault.has(tmdb)) {
      if (!mineCache.has(tmdb)) mineCache.set(tmdb, UserVault.showStats(tmdb));
      const mine = mineCache.get(tmdb);
      if (mine && mine.total > 0)
        return {
          done: mine.done,
          total: mine.total,
          pct: Math.min(100, (mine.done / mine.total) * 100),
          href: null,
        };
    }

    const hit = SERIES_BY_TMDB.get(tmdb);
    if (!hit || !hit.show.episodes) return null;

    const store = Store.exportAll();
    const bucket = store[hit.uni] || {};
    const filler = store[`__filler_${hit.uni}`] || {};
    const prefix = `e${tmdb}-`;

    let done = 0;
    for (const key of Object.keys(bucket)) {
      if (key.startsWith(prefix) && !filler[key] && EP_RE.test(key)) done += 1;
    }

    const total = hit.show.episodes;
    return { done, total, pct: total ? Math.min(100, (done / total) * 100) : 0, href: hit.uni };
  }

  /* Films with a registry entry have a full page; series open their guide. */
  const detailHref = (it) =>
    it.film && !(it.type === "show" || it.type === "season" || tmdbOf(it))
      ? `pages/movies/view.html?film=${encodeURIComponent(it.film)}`
      : "";

  function gridItem(it) {
    const watched = isWatched(it);
    const rel = relOf(it);

    const card = document.createElement("article");
    card.className = `pcard${watched ? " done" : ""}`;
    card.style.setProperty("--rc", rel.color);
    card.dataset.id = it.film || it.id;
    card.dataset.flip = it.id;
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `${esc(it.title)} - open details`);

    const tracked = trackedProgress(it);
    const partial = tracked && tracked.done > 0 && tracked.done < tracked.total;

    if (tracked && tracked.done >= tracked.total && tracked.total > 0) {
      card.classList.add("done");
    }
    if (partial) card.classList.add("part");

    card.innerHTML = `
      ${posterHTML(it, "pcard-poster")}
      ${
        partial
          ? `<span class="pcard-part" style="--pct:${tracked.pct}%"
                   title="${tracked.done} of ${tracked.total} episodes"></span>`
          : ""
      }
      <button class="tl-check" aria-label="${watched ? "Mark unwatched" : "Mark watched"}">${CHECK_SVG}</button>
      <div class="pcard-body">
        <h3 class="pcard-title">${esc(it.title)}</h3>
        <p class="pcard-meta"${partial ? ` data-part="${Math.round(tracked.pct)}%"` : ""}>
          <span>${it.release ? it.release.slice(0, 4) : ""}</span>
          ${it.score ? `<b>${it.score.toFixed(1)}</b>` : ""}
          ${Journal.mark(refOf(it))}
        </p>
      </div>`;

    bindCard(card, it, card);
    return card;
  }

  function rowItem(it) {
    const tracked = trackedProgress(it);
    const watched =
      isWatched(it) || !!(tracked && tracked.total && tracked.done >= tracked.total);
    const type = typeOf(it);
    const rel = relOf(it);

    const row = document.createElement("article");
    row.className = `row${watched ? " done" : ""}`;
    row.style.setProperty("--rc", rel.color);
    row.dataset.id = it.film || it.id;
    row.dataset.flip = it.id;

    row.innerHTML = `
      <button class="tl-check" aria-label="${watched ? "Mark unwatched" : "Mark watched"}">${CHECK_SVG}</button>
      ${posterHTML(it, "row-poster")}
      <div class="r-main">
        <div class="r-title">${esc(it.title)}</div>
        ${it.sub ? `<div class="r-sub">${esc(it.sub)}</div>` : ""}
      </div>
      <div class="r-meta">
        <span class="badge rel">${rel.label}</span>
        ${Journal.mark(refOf(it))}
        <span>${metaLine(it, type)}</span>
        <span class="r-index">${indexLabel(it)}</span>
      </div>`;

    bindCard(row, it, row);
    return row;
  }

  function bindCard(wrap, it, clickTarget) {
    wrap.querySelector(".tl-check").addEventListener("click", (e) => {
      e.stopPropagation();
      toggle(it);
    });
    clickTarget.addEventListener("click", () => openSheet(it));
    clickTarget.addEventListener("keydown", (e) => {
      if (e.key === "Enter") openSheet(it);
      if (e.key === " ") {
        e.preventDefault();
        toggle(it);
      }
    });
  }

  let revealObserver;
  let painted = false;

  /* Sorting, filtering and editing slide titles to their new places. */
  function render() {
    if (!painted) {
      draw();
      painted = true;
      if (state.view !== "timeline")
        Motion.enter([...el.list.children].filter((n) => Motion.inView(n, 0)));
      return;
    }
    Motion.flip(el.list, draw);
  }

  function draw() {
    const items = visible().slice().sort(SORTERS[state.sort]);
    if (state.reversed) items.reverse();

    el.list.innerHTML = "";
    el.list.className =
      state.view === "timeline" ? "tl" : state.view === "grid" ? "poster-grid" : "rows";
    el.empty.hidden = items.length > 0;
    if (!DATA.length) {
      el.empty.innerHTML = document.getElementById("uniEdit")
        ? 'Nothing here yet. Use <button type="button" class="linkish" data-open-editor>Edit</button> to search for titles and add them.'
        : "Nothing here yet.";
    } else el.empty.textContent = "Nothing matches those filters.";

    const grouper = GROUPERS[state.sort];
    const frag = document.createDocumentFragment();

    if (state.view === "timeline") {
      const fill = document.createElement("div");
      fill.className = "tl-fill";
      fill.id = "tlFill";
      frag.appendChild(fill);
    }

    let lastKey = null;
    let itemIndex = 0;

    items.forEach((it) => {
      const g = grouper(it);
      if (g.key !== lastKey) {
        lastKey = g.key;
        const inGroup = items.filter((x) => grouper(x).key === g.key);
        const done = inGroup.filter(isWatched).length;
        const head = document.createElement("div");
        head.className = "tl-era";
        head.innerHTML = `<div class="tl-era-inner">
            <h2>${esc(g.title)}</h2>
            <p class="gsub">${g.sub ? `<span>${esc(g.sub)}</span>` : ""}<span class="gcount">${done} of ${inGroup.length}</span></p>
          </div>`;
        frag.appendChild(head);
        itemIndex = 0;
      }
      frag.appendChild(
        state.view === "timeline"
          ? timelineItem(it, itemIndex)
          : state.view === "grid"
            ? gridItem(it)
            : rowItem(it),
      );
      itemIndex++;
    });

    el.list.appendChild(frag);
    observeItems();
    updateSummary(items);
    updateSpine();
  }

  function observeItems() {
    if (revealObserver) revealObserver.disconnect();
    const items = el.list.querySelectorAll(".tl-item");
    if (!items.length) return;

    if (!("IntersectionObserver" in window)) {
      items.forEach((n) => n.classList.add("in"));
      return;
    }
    revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            revealObserver.unobserve(e.target);
          }
        });
      },
      { rootMargin: "0px 0px 6% 0px", threshold: 0 },
    );
    items.forEach((n) => revealObserver.observe(n));
  }

  function updateSpine() {
    const fill = document.getElementById("tlFill");
    if (!fill || state.view !== "timeline") return;
    const box = el.list.getBoundingClientRect();
    const mid = window.innerHeight * 0.55;
    const h = Math.max(0, Math.min(mid - box.top, box.height));
    fill.style.height = h + "px";
  }

  let spineTick = false;
  window.addEventListener(
    "scroll",
    () => {
      if (spineTick) return;
      spineTick = true;
      requestAnimationFrame(() => {
        updateSpine();
        spineTick = false;
      });
    },
    { passive: true },
  );

  function toggle(it) {
    const nowWatched = Store.toggle(...refOf(it));

    document.querySelectorAll(".tl-item, .row, .pcard").forEach((node) => {
      const other = DATA.find((d) => (d.film || d.id) === node.dataset.id);
      if (!other || !sameWork(other, it)) return;
      node.classList.toggle("done", nowWatched);
      const btn = node.querySelector(".tl-check");
      if (!btn) return;
      btn.setAttribute(
        "aria-label",
        nowWatched ? "Mark unwatched" : "Mark watched",
      );
      Motion.tick(btn, nowWatched);
    });

    if (state.status === "unwatched" || state.status === "watched") {
      setTimeout(render, 280);
    } else {
      updateSummary(visible());
      refreshGroupCounts();
    }
  }

  function refreshGroupCounts() {
    const items = visible().slice().sort(SORTERS[state.sort]);
    if (state.reversed) items.reverse();
    const grouper = GROUPERS[state.sort];
    const seen = [];
    items.forEach((it) => {
      const k = grouper(it).key;
      if (!seen.includes(k)) seen.push(k);
    });

    document.querySelectorAll(".tl-era .gcount").forEach((node, i) => {
      const inGroup = items.filter((x) => grouper(x).key === seen[i]);
      node.textContent = `${inGroup.filter(isWatched).length} of ${inGroup.length}`;
    });
  }

  function updateSummary(shown) {
    const canonical = DATA.filter((it) => !it.alias);
    const done = canonical.filter(isWatched).length;
    const pct = canonical.length ? (done / canonical.length) * 100 : 0;

    const remaining = canonical.filter((it) => !isWatched(it));
    const minsLeft = remaining.reduce((s, it) => s + (it.mins || 0), 0);

    Motion.count(document.getElementById("figWatched"), done);
    document.getElementById("figTotal").textContent = canonical.length;
    document.getElementById("figLeft").textContent = remaining.length;
    const inView = document.getElementById("figShown");
    inView.hidden = shown.length === DATA.length;
    inView.textContent = ` · ${shown.length} shown`;
    document.getElementById("figTime").textContent =
      minsLeft >= 1440
        ? `${(minsLeft / 1440).toFixed(1)} days`
        : `${Math.round(minsLeft / 60)}h`;

    const active =
      state.rel.size + state.type.size + state.phase.size + state.genre.size +
      (state.minRating ? 1 : 0) + (state.status ? 1 : 0);
    const badge = document.getElementById("filterN");
    if (badge) {
      badge.hidden = !active;
      badge.textContent = active;
    }

    document.getElementById("progressRail").style.width = pct + "%";
    document.getElementById("ringLabel").textContent = Math.round(pct) + "%";
    const C = 2 * Math.PI * 19;
    document.getElementById("ringFg").style.strokeDashoffset =
      C - (pct / 100) * C;
  }

  const ADD_KIND = document.body.dataset.mode === "anime" ? "anime" : "show";

  function tmdbOf(it) {
    if (it.tmdb) return it.tmdb;
    const reg = typeof FILMS !== "undefined" ? FILMS[it.film] : null;
    return reg && reg.tmdb ? reg.tmdb : null;
  }

  function sheetSeriesBlock(it) {
    const tmdb = tmdbOf(it);
    if (!tmdb) return "";

    const viewHref = `pages/${ADD_KIND === "anime" ? "anime" : "shows"}/view.html?id=${tmdb}`;
    const tracked = trackedProgress(it);
    if (tracked) {
      return `
        <div class="sheet-series">
          <span class="rlabel">Tracked</span>
          <p>${tracked.done} of ${tracked.total} episodes watched.</p>
          <a class="btn btn-accent" href="${viewHref}">Open episode guide</a>
        </div>`;
    }

    return `
      <div class="sheet-series">
        <span class="rlabel">Episode guide</span>
        <p>See every season and episode, with ratings. Adding it to your own shows (from the ${ADD_KIND === "anime" ? "anime" : "shows"} page) is separate and optional.</p>
        <a class="btn btn-accent" href="${viewHref}">Open episode guide</a>
      </div>`;
  }

  function openSheet(it) {
    const type = typeOf(it);
    const rel = relOf(it);
    const saga = SAGA_META[it.saga];
    const watched = isWatched(it);
    const src = posterSrc(it);

    el.sheet.style.setProperty("--rc", rel.color);
    el.sheetBody.innerHTML = `
      <div class="sheet-hero${src ? "" : " ph"}">
        ${src ? `<img class="sheet-back" src="${src}" alt=""><img class="sheet-art" src="${src}" alt="" onerror="this.parentNode.classList.add('ph');this.remove();">` : ""}
      </div>
      <div class="sheet-inner">
        <div class="sheet-tags">
          <span class="badge" style="--bc:${type.color}">${type.label}</span>
          ${saga ? `<span class="badge plain">${saga.label}</span>` : ""}
          ${it.phase && PHASE_META[it.phase] && !CAT.custom ? `<span class="badge plain">${esc(PHASE_META[it.phase].label)}</span>` : ""}
          ${it.userAdded ? '<span class="badge plain">Added by you</span>' : ""}
        </div>
        <h2>${esc(it.title)}</h2>
        ${it.sub ? `<p class="sheet-sub">${esc(it.sub)}</p>` : ""}

        <div class="sheet-actions">
          <button class="btn ${watched ? "" : "btn-accent"}" id="sheetToggle">
            ${watched ? "Mark as unwatched" : "Mark as watched"}
          </button>
          ${detailHref(it) ? `<a class="btn" href="${detailHref(it)}">Cast and details</a>` : ""}
        </div>

        ${Journal.block(refOf(it))}

        ${
          CAT.custom
            ? ""
            : `<div class="sheet-rel">
          <span class="rel-pip"></span>
          <div><b>${rel.label}</b><p>${rel.blurb}</p></div>
        </div>`
        }

        <dl class="sheet-facts">
          <div class="fact"><dt>Released</dt><dd>${fmtDate(it.release)}${isFuture(it.release) ? " · upcoming" : ""}</dd></div>
          ${CAT.custom ? "" : `<div class="fact"><dt>In-universe</dt><dd>${esc(it.cLabel)}</dd></div>`}
          <div class="fact"><dt>Runtime</dt><dd>${fmtRuntime(it.mins)}${it.eps ? ` · ${it.eps} episodes` : ""}</dd></div>
          <div class="fact"><dt>${CAT.custom ? "Position" : "Watch order"}</dt><dd>${it.w > 200 ? `X-Men #${it.w - 200}` : `#${it.w}`}</dd></div>
          ${it.score ? `<div class="fact"><dt>IMDb</dt><dd>${it.score.toFixed(1)} / 10</dd></div>` : ""}
        </dl>

        ${it.note ? `<p class="sheet-note">${esc(it.note)}</p>` : ""}

        ${sheetSeriesBlock(it)}

        <details class="sheet-poster">
          <summary>Change the poster</summary>
          <label for="posterUrl">Image URL</label>
          <input id="posterUrl" type="url" spellcheck="false"
                 placeholder="https://…"
                 value="${esc(posterSrc(it) || "")}" />
          <div class="sheet-poster-row">
            <button class="btn sm" id="posterSave">Use this</button>
            <button class="btn btn-ghost sm" id="posterReset">Reset</button>
            <span class="sheet-poster-note" id="posterNote">${
              Store.posterOf(posterKey(it)) ? "Your own image" : ""
            }</span>
          </div>
        </details>
      </div>`;

    Journal.bind(el.sheetBody, refOf(it), () => {
      const mark = Journal.mark(refOf(it));
      el.list.querySelectorAll("[data-id]").forEach((node) => {
        if (node.dataset.id !== (it.film || it.id)) return;
        const old = node.querySelector(".my-stars");
        if (old) old.remove();
        const at = node.querySelector(".tl-badges, .pcard-meta, .r-meta");
        if (at && mark) at.insertAdjacentHTML("beforeend", mark);
      });
    });

    el.sheetBody.querySelector("#sheetToggle").addEventListener("click", () => {
      toggle(it);
      closeSheet();
    });

    const urlField = el.sheetBody.querySelector("#posterUrl");
    const note = el.sheetBody.querySelector("#posterNote");

    el.sheetBody.querySelector("#posterSave").addEventListener("click", () => {
      const value = urlField.value.trim();
      if (value && !/^https?:\/\//i.test(value)) {
        toast("That needs to be a full http(s) image URL");
        return;
      }
      Store.setPoster(posterKey(it), value);
      note.textContent = value ? "Your own image" : "";
      toast(value ? "Poster updated" : "Poster cleared");
      render();
      openSheet(it);
    });

    el.sheetBody.querySelector("#posterReset").addEventListener("click", () => {
      Store.setPoster(posterKey(it), "");
      const fallback = it.poster || (CAT.posters && CAT.posters[it.id]) || "";
      urlField.value = fallback;
      note.textContent = "";
      toast("Back to the default poster");
      render();
      openSheet(it);
    });

    if (window.UniEdit)
      UniEdit.decorateSheet(el.sheetBody.querySelector(".sheet-inner"), it, {
        close: closeSheet,
      });

    if (el.sheet.hidden) {
      opener = document.activeElement;
      el.sheet.scrollTop = 0;
    }
    el.sheetBackdrop.hidden = false;
    el.sheet.hidden = false;
    document.getElementById("sheetClose").focus({ preventScroll: true });
    requestAnimationFrame(() => {
      el.sheetBackdrop.classList.add("show");
      el.sheet.classList.add("show");
    });
  }

  let opener = null;
  function closeSheet() {
    if (el.sheet.hidden) return;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    el.sheet.classList.remove("show");
    el.sheetBackdrop.classList.remove("show");
    setTimeout(() => {
      el.sheet.hidden = true;
      el.sheetBackdrop.hidden = true;
    }, 400);
  }

  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  el.sheetBackdrop.addEventListener("click", closeSheet);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !document.querySelector(".ue-modal")) closeSheet();
  });

  function countBy(fn) {
    const m = {};
    DATA.forEach((it) => {
      const k = fn(it);
      if (k != null) m[k] = (m[k] || 0) + 1;
    });
    return m;
  }

  function buildChips(container, entries, bucket) {
    container.innerHTML = "";
    entries.forEach(({ value, label, count }) => {
      if (!count) return;
      const b = document.createElement("button");
      b.className = "chip";
      b.dataset.value = value;
      b.innerHTML = `${label}<span class="n">${count}</span>`;
      b.addEventListener("click", () => {
        if (state[bucket].has(value)) state[bucket].delete(value);
        else state[bucket].add(value);
        b.classList.toggle("active");
        render();
      });
      container.appendChild(b);
    });
  }

  function initFilters() {
    const relCounts = countBy((it) => it.rel);
    buildChips(
      document.getElementById("relChips"),
      Object.keys(REL_META).map((k) => ({
        value: k,
        label: REL_META[k].label,
        count: relCounts[k] || 0,
      })),
      "rel",
    );

    const typeCounts = countBy((it) => it.type);
    buildChips(
      document.getElementById("typeChips"),
      Object.keys(TYPE_META).map((k) => ({
        value: k,
        label: TYPE_META[k].label,
        count: typeCounts[k] || 0,
      })),
      "type",
    );

    const phaseCounts = countBy((it) => (it.phase ? "p" + it.phase : null));
    const sagaCounts = countBy((it) => it.saga);
    const entries = Object.keys(PHASE_META).map((p) => ({
      value: "p" + p,
      label: PHASE_META[p].label,
      count: phaseCounts["p" + p] || 0,
    }));
    Object.keys(SAGA_META).forEach((s) => {
      if (!PHASE_META[s])
        entries.push({
          value: s,
          label: SAGA_META[s].label,
          count: sagaCounts[s] || 0,
        });
    });
    buildChips(document.getElementById("phaseChips"), entries, "phase");

    const genreBox = document.getElementById("genreChips");
    if (genreBox) {
      const counts = {};
      DATA.forEach((it) =>
        genresOf(it).forEach((g) => (counts[g] = (counts[g] || 0) + 1)),
      );
      const names = Object.keys(counts).sort(
        (a, b) => counts[b] - counts[a] || a.localeCompare(b),
      );

      const group = genreBox.closest(".filter-group");
      if (!names.length) {
        if (group) group.hidden = true;
      } else {
        if (group) group.hidden = false;
        buildChips(
          genreBox,
          names.map((g) => ({ value: g, label: g, count: counts[g] })),
          "genre",
        );
      }
    }

    const ratingBox = document.getElementById("ratingChips");
    if (ratingBox) {
      const rated = DATA.filter((it) => ratingOf(it) != null).length;
      const group = ratingBox.closest(".filter-group");
      if (!rated) {
        if (group) group.hidden = true;
      } else {
        if (group) group.hidden = false;
        ratingBox.innerHTML = "";
        [0, 6, 7, 8, 9].forEach((min) => {
          const b = document.createElement("button");
          b.className = "chip" + (state.minRating === min ? " active" : "");
          b.textContent = min ? `${min}+` : "Any";
          b.addEventListener("click", () => {
            state.minRating = min;
            ratingBox.querySelectorAll(".chip").forEach((c) =>
              c.classList.toggle("active", c === b),
            );
            render();
          });
          ratingBox.appendChild(b);
        });
      }
    }
  }

  el.filterToggle.addEventListener("click", () => {
    const open = el.drawer.hidden;
    Motion.drawer(el.drawer, open);
    el.filterToggle.setAttribute("aria-expanded", String(open));
  });

  document.getElementById("sortChips").addEventListener("click", (e) => {
    const chip = e.target.closest(".chip[data-sort]");
    if (!chip) return;
    state.sort = chip.dataset.sort;
    const sorts = readSorts();
    if (state.sort === "watch") delete sorts[UNIVERSE];
    else sorts[UNIVERSE] = state.sort;
    localStorage.setItem(SORT_KEY, JSON.stringify(sorts));
    Store.touch();
    document
      .querySelectorAll("#sortChips .chip[data-sort]")
      .forEach((c) => c.classList.toggle("active", c === chip));
    render();
  });

  document.getElementById("reverseBtn").addEventListener("click", (e) => {
    state.reversed = !state.reversed;
    e.currentTarget.classList.toggle("active", state.reversed);
    render();
  });

  document.querySelectorAll(".chip[data-status]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const v = chip.dataset.status;
      state.status = state.status === v ? null : v;
      document
        .querySelectorAll(".chip[data-status]")
        .forEach((c) =>
          c.classList.toggle("active", c.dataset.status === state.status),
        );
      render();
    });
  });

  document.querySelectorAll(".viewswitch button").forEach((b) => {
    b.classList.toggle("active", b.dataset.view === state.view);
    b.addEventListener("click", () => {
      state.view = b.dataset.view;
      localStorage.setItem(VIEW_KEY, state.view);
      document
        .querySelectorAll(".viewswitch button")
        .forEach((x) => x.classList.toggle("active", x === b));
      render();
    });
  });

  let searchTimer;
  el.search.addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      state.query = el.search.value;
      render();
    }, 160);
  });

  document.getElementById("clearFilters").addEventListener("click", () => {
    state.rel.clear();
    state.type.clear();
    state.phase.clear();
    state.genre.clear();
    state.minRating = 0;
    state.status = null;
    state.query = "";
    state.reversed = false;
    el.search.value = "";
    document.querySelectorAll(".chip").forEach((c) => {
      if (!c.dataset.sort) c.classList.remove("active");
    });
    render();
    toast("Filters cleared");
  });

  document.getElementById("markShown").addEventListener("click", () => {
    const items = visible();
    if (!items.length) return;
    Store.setRefs(items.map(refOf), true);
    render();
    toast(`${items.length} marked as watched`);
  });

  document.getElementById("resetUniverse").addEventListener("click", () => {
    if (
      !confirm("Clear all progress for this universe? This cannot be undone.")
    )
      return;
    Store.clearRefs(UNIVERSE, DATA.map(refOf));
    render();
    toast("Progress cleared");
  });

  document.getElementById("jumpNext").addEventListener("click", () => {
    const next = el.list.querySelector(".tl-item:not(.done), .row:not(.done), .pcard:not(.done)");
    if (!next) return toast("Everything in view is watched");
    next.scrollIntoView({ behavior: "smooth", block: "center" });
    const card = next.querySelector(".tl-card") || next;
    card.classList.add("spot");
    setTimeout(() => card.classList.remove("spot"), 1600);
  });

  function initCountdown() {
    const upcoming = DATA.filter((it) => isFuture(it.release)).sort((a, b) =>
      a.release.localeCompare(b.release),
    )[0];
    const box = document.getElementById("countdown");
    if (!box) return;
    if (!upcoming) {
      box.remove();
      return;
    }

    const days = Math.ceil((new Date(`${upcoming.release}T00:00:00`) - new Date()) / 86400000);
    box.innerHTML = `<b>${days} ${days === 1 ? "day" : "days"}</b> until ${esc(upcoming.title)}, ${fmtDate(upcoming.release)}`;
    box.hidden = false;
  }

  initFilters();
  initCountdown();
  render();
  initReveal();

  el.empty.addEventListener("click", (e) => {
    if (e.target.closest("[data-open-editor]") && window.UniEdit)
      UniEdit.openEditor();
  });

  window.TrackerPage = {
    universe: UNIVERSE,
    reload() {
      readCatalogue();
      ["rel", "type", "phase", "genre"].forEach((k) => state[k].clear());
      initFilters();
      render();
    },
  };

  Store.onChange((data, meta) => {
    if (meta && meta.restored) render();
  });
})();
