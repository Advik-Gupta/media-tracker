(() => {
  const CATS = window.CATALOGUES || {};
  Store.migrateLinks();
  const UNI = {};
  (typeof UNIVERSES !== "undefined" ? UNIVERSES : [])
    .filter((u) => CATS[u.id])
    .forEach((u) => (UNI[u.id] = u));

  const el = {
    input: document.getElementById("wlInput"),
    sugg: document.getElementById("wlSuggest"),
    list: document.getElementById("wlList"),
    empty: document.getElementById("wlEmpty"),
    count: document.getElementById("wlCount"),
    add: document.getElementById("wlAdd"),
    sheet: document.getElementById("sheet"),
    sheetBody: document.getElementById("sheetBody"),
    sheetBackdrop: document.getElementById("sheetBackdrop"),
  };
  if (!el.input) return;

  const esc = TitleSearch.esc;
  const initials = TitleSearch.initials;

  /* ---------- adding ---------- */

  const search = TitleSearch.attach({
    input: el.input,
    box: el.sugg,
    onPick: (p) => (p.source === "remote" ? addFromRemote(p) : addFromIndex(p)),
    onEnter: () => addFreeText(),
    isAdded: (p) => onList(p),
    foot: (typed) =>
      typed
        ? `Click a match to link it &middot; or press Enter to add &ldquo;${esc(typed)}&rdquo; as a new entry`
        : "",
  });

  el.add.addEventListener("click", () => {
    const hi = search && search.highlighted();
    if (hi) return hi.source === "remote" ? addFromRemote(hi) : addFromIndex(hi);
    addFreeText();
  });

  const idOf = (e) =>
    e.uni ? `${e.uni}/${e.id}` : String(e.title || "").toLowerCase().trim();

  function onList(p) {
    const want =
      p.source === "remote"
        ? String(p.title).toLowerCase().trim()
        : p.uni
          ? `${p.uni}/${p.id}`
          : String(p.title).toLowerCase().trim();
    return Store.watchlist().some(
      (e) => idOf(e) === want || (p.film && filmKeyOf(e) === p.film),
    );
  }

  function addFromIndex(e) {
    if (!e) return;
    const ok = Store.watchlistAdd({
      title: e.title,
      sub: e.sub,
      year: e.year,
      uni: e.uni || undefined,
      id: e.id,
      film: e.film,
      poster: e.poster,
      link: e.link,
      mins: e.mins,
      eps: e.eps,
    });
    toast(ok ? `Added ${e.title}` : `${e.title} is already on your list`);
    reset();
  }

  function addFromRemote(r) {
    if (!r) return;
    const ok = Store.watchlistAdd({
      title: r.title,
      year: r.year || "",
      poster: r.poster || "",
      sub: r.kind === "series" ? "Series" : "",
      rgId: r.rgId || r.id,
      rgPath: r.path,
    });
    toast(ok ? `Added ${r.title}` : `${r.title} is already on your list`);
    reset();
  }

  function addFreeText() {
    const t = el.input.value.trim();
    if (!t) return;
    const exact = TitleSearch.match(t, "");
    if (exact) return addFromIndex(exact);

    const ok = Store.watchlistAdd({ title: t });
    toast(ok ? `Added ${t}` : `${t} is already on your list`);
    reset();
    if (ok && OMDb.enabled()) enrich(t);
  }

  async function enrich(title) {
    const info = await OMDb.lookup({ title });
    if (!info) return;
    const list = Store.watchlist();
    const i = list.findIndex(
      (e) =>
        !e.uni && e.title.toLowerCase().trim() === title.toLowerCase().trim(),
    );
    if (i < 0) return;
    Store.watchlistUpdate(i, {
      title: info.title || list[i].title,
      year: info.year,
      poster: info.poster,
      mins: info.mins,
      imdbID: info.imdbID,
      rating: info.rating,
      kind: info.kind,
    });
    render();
  }

  async function enrichAll() {
    if (!OMDb.enabled()) return;
    const list = Store.watchlist();
    const todo = list
      .map((e, i) => ({ e, i }))
      .filter(({ e }) => !e.uni && !e.poster && !e.omdbTried);
    if (!todo.length) return;
    for (const { e, i } of todo) {
      const info = await OMDb.lookup({ title: e.title, year: e.year });
      Store.watchlistUpdate(
        i,
        info
          ? {
              title: info.title || e.title,
              year: info.year,
              poster: info.poster,
              mins: info.mins,
              imdbID: info.imdbID,
              rating: info.rating,
              kind: info.kind,
              omdbTried: true,
            }
          : { omdbTried: true },
      );
    }
    render();
    toast(
      `Updated ${todo.length} entr${todo.length === 1 ? "y" : "ies"} from OMDb`,
    );
  }

  function reset() {
    if (search) search.clear();
    render();
  }

  /* ---------- reading entries ---------- */

  const SEEN_BUCKET = `__seen_${document.body.dataset.mode || "movie"}`;

  function refOf(entry) {
    const key = filmKeyOf(entry);
    if (key) return [SHARED_BUCKET, key];
    if (entry.link) return [SHARED_BUCKET, entry.link];
    if (entry.uni) return [entry.uni, entry.id];
    return [SEEN_BUCKET, entry.title.toLowerCase().trim()];
  }

  /* Sort and filter choices are kept between visits. */
  const PREF_KEY = "mediavault.mylist.view";
  const wlState = { sort: "added", genre: "", status: "all", open: null };
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || "{}");
    if (saved.sort) wlState.sort = saved.sort;
    if (saved.status) wlState.status = saved.status;
  } catch {}
  function changed() {
    try {
      localStorage.setItem(
        PREF_KEY,
        JSON.stringify({ sort: wlState.sort, status: wlState.status }),
      );
    } catch {}
    Store.touch();
    render();
  }

  function filmKeyOf(e) {
    if (e.film) return e.film;
    if (typeof FILMS === "undefined") return null;
    if (e.id && FILMS[e.id]) return e.id;
    const hit = TitleSearch.match(e.title, e.year);
    return hit && hit.film ? hit.film : null;
  }

  const omdbCache = new Map();
  const omdbPending = new Set();

  function omdbFor(e) {
    const key = e.imdbID || `${e.title}|${e.year || ""}`;
    if (omdbCache.has(key)) return omdbCache.get(key);

    if (!omdbPending.has(key) && OMDb.enabled()) {
      omdbPending.add(key);
      OMDb.lookup({ title: e.title, year: e.year, imdbID: e.imdbID })
        .then((d) => {
          omdbCache.set(key, d || null);
          omdbPending.delete(key);
          if (d) render();
        })
        .catch(() => omdbPending.delete(key));
    }
    return null;
  }

  function detailOf(e) {
    const key = filmKeyOf(e);
    const reg = key && typeof FILMS !== "undefined" ? FILMS[key] : null;
    const extra = (key && (window.FILM_DETAILS || {})[key]) || {};
    const rating =
      (reg && (typeof reg.rgRating === "number" ? reg.rgRating : reg.score)) ??
      (typeof e.rating === "number" ? e.rating : null);
    const o = omdbFor(e) || {};

    return {
      key,
      genres:
        (reg && reg.genres && reg.genres.length ? reg.genres : o.genres) || [],
      rating: rating ?? o.rating ?? null,
      votes: (reg && reg.rgVotes) || o.votes || null,
      director: extra.d || o.director || null,
      writers: o.writers || [],
      cast: o.cast || [],
      synopsis: extra.s || o.plot || null,
      language: extra.l || (o.languages || []).join(", ") || null,
      countries: o.countries || [],
      awards: o.awards || null,
      rated: o.rated || null,
      boxOffice: o.boxOffice || null,
      rt: o.rt || null,
      mc: o.mc || null,
      imdbID: o.imdbID || e.imdbID || null,
      poster: e.poster || (reg && reg.poster) || o.poster || null,
      mins: e.mins || (reg && reg.mins) || o.mins || null,
      year:
        e.year ||
        (reg && reg.release ? reg.release.slice(0, 4) : "") ||
        o.year ||
        "",
      tv: (reg && reg.type === "tv") || o.kind === "series" || /series/i.test(e.sub || ""),
      loading:
        !o.title &&
        OMDb.enabled() &&
        !omdbCache.has(e.imdbID || `${e.title}|${e.year || ""}`),
    };
  }

  /* Universes (built-in or yours) that already hold this title. */
  function homesOf(e, d) {
    const key = d.key || e.link;
    const out = [];
    const shelves = (key && (window.FILM_SHELVES || {})[key]) || [];
    shelves.forEach((id) => UNI[id] && out.push(UNI[id]));
    if (e.uni && UNI[e.uni] && !out.includes(UNI[e.uni])) out.unshift(UNI[e.uni]);
    if (window.MyUniverses && key)
      MyUniverses.list().forEach((u) => {
        const reg = UNI[u.id];
        if (reg && !out.includes(reg) && MyUniverses.contains(u.id, { id: key }))
          out.push(reg);
      });
    return out;
  }

  const WL_SORTS = {
    added: () => 0,
    title: (a, b) => a.e.title.localeCompare(b.e.title),
    year: (a, b) => String(b.d.year).localeCompare(String(a.d.year)),
    rating: (a, b) => (b.d.rating ?? -1) - (a.d.rating ?? -1),
    runtime: (a, b) => (a.d.mins || 1e9) - (b.d.mins || 1e9),
    mine: (a, b) => Journal.stars(refOf(b.e)) - Journal.stars(refOf(a.e)),
  };

  function wlRows() {
    const rows = Store.watchlist().map((e, i) => ({ e, i, d: detailOf(e) }));
    const filtered = rows.filter((r) => {
      if (wlState.genre && !r.d.genres.includes(wlState.genre)) return false;
      const done = Store.has(...refOf(r.e));
      if (wlState.status === "watched" && !done) return false;
      if (wlState.status === "unwatched" && done) return false;
      return true;
    });
    if (wlState.sort === "added") return filtered.reverse();
    return filtered.sort(WL_SORTS[wlState.sort] || WL_SORTS.added);
  }

  /* ---------- controls ---------- */

  function renderControls(rows) {
    const box = document.getElementById("wlControls");
    if (!box) return;

    const all = Store.watchlist();
    const counts = {};
    all.forEach((e) =>
      detailOf(e).genres.forEach((g) => (counts[g] = (counts[g] || 0) + 1)),
    );
    const genres = Object.keys(counts).sort(
      (a, b) => counts[b] - counts[a] || a.localeCompare(b),
    );

    const SORTS = [
      ["added", "Newest first"],
      ["title", "Title"],
      ["year", "Year"],
      ["rating", "IMDb rating"],
      ["mine", "Your rating"],
      ["runtime", "Shortest"],
    ];
    const STATUS = [
      ["all", "All"],
      ["unwatched", "Not seen"],
      ["watched", "Seen"],
    ];

    box.hidden = !all.length;
    box.innerHTML = `
      <div class="viewswitch" role="group" aria-label="Show">
        ${STATUS.map(
          ([k, l]) =>
            `<button data-status="${k}" class="${wlState.status === k ? "active" : ""}" aria-pressed="${wlState.status === k}">${l}</button>`,
        ).join("")}
      </div>
      <label class="pick"><span>Sort</span>
        <select data-sort-select aria-label="Sort">
          ${SORTS.map(([k, l]) => `<option value="${k}"${wlState.sort === k ? " selected" : ""}>${l}</option>`).join("")}
        </select></label>
      ${
        genres.length
          ? `<label class="pick"><span>Genre</span>
               <select data-genre-select aria-label="Filter by genre">
                 <option value="">Any</option>
                 ${genres
                   .map(
                     (g) =>
                       `<option value="${esc(g)}"${wlState.genre === g ? " selected" : ""}>${esc(g)} (${counts[g]})</option>`,
                   )
                   .join("")}
               </select></label>`
          : ""
      }
      <p class="wl-shown">${rows.length}${rows.length === all.length ? "" : ` of ${all.length}`} ${all.length === 1 ? "film" : "films"}</p>`;

    box.querySelector("[data-sort-select]").addEventListener("change", (e) => {
      wlState.sort = e.target.value;
      changed();
    });
    box.querySelectorAll("[data-status]").forEach((b) =>
      b.addEventListener("click", () => {
        wlState.status = b.dataset.status;
        changed();
      }),
    );
    const gs = box.querySelector("[data-genre-select]");
    if (gs)
      gs.addEventListener("change", () => {
        wlState.genre = gs.value;
        render();
      });
  }

  /* ---------- grid ---------- */

  const CHECK_SVG =
    '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5 5.5 11 12 3.5"/></svg>';

  let painted = false;
  function render() {
    if (painted) return Motion.flip(el.list, draw);
    draw();
    if (!el.list.children.length) return;
    painted = true;
    Motion.enter([...el.list.children].filter((n) => Motion.inView(n, 0)));
  }

  function draw() {
    const list = Store.watchlist();
    el.count.textContent = list.length
      ? `${list.filter((e) => Store.has(...refOf(e))).length} of ${list.length} seen`
      : "";
    el.empty.hidden = list.length > 0;

    const rows = wlRows();
    renderControls(rows);

    el.list.innerHTML = rows
      .map(({ e, i, d }) => {
        const watched = Store.has(...refOf(e));
        const home = e.uni ? UNI[e.uni] || null : null;
        return `
      <article class="pcard wl-card${watched ? " done" : ""}" data-i="${i}" data-flip="${esc(idOf(e))}" tabindex="0" role="button"
               aria-label="${esc(e.title)} - open details"
               style="--rc:${home ? home.accent : "var(--accent)"}">
        <div class="pcard-poster${d.poster ? "" : " ph"}">
          <span class="ph-init">${esc(initials(e.title))}</span>
          ${d.poster ? `<img src="${esc(d.poster)}" alt="" loading="lazy" decoding="async" onerror="this.closest('.pcard-poster').classList.add('ph');this.remove();">` : ""}
        </div>
        <button class="tl-check" data-act="toggle" aria-label="${watched ? "Mark not seen" : "Mark seen"}">${CHECK_SVG}</button>
        <div class="pcard-body">
          <h3 class="pcard-title">${esc(e.title)}</h3>
          <p class="pcard-meta">
            <span>${esc(d.year || "")}${d.mins ? ` · ${fmtRuntime(d.mins)}` : ""}</span>
            ${d.rating != null ? `<b>${d.rating.toFixed(1)}</b>` : ""}
            ${Journal.mark(refOf(e))}
          </p>
        </div>
      </article>`;
      })
      .join("");

    const typing = document.activeElement && document.activeElement.tagName === "TEXTAREA";
    if (wlState.open && !el.sheet.hidden && !typing && !rating) paintSheet();
  }

  /* ---------- sheet ---------- */

  const openIndex = () => {
    if (!wlState.open) return -1;
    return Store.watchlist().findIndex((e) => idOf(e) === wlState.open);
  };

  function openSheet(i) {
    const e = Store.watchlist()[i];
    if (!e) return;
    wlState.open = idOf(e);
    opener = document.activeElement;
    paintSheet();
    el.sheet.scrollTop = 0;
    el.sheetBackdrop.hidden = false;
    el.sheet.hidden = false;
    requestAnimationFrame(() => {
      el.sheetBackdrop.classList.add("show");
      el.sheet.classList.add("show");
    });
  }

  let opener = null;
  let rating = false;
  function closeSheet() {
    wlState.open = null;
    if (opener && opener.isConnected) opener.focus({ preventScroll: true });
    el.sheet.classList.remove("show");
    el.sheetBackdrop.classList.remove("show");
    setTimeout(() => {
      if (wlState.open) return;
      el.sheet.hidden = true;
      el.sheetBackdrop.hidden = true;
    }, 320);
  }

  function paintSheet() {
    const i = openIndex();
    const e = Store.watchlist()[i];
    if (!e) return closeSheet();
    const d = detailOf(e);
    const watched = Store.has(...refOf(e));
    const homes = homesOf(e, d);
    const scroll = el.sheet.scrollTop;

    const fact = (label, value) =>
      value ? `<div class="fact"><dt>${label}</dt><dd>${esc(value)}</dd></div>` : "";

    el.sheet.style.setProperty("--rc", homes[0] ? homes[0].accent : "var(--accent)");
    el.sheetBody.innerHTML = `
      <div class="sheet-hero${d.poster ? "" : " ph"}">
        ${d.poster ? `<img class="sheet-back" src="${esc(d.poster)}" alt=""><img class="sheet-art" src="${esc(d.poster)}" alt="" onerror="this.parentNode.classList.add('ph');this.remove();">` : ""}
      </div>
      <div class="sheet-inner">
        <div class="sheet-tags">
          ${d.tv ? '<span class="badge plain">Series</span>' : '<span class="badge plain">Film</span>'}
          ${d.genres.map((g) => `<span class="badge plain">${esc(g)}</span>`).join("")}
        </div>
        <h2>${esc(e.title)}</h2>
        <p class="sheet-sub">${[d.year, d.rated, d.mins ? fmtRuntime(d.mins) : ""].filter(Boolean).map(esc).join(" · ")}</p>

        <div class="sheet-actions">
          <button class="btn ${watched ? "" : "btn-accent"}" data-sheet="toggle">${watched ? "Mark as not seen" : "Mark as seen"}</button>
          ${d.key ? `<a class="btn" href="pages/movies/view.html?film=${esc(d.key)}">Cast and details</a>` : ""}
          ${d.imdbID ? `<a class="btn btn-ghost" href="https://www.imdb.com/title/${esc(d.imdbID)}/" target="_blank" rel="noopener">IMDb ↗</a>` : ""}
        </div>

        ${Journal.block(refOf(e))}

        ${
          d.rating != null || d.rt || d.mc
            ? `<div class="wl-scores">
                 ${d.rating != null ? `<div><b>${d.rating.toFixed(1)}</b><span>IMDb${d.votes ? ` · ${esc(Number(d.votes).toLocaleString())}` : ""}</span></div>` : ""}
                 ${d.rt ? `<div><b>${esc(d.rt)}</b><span>Rotten Tomatoes</span></div>` : ""}
                 ${d.mc ? `<div><b>${esc(d.mc)}</b><span>Metacritic</span></div>` : ""}
               </div>`
            : ""
        }
        ${d.loading ? '<p class="wl-loading"><i class="spinner"></i>Looking up details…</p>' : ""}

        ${d.synopsis ? `<p class="sheet-note">${esc(d.synopsis)}</p>` : ""}

        <dl class="sheet-facts">
          ${fact("Director", d.director)}
          ${fact("Cast", d.cast.slice(0, 8).join(", "))}
          ${fact("Writers", d.writers.join(", "))}
          ${fact("Language", d.language)}
          ${fact("Country", d.countries.join(", "))}
          ${fact("Box office", d.boxOffice)}
          ${fact("Awards", d.awards)}
          ${fact("Added", e.added ? fmtDate(new Date(e.added).toISOString().slice(0, 10)) : "")}
        </dl>

        ${
          homes.length
            ? `<div class="sheet-manage">
                 <span class="rlabel">In your universes</span>
                 <p class="wl-homes">${homes
                   .map((u) => `<a class="badge" style="--bc:${u.accent}" href="${esc(u.href)}">${esc(u.name)}</a>`)
                   .join("")}</p>
               </div>`
            : ""
        }
        ${
          window.UniEdit
            ? `<div class="sheet-manage">
                 <span class="rlabel">Add to a universe or list</span>
                 <div class="sheet-manage-row">
                   <select data-sheet="target" aria-label="Add to a universe or list">
                     ${UniEdit.targetOptions(null, "Choose a universe or list…")}
                   </select>
                 </div>
                 <label class="wl-check"><input type="checkbox" data-sheet="takeoff"> Take it off My List once added</label>
               </div>`
            : ""
        }

        <div class="sheet-manage">
          <button class="btn btn-ghost danger sm" data-sheet="remove">Remove from My List</button>
        </div>
      </div>`;
    el.sheet.scrollTop = scroll;
    Journal.bind(el.sheetBody, refOf(e), () => {
      rating = true;
      draw();
      rating = false;
    });
  }

  function pickFor(e, d) {
    return {
      source: "local",
      film: d.key,
      link: e.link,
      rgId: e.rgId,
      title: e.title,
      year: d.year,
      poster: d.poster,
      mins: d.mins,
      sub: e.sub,
      eps: e.eps,
      kind: d.tv ? "series" : "movie",
    };
  }

  el.sheetBody.addEventListener("click", (ev) => {
    const act = ev.target.closest("[data-sheet]");
    if (!act || act.tagName === "SELECT" || act.type === "checkbox") return;
    const i = openIndex();
    const e = Store.watchlist()[i];
    if (!e) return;
    if (act.dataset.sheet === "toggle") {
      Store.toggle(...refOf(e));
      draw();
      paintSheet();
    } else if (act.dataset.sheet === "remove") {
      const snapshot = { ...e };
      Store.watchlistRemove(i);
      closeSheet();
      render();
      toast(`Removed ${e.title}`, {
        label: "Undo",
        action: () => {
          const { added, ...rest } = snapshot;
          Store.watchlistAdd(rest);
          render();
        },
      });
    }
  });

  el.sheetBody.addEventListener("change", (ev) => {
    const sel = ev.target.closest('[data-sheet="target"]');
    if (!sel || !window.UniEdit) return;
    const v = sel.value;
    sel.value = "";
    const i = openIndex();
    const e = Store.watchlist()[i];
    if (!e) return;
    const takeOff = !!el.sheetBody.querySelector('[data-sheet="takeoff"]:checked');
    UniEdit.chooseTarget(v, (id) => {
      const item = MyUniverses.itemFromPick(pickFor(e, detailOf(e)));
      const ok = MyUniverses.addItem(id, item);
      const name = MyUniverses.nameOf(id);
      const u = UNIVERSES.find((x) => x.id === id);
      if (u) UNI[id] = u;
      if (ok && takeOff) {
        const at = Store.watchlist().findIndex((x) => idOf(x) === idOf(e));
        if (at >= 0) Store.watchlistRemove(at);
        closeSheet();
      }
      render();
      toast(ok ? `Added ${e.title} to ${name}` : `${e.title} is already in ${name}`, {
        label: "Open",
        action: () => u && (location.href = u.href),
      });
    });
  });

  el.list.addEventListener("click", (ev) => {
    const card = ev.target.closest(".wl-card");
    if (!card) return;
    const i = Number(card.dataset.i);
    if (ev.target.closest('[data-act="toggle"]')) {
      ev.stopPropagation();
      const e = Store.watchlist()[i];
      if (!e) return;
      const now = Store.toggle(...refOf(e));
      if (wlState.status !== "all" || wlState.sort === "mine") return render();
      card.classList.toggle("done", now);
      Motion.tick(card.querySelector(".tl-check"), now);
      const list = Store.watchlist();
      el.count.textContent = `${list.filter((x) => Store.has(...refOf(x))).length} of ${list.length} seen`;
      return;
    }
    openSheet(i);
  });

  el.list.addEventListener("keydown", (ev) => {
    const card = ev.target.closest(".wl-card");
    if (!card || ev.target !== card) return;
    if (ev.key === "Enter") {
      ev.preventDefault();
      openSheet(Number(card.dataset.i));
    } else if (ev.key === " ") {
      ev.preventDefault();
      const e = Store.watchlist()[Number(card.dataset.i)];
      if (e) Store.toggle(...refOf(e));
      render();
    }
  });

  document.getElementById("sheetClose").addEventListener("click", closeSheet);
  el.sheetBackdrop.addEventListener("click", closeSheet);
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && wlState.open && !document.querySelector(".ue-modal"))
      closeSheet();
  });

  Store.onChange((d, meta) => {
    if (meta && meta.restored) render();
  });
  render();
  initReveal();
  enrichAll();
})();
