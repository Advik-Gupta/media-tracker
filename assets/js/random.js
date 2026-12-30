(() => {
  const CATS = window.CATALOGUES || {};
  const NAME = {};
  const ALL = typeof UNIVERSES !== "undefined" ? UNIVERSES : [];
  ALL.forEach((u) => {
    NAME[u.id] = u;
  });

  const MODE = document.body.dataset.mode || "movie";
  const LIST_IDS = new Set(
    (MODE === "movie"
      ? ALL.filter((u) => ["list", "movie", "artist"].includes(u.kind || "movie"))
      : ALL.filter((u) => u.kind === MODE)
    ).map((u) => u.id),
  );
  const WATCHLIST = "__watchlist";

  function pool() {
    const out = [];
    const seen = new Set();

    if (state.source === WATCHLIST || state.source === "all") {
      Store.watchlist().forEach((e) => {
        const ref = refForEntry(e).join("/");
        if (seen.has(ref)) return;
        seen.add(ref);
        out.push({
          key: WATCHLIST,
          cat: null,
          watchlistEntry: e,
          it: {
            id: e.id || e.title,
            title: e.title,
            sub: e.sub,
            mins: e.mins,
            eps: e.eps,
            link: e.link,
            release: `${e.year || "-"}-01-01`,
            rel: "essential",
            type: "film",
          },
        });
      });
    }

    if (state.source !== WATCHLIST) {
      Object.keys(CATS).forEach((key) => {
        if (state.source === "all" ? !LIST_IDS.has(key) : key !== state.source)
          return;
        const cat = CATS[key];
        if (!cat || !cat.items) return;
        resolvedItems(cat).forEach((it) => {
          if (it.alias) return;
          const ref = progressRef(key, it).join("/");
          if (seen.has(ref))
            return;
          seen.add(ref);
          out.push({ it, key, cat });
        });
      });
    }

    return out;
  }

  const SEEN_BUCKET = `__seen_${document.body.dataset.mode || "movie"}`;

  function refForEntry(e) {
    if (e.film)
      return [SHARED_BUCKET, e.film];
    if (e.link) return [SHARED_BUCKET, e.link];
    if (e.uni) return [e.uni, e.id];
    return [SEEN_BUCKET, String(e.title).toLowerCase().trim()];
  }

  const LENGTHS = {
    any: { label: "Any length", ok: () => true },
    short: { label: "Under 1h 40m", ok: (m) => m > 0 && m <= 100 },
    normal: { label: "Under 2h 10m", ok: (m) => m > 0 && m <= 130 },
    long: { label: "Over 2h 10m", ok: (m) => m > 130 },
  };
  const minsOf = ({ it, watchlistEntry }) => {
    const k = it.film || (watchlistEntry && watchlistEntry.film);
    const reg = k && typeof FILMS !== "undefined" ? FILMS[k] : null;
    return it.mins || (reg && reg.mins) || 0;
  };
  const genresOf = ({ it, watchlistEntry }) => {
    const k = it.film || (watchlistEntry && watchlistEntry.film);
    const reg = k && typeof FILMS !== "undefined" ? FILMS[k] : null;
    return (Array.isArray(it.genres) && it.genres.length ? it.genres : reg && reg.genres) || [];
  };

  const state = {
    length: "any",
    genre: "",
    onlyUnwatched: true,
    source: "all",
    current: null,
    history: [],
  };

  function refFor(key, it, entry) {
    return key === WATCHLIST ? refForEntry(entry) : progressRef(key, it);
  }

  const el = {
    backdrop: document.getElementById("rndBackdrop"),
    modal: document.getElementById("rndModal"),
    body: document.getElementById("rndBody"),
  };
  if (!el.modal) return;

  function candidates() {
    let c = pool().filter(
      (x) =>
        LENGTHS[state.length].ok(minsOf(x)) &&
        (!state.genre || genresOf(x).includes(state.genre)),
    );
    if (state.onlyUnwatched) {
      const unwatched = c.filter(
        (x) => !Store.has(...refFor(x.key, x.it, x.watchlistEntry)),
      );
      if (unwatched.length) c = unwatched;
    }
    if (c.length > 8) {
      const recent = state.history.slice(-5);
      const fresh = c.filter((x) => !recent.includes(x.key + "/" + x.it.id));
      if (fresh.length) c = fresh;
    }
    return c;
  }

  function roll() {
    const c = candidates();
    if (!c.length) {
      const narrowed = state.length !== "any" || state.genre;
      el.body.innerHTML = `
        <div class="rnd-empty">
          <p>${narrowed ? "Nothing fits those filters." : "Nothing left to pick. Everything here is watched."}</p>
          ${narrowed ? '<button class="btn" id="rndClear">Clear filters</button>' : ""}
        </div>`;
      const clear = document.getElementById("rndClear");
      if (clear)
        clear.addEventListener("click", () => {
          state.length = "any";
          state.genre = "";
          roll();
        });
      return;
    }
    const pick = c[Math.floor(Math.random() * c.length)];
    state.current = pick;
    state.history.push(pick.key + "/" + pick.it.id);
    paint(pick);
  }

  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch],
    );

  let genreList = null;
  function genres() {
    if (genreList) return genreList;
    const n = {};
    pool().forEach((x) => genresOf(x).forEach((g) => (n[g] = (n[g] || 0) + 1)));
    genreList = Object.keys(n)
      .filter((g) => n[g] >= 5)
      .sort((a, b) => n[b] - n[a]);
    return genreList;
  }

  const initials = (t) =>
    t
      .replace(/^(The|A|Star Wars:?)\s+/i, "")
      .split(/[\s:-–-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();

  function paint({ it, key, cat, watchlistEntry }) {
    const uni = cat
      ? NAME[key] || { name: key, href: "#", accent: "#e8393d" }
      : { name: "My List", href: "pages/watchlist.html", accent: "#6a9ee8" };
    const rel = cat
      ? cat.rel[it.rel]
      : { label: "On your list", color: "#6a9ee8", blurb: "" };
    const type = cat
      ? cat.types[it.type]
      : { label: "Film", short: "MY LIST", color: "#6a9ee8" };
    const file = cat
      ? it.poster || (cat.posters && cat.posters[it.id])
      : watchlistEntry && watchlistEntry.poster;
    const src = !file
      ? null
      : /^https?:\/\//.test(file) || file.startsWith("assets/")
        ? file
        : cat.imgDir + file;
    const watched = Store.has(...refFor(key, it, watchlistEntry));
    const mins = minsOf({ it, watchlistEntry });
    const year = String(it.release || "").slice(0, 4);
    const about = [/^\d{4}$/.test(year) ? year : "", it.eps ? `${it.eps} episodes` : mins ? fmtRuntime(mins) : "", genresOf({ it, watchlistEntry }).slice(0, 2).join(", ")];

    el.modal.style.setProperty("--rc", rel.color);

    el.body.innerHTML = `
      <div class="rnd-card">
        <div class="rnd-poster${src ? "" : " ph"}">
          <span class="ph-init">${initials(it.title)}</span>
          ${src ? `<img src="${src}" alt="" onerror="this.closest('.rnd-poster').classList.add('ph');this.remove();">` : ""}
        </div>
        <div class="rnd-info">
          <a class="rnd-uni" href="${uni.href}">${esc(uni.name)}</a>
          <h2>${esc(it.title)}</h2>
          <p class="rnd-sub">${about.filter(Boolean).map(esc).join(" · ")}${watched ? " · already watched" : ""}</p>
          ${it.note ? `<p class="rnd-note">${esc(it.note)}</p>` : ""}
        </div>
      </div>
      <div class="rnd-actions">
        <button class="btn btn-accent" id="rndAgain">Pick another</button>
        <button class="btn" id="rndWatched">${watched ? "Mark unwatched" : "Mark as watched"}</button>
        ${it.film || (watchlistEntry && watchlistEntry.film) ? `<a class="btn btn-ghost" href="pages/movies/view.html?film=${esc(it.film || watchlistEntry.film)}">Details</a>` : ""}
      </div>
      <div class="rnd-filters">
        <label class="pick"><span>Time</span>
          <select id="rndLength">${Object.entries(LENGTHS)
            .map(([k, l]) => `<option value="${k}"${state.length === k ? " selected" : ""}>${l.label}</option>`)
            .join("")}</select></label>
        <label class="pick"><span>Genre</span>
          <select id="rndGenre"><option value="">Any</option>${genres()
            .map((g) => `<option${state.genre === g ? " selected" : ""}>${esc(g)}</option>`)
            .join("")}</select></label>
        <label class="pick"><span>From</span>
          <select id="rndSource">
            <option value="all"${state.source === "all" ? " selected" : ""}>Everything</option>
            <option value="${WATCHLIST}"${state.source === WATCHLIST ? " selected" : ""}>My List</option>
            ${ALL.filter((u) => ["list", "movie", "artist"].includes(u.kind || "movie") && CATS[u.id])
              .map(
                (u) =>
                  `<option value="${u.id}"${state.source === u.id ? " selected" : ""}>${esc(u.name)}</option>`,
              )
              .join("")}
          </select></label>
        <label class="rnd-toggle">
          <input type="checkbox" id="rndUnwatched" ${state.onlyUnwatched ? "checked" : ""} />
          Unwatched only
        </label>
      </div>`;

    [["rndLength", "length"], ["rndGenre", "genre"]].forEach(([id, k]) =>
      document.getElementById(id).addEventListener("change", (e) => {
        state[k] = e.target.value;
        state.history = [];
        roll();
      }),
    );
    if (Motion.on())
      Motion.gsap.fromTo(
        el.body.querySelectorAll(".rnd-poster, .rnd-info"),
        { opacity: 0, x: 14 },
        { opacity: 1, x: 0, duration: 0.32, stagger: 0.05, clearProps: "opacity,transform" },
      );
    document.getElementById("rndAgain").addEventListener("click", roll);
    document.getElementById("rndWatched").addEventListener("click", () => {
      Store.toggle(...refFor(key, it, watchlistEntry));
      paint({ it, key, cat, watchlistEntry });
      if (typeof window.refreshHome === "function") window.refreshHome();
    });
    document.getElementById("rndUnwatched").addEventListener("change", (e) => {
      state.onlyUnwatched = e.target.checked;
    });
    document.getElementById("rndSource").addEventListener("change", (e) => {
      state.source = e.target.value;
      state.history = [];
      roll();
    });
  }

  function open() {
    el.backdrop.hidden = false;
    el.modal.hidden = false;
    requestAnimationFrame(() => {
      el.backdrop.classList.add("show");
      el.modal.classList.add("show");
    });
    roll();
  }

  function close() {
    el.modal.classList.remove("show");
    el.backdrop.classList.remove("show");
    setTimeout(() => {
      el.modal.hidden = true;
      el.backdrop.hidden = true;
    }, 350);
  }

  document
    .querySelectorAll("[data-random-open]")
    .forEach((b) => b.addEventListener("click", open));
  document.getElementById("rndClose").addEventListener("click", close);
  el.backdrop.addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (el.modal.hidden) return;
    if (e.key === "Escape") close();
    if (e.key === "r" || e.key === "R") roll();
  });
})();
