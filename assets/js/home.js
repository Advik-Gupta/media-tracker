(() => {
  const CATALOGUES = window.CATALOGUES || {};
  Store.migrateLinks();

  if (typeof UserVault !== "undefined") {
    window.SERIES_COUNTS = Object.assign(
      {},
      window.SERIES_COUNTS,
      UserVault.counts(),
    );
  }
  Store.migrateMerges();

  /* Episode lists are not synced between devices, so on a new device the
     cards have nothing to count. Fetch what is missing, then redraw. */
  if (typeof UserVault !== "undefined" && UserVault.ensureData) {
    UserVault.ensureData().then((fetched) => {
      if (!fetched) return;
      window.SERIES_COUNTS = Object.assign({}, window.SERIES_COUNTS, UserVault.counts());
      if (window.vaultHidden) window.vaultHidden.refresh();
    });
  }

  const KINDS = {};
  if (document.getElementById("listGrid")) KINDS.list = "listGrid";
  if (document.getElementById("movieGrid")) KINDS.movie = "movieGrid";
  if (document.getElementById("artistGrid")) KINDS.artist = "artistGrid";
  if (document.getElementById("showGrid")) KINDS.show = "showGrid";
  if (document.getElementById("animeGrid")) KINDS.anime = "animeGrid";
  if (document.getElementById("showlistGrid")) KINDS.showlist = "showlistGrid";
  if (document.getElementById("collectionGrid"))
    KINDS.collection = "collectionGrid";
  const searches = {};
  const pages = {};
  Object.keys(KINDS).forEach((k) => {
    searches[k] = "";
    pages[k] = 0;
  });

  function perPage() {
    const w = window.innerWidth;
    if (w >= 1100) return { cols: 4, n: 8 };
    if (w >= 820) return { cols: 3, n: 6 };
    if (w >= 560) return { cols: 2, n: 4 };
    return { cols: 2, n: 4 };
  }

  const countable = (list) => list.filter((it) => !it.alias);

  const EP_KEY = /^e\d+-\d+x\d+$/;

  function seriesStats(uni) {
    const meta = (window.SERIES_COUNTS || {})[uni.id];
    if (!meta) return null;

    const all = Store.exportAll();
    const bucket = all[uni.id] || {};

    const filler = all[`__filler_${uni.id}`] || {};
    const fillerKeys = Object.keys(filler).filter((k) => EP_KEY.test(k));
    const ticked = Object.keys(bucket).filter((k) => EP_KEY.test(k));

    const cat = CATALOGUES[uni.id];
    const films = cat
      ? countable(resolvedItems(cat)).filter((it) => it.type === "film")
      : [];
    const doneFilms = films.filter((it) =>
      Store.has(...progressRef(uni.id, it)),
    ).length;

    const primary = (meta.perShow || [])[0];
    const prefix = primary ? `e${primary.id}-` : null;

    const inPrimary = (k) => !prefix || k.startsWith(prefix);
    const fillerInPrimary = fillerKeys.filter(inPrimary).length;

    const episodes = primary
      ? Math.max(0, primary.episodes - fillerInPrimary)
      : Math.max(0, meta.episodes - fillerKeys.length);

    const donePrimary = ticked.filter((k) => inPrimary(k) && !filler[k]).length;

    const total = episodes + films.length;
    const done = Math.min(donePrimary, episodes) + doneFilms;
    return { total, done, pct: total ? (done / total) * 100 : 0, mins: 0 };
  }

  const EP_DONE = /^e(\d+)-\d+x\d+$/;
  const seriesDone = new Map();
  if (Store.onChange) Store.onChange(() => seriesDone.clear());

  function finishedSeries(tmdb) {
    if (seriesDone.has(tmdb)) return seriesDone.get(tmdb);
    let out = false;
    if (typeof UserVault !== "undefined" && UserVault.has(tmdb)) {
      const mine = UserVault.showStats(tmdb);
      out = !!(mine && mine.total > 0 && mine.done >= mine.total);
    } else {
      for (const [id, meta] of Object.entries(window.SERIES_COUNTS || {})) {
        const show = (meta.perShow || []).find((s) => s.id === tmdb);
        if (!show || !show.episodes) continue;
        const all = Store.exportAll();
        const bucket = all[id] || {};
        const filler = all[`__filler_${id}`] || {};
        const prefix = `e${tmdb}-`;
        const n = Object.keys(bucket).filter(
          (k) => k.startsWith(prefix) && !filler[k] && EP_DONE.test(k),
        ).length;
        out = n >= show.episodes;
        break;
      }
    }
    seriesDone.set(tmdb, out);
    return out;
  }

  function itemDone(uni, it) {
    if (Store.has(...progressRef(uni.id, it))) return true;
    const reg = typeof FILMS !== "undefined" ? FILMS[it.film] : null;
    const tmdb = it.tmdb || (reg && reg.tmdb);
    if (!tmdb || (it.type !== "show" && !(reg && reg.type === "tv"))) return false;
    return finishedSeries(tmdb);
  }

  function statsFor(uni) {
    if (uni.userAdded && uni.tmdbId != null && typeof UserVault !== "undefined") {
      const ps = UserVault.pageStats(uni.tmdbId);
      if (ps && ps.total > 0)
        return {
          total: ps.total,
          done: ps.done,
          pct: (ps.done / ps.total) * 100,
          mins: 0,
          parts: ps.parts,
        };
    }
    if ((window.SERIES_COUNTS || {})[uni.id]) {
      const s = seriesStats(uni);
      if (s) return s;
    }
    const cat = CATALOGUES[uni.id];
    const list = cat && resolvedItems(cat);
    if (!list)
      return {
        total: (uni.counts && uni.counts.titles) || 0,
        done: 0,
        pct: 0,
        mins: 0,
      };

    const items = countable(list);
    const done = items.filter((it) => itemDone(uni, it)).length;
    const mins = items.reduce(
      (sum, it) => sum + (itemDone(uni, it) ? it.mins || 0 : 0),
      0,
    );
    return {
      total: items.length,
      done,
      pct: items.length ? (done / items.length) * 100 : 0,
      mins,
    };
  }

  const isOngoing = (uni) => {
    const flag = Store.exportAll().__flags || {};
    if (flag[`ongoing:${uni.id}`]) return true;
    if (flag[`ended:${uni.id}`]) return false;
    const counts = window.SERIES_COUNTS || {};
    if (uni.userAdded && uni.tmdbId != null && typeof UserVault !== "undefined") {
      return UserVault.members(uni.tmdbId).some((m) => {
        const meta = counts[UserVault.uniOf(m.id)];
        return !!(meta && meta.ongoing);
      });
    }
    const meta = counts[uni.id];
    return !!(meta && meta.ongoing);
  };

  const HIDDEN_KEY = "mediavault.hidden";

  function hiddenMap() {
    try {
      const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "{}");
      if (Array.isArray(v)) {
        const out = {};
        v.forEach((id) => (out[id] = 0));
        return out;
      }
      return v && typeof v === "object" ? v : {};
    } catch (e) {
      return {};
    }
  }

  function hiddenIds() {
    const map = hiddenMap();
    const live = new Set();
    let changed = false;

    for (const [id, when] of Object.entries(map)) {
      const uni = UNIVERSES.find((u) => u.id === id);

      if (!uni) {
        changed = true;
        continue;
      }

      const added = uni.addedAt ? Date.parse(uni.addedAt) : 0;
      if (added && when && added > when) {
        changed = true;
        continue;
      }

      live.add(id);
    }

    if (changed) setHidden(live);
    return live;
  }

  function setHidden(ids) {
    try {
      const now = Date.now();
      const prev = hiddenMap();
      const out = {};
      [...ids].forEach((id) => (out[id] = prev[id] || now));
      localStorage.setItem(HIDDEN_KEY, JSON.stringify(out));
      Store.touch();
    } catch (e) {}
  }

  function removeUniverse(uni) {
    const ids = hiddenIds();
    ids.add(uni.id);
    setHidden(ids);
    renderGrid(uni.kind || "movie");
    if (typeof toast === "function") {
      toast(`Removed ${uni.name}`, {
        label: "Undo",
        action: () => {
          const back = hiddenIds();
          back.delete(uni.id);
          setHidden(back);
          renderGrid(uni.kind || "movie");
        },
      });
    }
  }

  function removeUserShow(uni) {
    const kind = uni.kind || "show";
    const snapshot = UserVault.remove(uni.id);
    renderGrid(kind);
    if (typeof toast === "function" && snapshot.entry) {
      toast(`Removed ${uni.name} and its progress`, {
        label: "Undo",
        action: () => {
          UserVault.restore(snapshot);
          renderGrid(kind);
        },
      });
    }
  }

  window.vaultHidden = {
    get: hiddenIds,
    set: setHidden,
    refresh: () => {
      Object.keys(KINDS)
        .filter((k) => ARCHIVE_KINDS.has(k))
        .forEach(renderGrid);
    },
  };

  const ARCHIVE_KINDS = new Set(["show", "anime"]);
  /* Movie-library sections a card can be moved between. */
  const FILED = new Set(["list", "movie", "artist"]);
  const SECTION_NAME = {
    list: "Lists",
    movie: "Movie universes",
    artist: "Artists",
    show: "Shows",
    anime: "Anime",
  };
  let showingArchive = false;

  const isArchived = (uni) => {
    if (!ARCHIVE_KINDS.has(uni.kind || "movie")) return false;
    const flags = Store.exportAll().__flags || {};
    if (flags[`archived:${uni.id}`]) return true;
    if (flags[`unarchived:${uni.id}`]) return false;
    if (isOngoing(uni)) return false;
    const s = statsFor(uni);
    return s.total > 0 && s.done >= s.total;
  };

  function toggleArchived(uni) {
    const next = !isArchived(uni);
    Store.setRefs([["__flags", `archived:${uni.id}`]], next);
    Store.setRefs([["__flags", `unarchived:${uni.id}`]], !next);
    renderGrid(uni.kind || "movie");
    if (typeof toast === "function") {
      toast(next ? `Archived ${uni.name}` : `Unarchived ${uni.name}`);
    }
  }

  function archiveCard(count, i, kind) {
    const el = document.createElement("button");
    el.type = "button";
    el.className = "uni-card reveal uni-card-archive";
    el.dataset.flip = "__archive";
    el.innerHTML = `
      <div class="uni-cover"><span class="arch-mark" aria-hidden="true">${
        showingArchive
          ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/></svg>'
      }</span></div>
      <div class="uni-content">
        <h3>${showingArchive ? "Back to watching" : "Archive"}</h3>
        <p class="uni-tagline">${
          showingArchive
            ? "Everything still in progress"
            : "Finished, or filed away yourself"
        }</p>
        <div class="uni-foot-row"><span class="uni-tally"><b>${count}</b> archived</span></div>
      </div>`;
    el.addEventListener("click", () => {
      showingArchive = !showingArchive;
      pages[kind] = 0;
      Motion.flip(document.getElementById(KINDS[kind]), () => renderGrid(kind));
    });
    return el;
  }

  const COLLECTION =
    (window.COLLECTIONS || {})[document.body.dataset.collection] || null;

  function collectionStats(c) {
    let done = 0;
    let total = 0;
    (c.members || []).forEach((id) => {
      const uni = UNIVERSES.find((u) => u.id === id);
      if (!uni) return;
      const s = statsFor(uni);
      done += s.done;
      total += s.total;
    });
    return { done, total, pct: total ? (done / total) * 100 : 0 };
  }

  function collectionCard(c, i) {
    const s = collectionStats(c);
    const el = document.createElement("a");
    el.href = pagePath(c.kind, c.id);
    el.className = "uni-card reveal";
    el.dataset.name = (c.name + " " + c.tagline).toLowerCase();
    el.dataset.flip = `c:${c.id}`;
    el.innerHTML = `
      <div class="uni-cover">
        ${
          c.cover
            ? `<img src="${c.cover}" alt="" loading="lazy" decoding="async" onerror="this.remove();">`
            : ""
        }
        <span class="uni-meter"><i data-pct="${s.pct}"></i></span>
      </div>
      <div class="uni-content">
        <h3>${c.name}</h3>
        <p class="uni-tagline">${c.tagline}</p>
        <div class="uni-foot-row"><span class="uni-tally"><b>${(c.members || []).length}</b> series</span></div>
      </div>`;
    return el;
  }

  function hrefFor(uni) {
    const meta = (window.SERIES_COUNTS || {})[uni.id];
    const kind = uni.kind || "movie";
    if ((kind === "show" || kind === "anime") && meta && meta.primary) {
      return `pages/${kind === "anime" ? "anime" : "shows"}/view.html?id=${meta.primary}`;
    }
    return uni.href;
  }

  const escHome = (v) =>
    String(v == null ? "" : v).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  function card(uni, i) {
    const s = statsFor(uni);
    const el = document.createElement("a");
    el.href = hrefFor(uni);
    el.className = "uni-card reveal";
    el.dataset.name = (uni.name + " " + uni.tagline).toLowerCase();
    el.dataset.uni = uni.id;
    el.dataset.flip = uni.id;
    el.draggable = false;

    const full = s.total > 0 && s.done >= s.total;
    const meta = (window.SERIES_COUNTS || {})[uni.id];
    const others =
      !s.parts && meta && meta.shows > 1
        ? (meta.perShow || []).slice(1).map((sh) => sh.title)
        : [];
    const count =
      s.parts && s.parts.length > 1
        ? `<span class="uni-parts" title="${s.done} of ${s.total} in total">${s.parts
            .map(
              (p) =>
                `<span title="${escHome(p.title)}"><b>${p.done}</b>/${p.unknown ? "?" : p.total}</span>`,
            )
            .join('<i aria-hidden="true">|</i>')}</span>`
        : `<span class="uni-tally"><b>${s.done}</b> of ${s.total}</span>`;

    el.innerHTML = `
      <div class="uni-cover">
        <span class="ph-init">${escHome(uni.name.slice(0, 2).toUpperCase())}</span>
        ${
          uni.cover
            ? `<img src="${escHome(uni.cover)}" alt="" loading="lazy" decoding="async" draggable="false"
             onerror="this.remove();">`
            : ""
        }
        <span class="uni-meter${full ? " full" : ""}"><i data-pct="${s.pct}"></i></span>
      </div>
      <div class="uni-content">
        <h3>${escHome(uni.name)}</h3>
        <p class="uni-tagline">${escHome(uni.tagline)}</p>
        <div class="uni-foot-row">
          ${count}
          ${others.length ? `<span class="uni-count" title="Also here: ${escHome(others.join(", "))}">+${others.length} more</span>` : ""}
          ${uni.custom ? '<span class="uni-mine" title="Made by you">Yours</span>' : ""}
          ${isOngoing(uni) ? '<span class="uni-live" title="Still releasing">Airing</span>' : ""}
        </div>
      </div>`;

    if (FILED.has(uni.kind || "movie") && window.MyUniverses) {
      const more = document.createElement("button");
      more.type = "button";
      more.className = "uni-more";
      more.setAttribute("aria-label", `Options for ${uni.name}`);
      more.setAttribute("aria-haspopup", "menu");
      more.innerHTML =
        '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
      more.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        cardMenu(uni, more);
      });
      el.appendChild(more);
    }

    if (ARCHIVE_KINDS.has(uni.kind || "movie")) {
      const archived = isArchived(uni);
      const arch = document.createElement("button");
      arch.type = "button";
      arch.className = "uni-archive-toggle";
      arch.title = archived ? `Unarchive ${uni.name}` : `Archive ${uni.name}`;
      arch.setAttribute(
        "aria-label",
        archived ? `Unarchive ${uni.name}` : `Archive ${uni.name}`,
      );
      arch.innerHTML = archived
        ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v11h14V9M10 13h4"/></svg>';
      arch.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        toggleArchived(uni);
      });
      el.appendChild(arch);

      const del = document.createElement("button");
      del.type = "button";
      del.className = "uni-remove";
      del.title = `Remove ${uni.name}`;
      del.setAttribute("aria-label", `Remove ${uni.name}`);
      del.innerHTML =
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
      del.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (uni.userAdded) removeUserShow(uni);
        else removeUniverse(uni);
      });
      el.appendChild(del);
    }

    return el;
  }

  const COUNTRY_LISTS =
    typeof COUNTRIES !== "undefined"
      ? new Set(
          Object.values(COUNTRIES)
            .map((c) => c.list)
            .filter(Boolean),
        )
      : new Set();

  /* Everything filed under a section, before search or ordering. */
  function sourceList(kind) {
    const gone = hiddenIds();
    const SELF_SERVE = kind === "show" || kind === "anime";
    const mine =
      typeof UserVault !== "undefined" && SELF_SERVE
        ? UserVault.asUniverses(kind)
        : [];

    const mineIds = new Set(mine.map((u) => u.id));
    let trackedBuiltIn = [];
    if (SELF_SERVE) {
      try {
        trackedBuiltIn = UNIVERSES.filter((u) => (u.kind || "movie") === kind)
          .filter((u) => !mineIds.has(u.id))
          .filter((u) => (window.SERIES_COUNTS || {})[u.id])
          .filter((u) => {
            const shows = ((window.SERIES_COUNTS || {})[u.id].perShow || []);
            return !shows.some((sh) => UserVault.has(sh.id));
          })
          .filter((u) => {
            const s = statsFor(u);
            return s && s.done > 0;
          });
      } catch (e) {
        console.error("Media Vault: could not compute tracked built-ins", e);
      }
    }

    return (SELF_SERVE ? [...mine, ...trackedBuiltIn] : UNIVERSES)
      .filter((u) => (u.kind || "movie") === kind)
      .filter((u) => u.userAdded || !gone.has(u.id))
      .filter((u) => !u.fromList)
      .filter((u) => !COUNTRY_LISTS.has(u.id));
  }

  function renderGrid(kind) {
    const grid = document.getElementById(KINDS[kind]);
    if (!grid) return;
    const q = searches[kind].trim().toLowerCase();
    const gone = hiddenIds();

    if (COLLECTION) {
      const members = new Set(COLLECTION.members || []);
      let mine = UNIVERSES.filter((u) => members.has(u.id) && !gone.has(u.id))
        .filter(
          (u) => !q || (u.name + " " + u.tagline).toLowerCase().includes(q),
        )
        .sort((a, b) => a.name.localeCompare(b.name));
      return paint(
        kind,
        grid,
        mine.map((u) => (j) => card(u, j)),
      );
    }

    let list = sourceList(kind).filter(
      (u) => !q || (u.name + " " + u.tagline).toLowerCase().includes(q),
    );

    if (kind === "collection") {
      const mode = document.body.dataset.mode || "movie";
      const matches = (name, tagline) =>
        !q || (name + " " + tagline).toLowerCase().includes(q);

      const collections = Object.values(window.COLLECTIONS || {})
        .filter((c) => (c.kind || "movie") === mode)
        .filter((c) => matches(c.name, c.tagline))
        .map((c) => (j) => collectionCard(c, j));

      const listKind = { movie: "list", show: "showlist", anime: "animelist" }[
        mode
      ];
      const lists = UNIVERSES.filter((u) => u.kind === listKind)
        .filter((u) => !gone.has(u.id))
        .filter((u) => matches(u.name, u.tagline))
        .map((u) => (j) => card(u, j));

      return paint(kind, grid, [...collections, ...lists]);
    }

    let archivedCount = 0;
    if (ARCHIVE_KINDS.has(kind)) {
      const archived = list.filter(isArchived);
      archivedCount = archived.length;
      list = showingArchive ? archived : list.filter((u) => !isArchived(u));

      list = applyOrder(kind, list);
      const inFlight = list.filter((u) => {
        const s = statsFor(u);
        return s.done > 0 && s.done < s.total;
      });
      const settled = list.filter((u) => !inFlight.includes(u));
      inFlight.sort((a, b) => statsFor(b).pct - statsFor(a).pct);
      list = [...inFlight, ...settled];
    }

    const leading = [];
    if (ARCHIVE_KINDS.has(kind) && (archivedCount > 0 || showingArchive)) {
      leading.push(() => archiveCard(archivedCount, 0, kind));
    }

    if (!ARCHIVE_KINDS.has(kind)) list = applyOrder(kind, list);

    let ongoing = [];
    if (ARCHIVE_KINDS.has(kind) && !showingArchive) {
      ongoing = list.filter(isOngoing);
      list = list.filter((u) => !ongoing.includes(u));
    }

    paint(kind, grid, [...leading, ...list.map((u) => (j) => card(u, j))]);
    if (ARCHIVE_KINDS.has(kind)) paintOngoing(kind, grid, ongoing);
  }

  function paintOngoing(kind, grid, list) {
    const track = grid.closest(".carousel") || grid;
    track.style.display = !grid.children.length && list.length ? "none" : "";
    let block = track.parentElement.querySelector(`[data-ongoing="${kind}"]`);
    if (!list.length) {
      if (block) block.remove();
      return;
    }
    if (!block) {
      block = document.createElement("div");
      block.className = "sub-block";
      block.dataset.ongoing = kind;
      block.innerHTML = `
        <div class="sub-head">
          <h3>Ongoing</h3>
          <span class="sub-note"></span>
        </div>
        <div class="uni-grid"></div>`;
      track.insertAdjacentElement("afterend", block);
    }
    block.querySelector(".sub-note").textContent =
      `${list.length} still releasing · kept out of the archive`;
    const sub = block.querySelector(".uni-grid");
    sub.innerHTML = "";
    list.forEach((u, j) => sub.appendChild(safeCard((k) => card(u, k), j, u)));
    drawBars(sub);
    const empty = document.querySelector(`[data-empty="${kind}"]`);
    if (empty) empty.hidden = true;
  }

  const ORDER_KEY = (kind) => `mediavault.order.${kind}`;

  function savedOrder(kind) {
    try {
      const v = JSON.parse(localStorage.getItem(ORDER_KEY(kind)) || "[]");
      return Array.isArray(v) ? v : [];
    } catch (e) {
      return [];
    }
  }

  function saveOrder(kind, ids) {
    try {
      localStorage.setItem(ORDER_KEY(kind), JSON.stringify(ids));
      Store.touch();
    } catch (e) {}
  }

  function applyOrder(kind, list) {
    const order = savedOrder(kind);
    if (!order.length) return list;

    const rank = new Map(order.map((id, i) => [id, i]));
    const placed = list.filter((u) => rank.has(u.id));
    const rest = list.filter((u) => !rank.has(u.id));
    placed.sort((a, b) => rank.get(a.id) - rank.get(b.id));
    return [...placed, ...rest];
  }

  /* The full order of a section, including cards hidden by a search. */
  const orderedIds = (kind) => applyOrder(kind, sourceList(kind)).map((u) => u.id);

  function placeInOrder(kind, id, { beforeId, afterId, first }) {
    const ids = orderedIds(kind).filter((x) => x !== id);
    let at = ids.length;
    if (first) at = 0;
    else if (beforeId && ids.includes(beforeId)) at = ids.indexOf(beforeId);
    else if (afterId && ids.includes(afterId)) at = ids.indexOf(afterId) + 1;
    ids.splice(at, 0, id);
    saveOrder(kind, ids);
  }

  let holding = false;
  const redraw = (kinds) =>
    Motion.flip(
      kinds.map((k) => document.getElementById(KINDS[k])),
      () => kinds.forEach(renderGrid),
    );

  /* Reorder a card, or file it under another section. */
  function moveCard({ id, from, to, ...where }) {
    const uni = UNIVERSES.find((u) => u.id === id);
    const kinds = from === to ? [from] : [from, to];
    const before = kinds.map((k) => [k, savedOrder(k)]);
    const same = JSON.stringify(orderedIds(from));

    holding = true;
    if (from !== to) MyUniverses.setKind(id, to);
    placeInOrder(to, id, where);
    holding = false;
    if (where.first && pages[to] !== undefined) pages[to] = 0;
    redraw(kinds);
    if (from === to && JSON.stringify(orderedIds(from)) === same) return;

    toast(
      from === to ? "Order saved" : `Moved ${uni ? uni.name : "it"} to ${SECTION_NAME[to]}`,
      {
        label: "Undo",
        action: () => {
          holding = true;
          if (from !== to) MyUniverses.setKind(id, from);
          before.forEach(([k, ids]) => saveOrder(k, ids));
          holding = false;
          redraw(kinds);
        },
      },
    );
  }

  /* ---------- card menu: the same moves without dragging ---------- */

  let menu = null;
  function closeMenu(refocus) {
    if (!menu) return;
    const { el, anchor } = menu;
    menu = null;
    el.remove();
    anchor.setAttribute("aria-expanded", "false");
    if (refocus) anchor.focus();
  }

  function cardMenu(uni, anchor) {
    const wasOpen = menu && menu.anchor === anchor;
    closeMenu();
    if (wasOpen) return;
    const kind = uni.kind || "movie";
    const el = document.createElement("div");
    el.className = "card-menu";
    el.setAttribute("role", "menu");
    const item = (label, fn) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.textContent = label;
      b.addEventListener("click", () => {
        closeMenu();
        fn();
      });
      el.append(b);
    };
    [...FILED]
      .filter((k) => k !== kind)
      .forEach((k) =>
        item(`Move to ${SECTION_NAME[k]}`, () =>
          moveCard({ id: uni.id, from: kind, to: k, first: true }),
        ),
      );
    const ids = orderedIds(kind);
    const at = ids.indexOf(uni.id);
    if (at > 0) {
      item("Move to the front", () =>
        moveCard({ id: uni.id, from: kind, to: kind, first: true }),
      );
      item("Move earlier", () =>
        moveCard({ id: uni.id, from: kind, to: kind, beforeId: ids[at - 1] }),
      );
    }
    if (at < ids.length - 1)
      item("Move later", () =>
        moveCard({ id: uni.id, from: kind, to: kind, afterId: ids[at + 1] }),
      );
    item("Add or remove titles", () => {
      location.href = `${uni.href}${uni.href.includes("?") ? "&" : "?"}edit=1`;
    });
    document.body.append(el);

    const a = anchor.getBoundingClientRect();
    const left = Math.min(
      Math.max(8, a.right - el.offsetWidth),
      window.innerWidth - el.offsetWidth - 8,
    );
    const below = a.bottom + 6 + el.offsetHeight < window.innerHeight - 70;
    el.style.left = `${left + window.scrollX}px`;
    el.style.top = `${(below ? a.bottom + 6 : a.top - el.offsetHeight - 6) + window.scrollY}px`;
    anchor.setAttribute("aria-expanded", "true");
    menu = { el, anchor };
    el.firstElementChild.focus({ preventScroll: true });
  }

  document.addEventListener("click", (e) => {
    if (menu && !menu.el.contains(e.target)) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (!menu) return;
    const items = [...menu.el.children];
    const i = items.indexOf(document.activeElement);
    if (e.key === "Escape") closeMenu(true);
    else if (e.key === "ArrowDown") items[(i + 1) % items.length].focus();
    else if (e.key === "ArrowUp") items[(i - 1 + items.length) % items.length].focus();
    else return;
    e.preventDefault();
  });

  /* ---------- drag ---------- */

  const DRAGGABLE = COLLECTION
    ? []
    : ["list", "movie", "artist", "show", "anime"].filter((k) => KINDS[k]);
  if (DRAGGABLE.length && window.CardDrag) {
    const grids = {};
    DRAGGABLE.forEach((k) => {
      grids[k] = document.getElementById(KINDS[k]);
      grids[k].dataset.sortable = "1";
    });
    CardDrag.attach({
      grids,
      targets: (k) =>
        FILED.has(k) && window.MyUniverses
          ? DRAGGABLE.filter((x) => FILED.has(x))
          : [k],
      label: (k) => SECTION_NAME[k],
      size: () => perPage().n,
      cols: () => perPage().cols,
      turn: (kind, dir) => {
        const next = pages[kind] + dir;
        if (next >= 0 && next < pageCount(kind)) scrollToPage(kind, next);
      },
      onDrop: moveCard,
      onCancel: () => redraw(DRAGGABLE),
    });
  }

  /* Cards arrive with a stagger once; later redraws just appear in place. */
  const drawn = new WeakSet();
  function drawBars(grid) {
    const bars = grid.querySelectorAll(".uni-meter i[data-pct]");
    if (drawn.has(grid)) {
      grid.querySelectorAll(".reveal").forEach((n) => n.classList.add("in"));
      bars.forEach((b) => (b.style.width = `${b.dataset.pct}%`));
      return;
    }
    drawn.add(grid);
    initReveal(grid);
    Motion.bars(bars);
  }

  function safeCard(make, j, uni) {
    try {
      return make(j);
    } catch (e) {
      console.error("Media Vault: card failed to render", uni, e);
      return document.createComment("card failed");
    }
  }

  function paint(kind, grid, cells) {
    const { cols, n } = perPage();
    grid.innerHTML = "";

    if (grid.classList.contains("uni-grid")) {
      cells.forEach((make, j) => grid.appendChild(safeCard(make, j)));

      const empty = document.querySelector(`[data-empty="${kind}"]`);
      if (empty) empty.hidden = cells.length > 0;
      const shown = document.getElementById("colShown");
      if (shown) shown.textContent = `${cells.length} shown`;

      drawBars(grid);
      return;
    }

    for (let i = 0; i < cells.length; i += n) {
      const page = document.createElement("div");
      page.className = "carousel-page";
      page.style.setProperty("--cols", cols);
      cells
        .slice(i, i + n)
        .forEach((make, j) => page.appendChild(safeCard(make, j)));
      grid.appendChild(page);
    }

    const empty = document.querySelector(`[data-empty="${kind}"]`);
    if (empty) {
      empty.hidden = cells.length > 0;
      if (
        !cells.length &&
        (kind === "show" || kind === "anime") &&
        !searches[kind]
      ) {
        const noun = kind === "anime" ? "anime" : "shows";
        empty.className = "vault-empty";
        empty.innerHTML = `
          <b>No ${noun} yet</b>
          <p>Use <strong>+ Add ${kind === "anime" ? "anime" : "show"}</strong> above to search and add
          any series, or pick one out of the lists on this page.</p>`;
      }
    }

    const total = Math.max(1, Math.ceil(cells.length / n));
    pages[kind] = Math.min(pages[kind], total - 1);
    updateNav(kind, total);
    scrollToPage(kind, pages[kind], false);

    drawBars(grid);
  }

  /* ---------- up next: carry on with whatever is part-way through ---------- */

  const UP_MAX = 12;
  const CHECK_SVG =
    '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2 7.5 5.5 11 12 3.5"/></svg>';
  const MODE = document.body.dataset.mode || "movie";

  function nextFilm(uni) {
    const cat = CATALOGUES[uni.id];
    if (!cat || !cat.items) return null;
    const items = countable(resolvedItems(cat));
    let last = 0;
    let done = 0;
    const left = [];
    items.forEach((it) => {
      if (itemDone(uni, it)) {
        done += 1;
        last = Math.max(last, Store.seenAt(...progressRef(uni.id, it)));
      } else if (!isFuture(it.release)) left.push(it);
    });
    if (!done || !left.length) return null;
    left.sort((a, b) => a.w - b.w);
    const it = left[0];
    const poster = it.poster || (cat.posters && cat.posters[it.id]) || "";
    return {
      uni,
      ref: progressRef(uni.id, it),
      last,
      title: it.title,
      line: [it.release ? it.release.slice(0, 4) : "", it.mins ? fmtRuntime(it.mins) : ""],
      poster:
        !poster || /^https?:|^assets\//.test(poster) ? poster : cat.imgDir + poster,
      done,
      total: items.length,
      href: uni.href,
    };
  }

  function upNext() {
    if (MODE === "movie") {
      const weight = (u) => (u.custom ? 0 : { movie: 0, artist: 1, list: 2 }[u.kind || "movie"]);
      const rows = ["movie", "artist", "list"]
        .flatMap(sourceList)
        .map(nextFilm)
        .filter(Boolean)
        .sort(
          (a, b) =>
            weight(a.uni) - weight(b.uni) ||
            b.last - a.last ||
            b.done / b.total - a.done / a.total,
        );
      /* The same film can lead several lists; show it once. */
      const seen = new Set();
      return rows
        .filter((r) => {
          const k = r.ref.join("|");
          return seen.has(k) ? false : seen.add(k);
        })
        .slice(0, UP_MAX);
    }
    if (typeof UserVault === "undefined") return [];
    return UserVault.asUniverses(MODE)
      .filter((u) => !isArchived(u))
      .map((uni) => {
        const s = statsFor(uni);
        const n = s.done > 0 && UserVault.nextEpisode(uni.tmdbId);
        return (
          n && {
            uni,
            ref: [n.uni, n.key],
            last: n.last,
            title: n.title,
            line: [`S${n.season} E${n.ep}`, n.mins ? fmtRuntime(n.mins) : ""],
            poster: uni.cover,
            done: s.done,
            total: s.total,
            href: uni.href,
          }
        );
      })
      .filter(Boolean)
      .sort((a, b) => b.last - a.last || b.done / b.total - a.done / a.total)
      .slice(0, UP_MAX);
  }

  function fillNext(el, n) {
    el.dataset.flip = `next:${n.uni.id}`;
    const pct = n.total ? (n.done / n.total) * 100 : 0;
    el.innerHTML = `
      <a class="next-link" href="${escHome(n.href)}">
        <span class="next-poster">
          <span class="ph-init">${escHome(n.uni.name.slice(0, 2).toUpperCase())}</span>
          ${n.poster ? `<img src="${escHome(n.poster)}" alt="" loading="lazy" decoding="async" onerror="this.remove();">` : ""}
        </span>
        <span class="next-text">
          <span class="next-uni">${escHome(n.uni.name)}</span>
          <b>${escHome(n.title)}</b>
          <span class="next-line">${n.line.filter(Boolean).map(escHome).join(" · ")}</span>
          <span class="next-progress"><span class="next-bar"><i style="width:${pct}%"></i></span>${n.done} of ${n.total}</span>
        </span>
      </a>
      <button type="button" class="tl-check" aria-label="Mark ${escHome(n.title)} watched">${CHECK_SVG}</button>`;
    el.querySelector(".tl-check").addEventListener("click", (e) => tickNext(el, n, e.currentTarget));
  }

  function tickNext(el, n, btn) {
    btn.disabled = true;
    el.classList.add("done");
    holding = true;
    Store.setRefs([n.ref], true);
    holding = false;
    Motion.tick(btn, true);
    const settle = () => {
      Object.keys(KINDS).forEach(renderGrid);
      updateGlobals();
    };
    setTimeout(() => {
      const following = upNext().find((x) => x.uni.id === n.uni.id);
      if (following)
        Motion.swap(el, () => {
          el.classList.remove("done");
          fillNext(el, following);
        });
      else renderUpNext();
      settle();
    }, 420);
    toast(`Watched ${n.title}`, {
      label: "Undo",
      action: () => {
        Store.setRefs([n.ref], false);
        renderUpNext();
        settle();
      },
    });
  }

  let nextShown = false;
  function renderUpNext() {
    const box = document.getElementById("upNext");
    if (!box) return;
    const rows = upNext();
    box.hidden = !rows.length;
    const track = box.querySelector(".next-track");
    Motion.flip(nextShown ? track : null, () => {
      track.replaceChildren(
        ...rows.map((n) => {
          const el = document.createElement("article");
          el.className = "next-card";
          fillNext(el, n);
          return el;
        }),
      );
    });
    if (!nextShown && rows.length) Motion.enter(track.children);
    nextShown = nextShown || rows.length > 0;
  }

  function pageCount(kind) {
    const grid = document.getElementById(KINDS[kind]);
    return grid ? Math.max(1, grid.children.length) : 1;
  }

  function updateNav(kind, total) {
    const label = document.querySelector(`[data-page="${kind}"]`);
    if (label) label.textContent = `${pages[kind] + 1} / ${total}`;
    document.querySelectorAll(`.cbtn[data-car="${kind}"]`).forEach((b) => {
      const dir = Number(b.dataset.dir);
      b.disabled = dir < 0 ? pages[kind] === 0 : pages[kind] >= total - 1;
    });
    const nav = label && label.closest(".carousel-nav");
    if (nav) nav.style.display = total > 1 ? "" : "none";
  }

  function scrollToPage(kind, index, smooth = true) {
    const track = document.querySelector(`[data-track="${kind}"]`);
    if (!track) return;
    pages[kind] = index;
    track.scrollTo({
      left: index * track.clientWidth,
      behavior: smooth ? "smooth" : "auto",
    });
    updateNav(kind, pageCount(kind));
  }

  function render() {
    if (holding) return;
    Object.keys(KINDS).forEach(renderGrid);
    renderUpNext();
    updateGlobals();
  }

  document.querySelectorAll(".cbtn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const kind = btn.dataset.car;
      const total = pageCount(kind);
      const next = Math.min(
        Math.max(pages[kind] + Number(btn.dataset.dir), 0),
        total - 1,
      );
      scrollToPage(kind, next);
    });
  });

  Object.keys(KINDS).forEach((kind) => {
    const track = document.querySelector(`[data-track="${kind}"]`);
    if (!track) return;
    let t;
    track.addEventListener(
      "scroll",
      () => {
        clearTimeout(t);
        t = setTimeout(() => {
          const i = Math.round(
            track.scrollLeft / Math.max(1, track.clientWidth),
          );
          if (i !== pages[kind]) {
            pages[kind] = i;
            updateNav(kind, pageCount(kind));
          }
        }, 90);
      },
      { passive: true },
    );
  });

  let resizeTimer,
    lastCols = perPage().n;
  window.addEventListener("resize", () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const n = perPage().n;
      if (n !== lastCols) {
        lastCols = n;
        render();
      } else
        Object.keys(KINDS).forEach((k) => scrollToPage(k, pages[k], false));
    }, 180);
  });

  window.refreshHome = render;

  const countUp = (el, target) =>
    el && Motion.count(el, target, (n) => Math.round(n).toLocaleString());

  function updateGlobals() {
    const seen = new Set();
    let titles = 0,
      watched = 0,
      mins = 0;

    const kinds = Object.keys(KINDS);
    const mine = COLLECTION
      ? UNIVERSES.filter((u) => (COLLECTION.members || []).includes(u.id))
      : UNIVERSES.filter((u) => kinds.includes(u.kind || "movie"));

    const EPISODIC = new Set(["show", "anime"]);
    const showsOnly =
      mine.length > 0 && mine.every((u) => EPISODIC.has(u.kind || "movie"));
    if (showsOnly && window.SERIES_COUNTS) {
      let eps = 0;
      let epsDone = 0;
      /* Count what is on this page's shelf, added shows included. */
      const shelf = COLLECTION
        ? mine
        : kinds.filter((k) => EPISODIC.has(k)).flatMap(sourceList);
      shelf.forEach((u) => {
        const s = statsFor(u);
        eps += s.total;
        epsDone += s.done;
      });
      const figures = document.querySelector(".hero-stats");
      if (figures) figures.hidden = !shelf.length;
      countUp(document.getElementById("hsUniverses"), shelf.length);
      countUp(document.getElementById("hsTitles"), eps);
      countUp(document.getElementById("hsWatched"), epsDone);
      countUp(document.getElementById("hsHours"), eps - epsDone);
      const first = document.getElementById("firstRun");
      if (first) first.hidden = epsDone > 0;
      return;
    }

    mine.forEach((u) => {
      const cat = CATALOGUES[u.id];
      if (!cat || !cat.items) return;
      countable(resolvedItems(cat)).forEach((it) => {
        const [bucket, id] = progressRef(u.id, it);
        const key = bucket + "/" + id;
        if (seen.has(key)) return;
        seen.add(key);
        titles += 1;
        if (Store.has(bucket, id)) {
          watched += 1;
          mins += it.mins || 0;
        }
      });
    });

    countUp(document.getElementById("hsUniverses"), mine.length);
    countUp(document.getElementById("hsTitles"), titles);
    countUp(document.getElementById("hsWatched"), watched);

    const first = document.getElementById("firstRun");
    if (first) first.hidden = watched > 0;

    const hours = document.getElementById("hsHours");
    hours.textContent = mins
      ? fmtRuntimeLong(mins)
          .replace(" hours", "h")
          .replace(" days", "d")
          .replace(" minutes", "m")
      : "0h";

    const gs = document.getElementById("globalStat");
    if (gs) gs.textContent = `${watched} / ${titles} watched`;
  }

  document.querySelectorAll("[data-search]").forEach((input) => {
    input.addEventListener("input", () => {
      const kind = input.dataset.search;
      searches[kind] = input.value;
      pages[kind] = 0;
      Motion.flip(document.getElementById(KINDS[kind]), () => renderGrid(kind));
    });
  });

  const on = (id, ev, fn) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener(ev, fn);
  };

  on("exportBtn", "click", () => {
    const blob = new Blob([JSON.stringify(Store.exportBundle(), null, 2)], {
      type: "application/json",
    });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `media-vault-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast("Backup downloaded");
  });

  const fileInput = document.getElementById("importFile");
  on("importBtn", "click", () => fileInput && fileInput.click());
  if (fileInput)
    fileInput.addEventListener("change", () => {
      const file = fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const res = Store.importBundle(JSON.parse(reader.result));
          render();
          toast(
            res.prefs
              ? "Backup restored - added shows will refetch when opened"
              : "Backup restored",
          );
        } catch {
          toast("That file could not be read");
        }
        fileInput.value = "";
      };
      reader.readAsText(file);
    });

  on("resetBtn", "click", () => {
    if (
      !confirm(
        "Clear all watched progress across every universe? This cannot be undone.",
      )
    )
      return;
    Store.clearEverything();
    render();
    toast("Progress cleared");
  });

  function updateStorageNote() {
    const el = document.getElementById("storageNote");
    if (!el) return;
    const { persisted, idb } = Store.health();
    const t = Store.lastSaved();
    const when = t
      ? new Date(t).toLocaleString("en-GB", {
          day: "numeric",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
        })
      : "never";
    el.innerHTML =
      `<span class="dot ${persisted ? "ok" : "warn"}"></span>` +
      `Saved ${when} · mirrored to ${idb ? "IndexedDB" : "localStorage only"} · ` +
      (persisted
        ? "the browser has marked this storage persistent"
        : "not yet marked persistent - export a backup now and then");
  }

  render();
  initReveal();
  updateStorageNote();
  setTimeout(updateStorageNote, 1200);
  Store.onChange((data, meta) => {
    updateStorageNote();
    if (meta && meta.restored) render();
  });
  /* Universes made or edited elsewhere (a cloud pull, another tab). */
  if (window.MyUniverses) MyUniverses.onChange(render);
})();
