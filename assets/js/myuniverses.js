/* ============================================================
   MY UNIVERSES - universes and lists made on the site, plus
   edits to the built-in ones.

   Both live in the synced progress blob (Store.getData), so they
   follow an account and travel in every backup:

     __myUniverses  { id: { id, name, kind, tagline, accent, accent2,
                            created, items: [item] } }
     __uniEdits     { builtInId: { removed: [key], added: [item] } }

   An item is a plain record: { id, film?, link?, title, release,
   poster, mins, type, sub?, eps? }. `film` points into FILMS when the
   title is catalogued; otherwise `link` gives it a shared progress
   key, so ticking it in one place ticks it everywhere.

   Load after universes.js and the catalogue data files, before
   home.js / tracker.js / watchlist.js. On load it registers custom
   universes into UNIVERSES + CATALOGUES and patches built-in
   catalogues, so everything downstream just sees more data.
   ============================================================ */

window.MyUniverses = (() => {
  if (typeof Store === "undefined") return null;

  const UNI_KEY = "__myUniverses";
  const EDIT_KEY = "__uniEdits";
  const PAGE = "pages/movies/mine.html";
  const MOVIE_KINDS = new Set(["movie", "list", "artist"]);
  const TV_TYPES = new Set(["show", "season", "series", "tv", "anime"]);

  const PALETTE = [
    ["#e2a33c", "#6b4a12"],
    ["#3f9ab5", "#194a58"],
    ["#c9503f", "#5e211a"],
    ["#8fbf5a", "#3d5a1f"],
    ["#b07ad6", "#4b2a66"],
    ["#e8709e", "#6b2947"],
    ["#4fb8a6", "#1d5149"],
    ["#7ba3d6", "#22436b"],
  ];

  const clone = (o) => JSON.parse(JSON.stringify(o));
  const mine = () => clone(Store.getData(UNI_KEY, {}) || {});
  const edits = () => clone(Store.getData(EDIT_KEY, {}) || {});
  const saveMine = (map) => Store.setData(UNI_KEY, map);
  const saveEdits = (map) =>
    Store.setData(EDIT_KEY, Object.keys(map).length ? map : null);

  const keyOf = (it) => it.film || it.link || it.id;
  const yearOf = (it) => String(it.release || "").slice(0, 4);
  const slug = (s) =>
    String(s || "")
      .toLowerCase()
      .replace(/&/g, "and")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 40);

  const UNIS = () => (typeof UNIVERSES !== "undefined" ? UNIVERSES : []);
  const CATS = () => (window.CATALOGUES ||= {});

  /* ---------- items ---------- */

  /* A search pick (TitleSearch) -> stored item. */
  function itemFromPick(p) {
    const reg =
      p.film && typeof FILMS !== "undefined" ? FILMS[p.film] || null : null;
    const year = String(
      p.year || (reg && reg.release ? reg.release.slice(0, 4) : "") || "",
    );
    const tv = p.kind === "series" || p.tv || !!p.eps || (reg && reg.type === "tv");
    const it = {
      title: (reg && reg.title) || p.title,
      release: (reg && reg.release) || (year ? `${year}-01-01` : ""),
      poster: p.poster || (reg && reg.poster) || "",
      mins: p.mins || (reg && reg.mins) || 0,
      type: tv ? "show" : "film",
    };
    if (p.sub) it.sub = p.sub;
    if (p.eps) it.eps = p.eps;
    if (p.film && reg) it.film = p.film;
    else if (p.link) it.link = p.link;
    else if (p.rgId) it.link = `rg:${p.rgId}`;
    else it.link = `t:${slug(it.title)}-${year}`;
    it.id = it.film || it.link;
    return it;
  }

  /* A catalogue item (possibly built-in) -> stored item, for moves. */
  function itemFromCatalogue(uni, it) {
    const out = {
      title: it.title,
      release: it.release || "",
      poster: it.poster || "",
      mins: it.mins || 0,
      type: TV_TYPES.has(it.type) ? "show" : "film",
      origType: it.type,
    };
    if (it.sub) out.sub = it.sub;
    if (it.eps) out.eps = it.eps;
    if (it.note) out.note = it.note;
    if (it.film) out.film = it.film;
    else if (it.link) out.link = it.link;
    else out.link = `t:${slug(it.title)}-${yearOf(it)}`;
    out.id = out.film || out.link;

    /* A built-in item with no shared key keeps its tick in the universe's
       own bucket - carry it over so moving does not lose progress. */
    if (!it.film && !it.link && Store.has(uni, it.alias || it.id)) {
      Store.setRefs([[SHARED_BUCKET, out.link]], true);
    }
    return out;
  }

  /* ---------- catalogues ---------- */

  function decadeEras(items) {
    const decades = [
      ...new Set(
        items
          .map((it) => Number(yearOf(it)))
          .filter(Boolean)
          .map((y) => Math.floor(y / 10) * 10),
      ),
    ].sort((a, b) => a - b);
    const eras = decades.map((d) => ({
      max: d + 10,
      key: `d${d}`,
      title: `${d}s`,
      sub: "",
    }));
    eras.unshift({ max: 1, key: "undated", title: "Undated", sub: "" });
    eras.push({ max: 1e9, key: "later", title: "Later", sub: "" });
    return eras;
  }

  function catalogueFor(u) {
    const items = (u.items || []).map((it, i) => {
      const y = Number(yearOf(it)) || 0;
      return {
        ...it,
        w: i + 1,
        phase: 1,
        chrono: y,
        cLabel: y ? String(y) : "-",
        rel: "main",
      };
    });
    return {
      custom: true,
      items,
      posters: {},
      imgDir: "",
      types: {
        film: { label: "Film", short: "FILM", color: u.accent },
        show: { label: "Series", short: "SERIES", color: u.accent2 },
      },
      rel: {
        main: {
          label: u.kind === "list" ? "On the list" : "In the universe",
          rank: 0,
          color: u.accent,
          blurb: "",
        },
      },
      saga: {},
      phase: { 1: { label: u.name, sub: u.tagline || "" } },
      watchBlocks: [{ max: 1e9, phase: 1 }],
      eras: decadeEras(items),
    };
  }

  function registryEntry(u) {
    const n = (u.items || []).length;
    const first = (u.items || []).find((it) => posterOf(it));
    const isList = u.kind === "list";
    return {
      id: u.id,
      custom: true,
      kind: u.kind,
      name: u.name,
      tagline:
        u.tagline || `${n} ${n === 1 ? "title" : "titles"} · made by you`,
      cover: u.cover || (first ? posterOf(first) : ""),
      href: `${PAGE}?id=${encodeURIComponent(u.id)}`,
      accent: u.accent,
      accent2: u.accent2,
      addedAt: u.created ? new Date(u.created).toISOString() : undefined,
      page: {
        eyebrow: isList ? "Your list" : "Your universe",
        h1a: "",
        h1b: u.name,
        lede: u.tagline || "",
        desc: u.name,
        footer: `${n} ${n === 1 ? "title" : "titles"} · made by you · synced with your progress`,
        filterLabel: "Decade",
        sortLabels: {
          watch: isList ? "List order" : "Watch order",
          release: "Release date",
          chrono: "Year",
          relevance: "Tier",
        },
      },
    };
  }

  function posterOf(it) {
    if (it.poster) return it.poster;
    const reg =
      it.film && typeof FILMS !== "undefined" ? FILMS[it.film] : null;
    return (reg && reg.poster) || "";
  }

  function forgetResolved(cat) {
    try {
      if (typeof _resolved !== "undefined") _resolved.delete(cat);
    } catch (e) {}
  }

  /* Rebuild one custom universe's catalogue in place (so pages holding a
     reference to it see the change) and its UNIVERSES entry. */
  function registerCustom(u) {
    const cats = CATS();
    const fresh = catalogueFor(u);
    if (cats[u.id]) {
      Object.keys(cats[u.id]).forEach((k) => delete cats[u.id][k]);
      Object.assign(cats[u.id], fresh);
    } else cats[u.id] = fresh;
    forgetResolved(cats[u.id]);

    const list = UNIS();
    const entry = registryEntry(u);
    const at = list.findIndex((x) => x.id === u.id);
    if (at >= 0) Object.assign(list[at], entry);
    else list.push(entry);
  }

  function unregisterCustom(id) {
    delete CATS()[id];
    const list = UNIS();
    const at = list.findIndex((x) => x.id === id);
    if (at >= 0) list.splice(at, 1);
  }

  /* Overrides on a built-in catalogue: drop removed keys, append additions
     with defaults that fit that catalogue's own tiers and groupings. */
  function applyEdits(id) {
    const cat = CATS()[id];
    if (!cat || cat.custom) return;
    if (!cat.__base) cat.__base = cat.items;
    const e = (Store.getData(EDIT_KEY, {}) || {})[id];
    forgetResolved(cat);
    if (!e) {
      cat.items = cat.__base;
      return;
    }

    const removed = new Set(e.removed || []);
    const base = cat.__base.filter((it) => !removed.has(keyOf(it)));
    const have = new Set(base.map(keyOf));

    const ws = base.map((it) => it.w).filter((w) => w < 200);
    let w = ws.length ? Math.max(...ws) : 0;
    const blocks = cat.watchBlocks || [];
    const lastPhase = blocks.length ? blocks[blocks.length - 1].phase : 1;
    const types = cat.types || {};
    const rels = cat.rel || {};
    const relKey = rels.recommended
      ? "recommended"
      : Object.keys(rels)[1] || Object.keys(rels)[0];
    const chronos = base.map((it) => it.chrono).filter((c) => typeof c === "number");
    const chronoIsYear =
      chronos.length && chronos.every((c) => c >= 1880 && c <= 2100);
    let chronoTail = chronos.length ? Math.max(...chronos) : 0;

    const pickType = (it) => {
      if (it.origType && types[it.origType]) return it.origType;
      if (types[it.type]) return it.type;
      if (it.type === "show")
        for (const k of ["show", "series", "season", "tv"])
          if (types[k]) return k;
      return types.film ? "film" : Object.keys(types)[0] || "film";
    };

    const added = (e.added || [])
      .filter((it) => !have.has(it.id))
      .map((it) => {
        const y = Number(yearOf(it)) || 0;
        w += 1;
        return {
          ...it,
          w,
          phase: lastPhase,
          chrono: chronoIsYear && y ? y : (chronoTail += 0.01),
          cLabel: y ? String(y) : "-",
          rel: relKey,
          type: pickType(it),
          userAdded: true,
        };
      });

    cat.items = [...base, ...added];
  }

  function applyAll() {
    const map = Store.getData(UNI_KEY, {}) || {};
    Object.values(map).forEach(registerCustom);
    UNIS()
      .filter((u) => u.custom && !map[u.id])
      .map((u) => u.id)
      .forEach(unregisterCustom);
    const ed = Store.getData(EDIT_KEY, {}) || {};
    Object.keys(CATS()).forEach((id) => {
      if (ed[id] || (CATS()[id] && CATS()[id].__base)) applyEdits(id);
    });
  }

  /* ---------- public API ---------- */

  const isCustom = (id) => !!(Store.getData(UNI_KEY, {}) || {})[id];

  function get(id) {
    const m = Store.getData(UNI_KEY, {}) || {};
    return m[id] ? clone(m[id]) : null;
  }

  function list() {
    return Object.values(Store.getData(UNI_KEY, {}) || {}).sort(
      (a, b) => (a.created || 0) - (b.created || 0),
    );
  }

  function create({ name, kind, tagline }) {
    const clean = String(name || "").trim();
    if (!clean) return null;
    const map = mine();
    let id = `my-${slug(clean) || "universe"}`;
    if (map[id] || UNIS().some((u) => u.id === id && !u.custom))
      id = `${id}-${Date.now().toString(36).slice(-4)}`;
    const [accent, accent2] =
      PALETTE[Object.keys(map).length % PALETTE.length];
    map[id] = {
      id,
      name: clean,
      kind: kind === "list" ? "list" : "movie",
      tagline: String(tagline || "").trim(),
      accent,
      accent2,
      created: Date.now(),
      items: [],
    };
    saveMine(map);
    registerCustom(map[id]);
    return map[id];
  }

  function update(id, patch) {
    const map = mine();
    if (!map[id]) return null;
    const next = { ...map[id] };
    if (patch.name != null && String(patch.name).trim())
      next.name = String(patch.name).trim();
    if (patch.tagline != null) next.tagline = String(patch.tagline).trim();
    if (patch.kind) next.kind = patch.kind === "list" ? "list" : "movie";
    if (patch.cover != null) next.cover = String(patch.cover).trim();
    map[id] = next;
    saveMine(map);
    registerCustom(next);
    return next;
  }

  function remove(id) {
    const map = mine();
    const snapshot = map[id];
    if (!snapshot) return null;
    delete map[id];
    saveMine(map);
    unregisterCustom(id);
    return snapshot;
  }

  function restore(snapshot) {
    if (!snapshot || !snapshot.id) return;
    const map = mine();
    map[snapshot.id] = snapshot;
    saveMine(map);
    registerCustom(snapshot);
  }

  /* Keys currently in a universe (built-in after edits, or custom). */
  function keysIn(id) {
    const cat = CATS()[id];
    if (cat) return new Set((cat.items || []).map(keyOf));
    const u = get(id);
    return new Set(u ? u.items.map((it) => it.id) : []);
  }

  function contains(id, item) {
    return keysIn(id).has(item.id || keyOf(item));
  }

  /* Add a stored item. Returns false if it is already there. */
  function addItem(id, item) {
    if (!item || !item.id) return false;
    if (isCustom(id)) {
      const map = mine();
      if (map[id].items.some((it) => it.id === item.id)) return false;
      map[id].items.push({ ...item, added: Date.now() });
      saveMine(map);
      registerCustom(map[id]);
      return true;
    }

    const cat = CATS()[id];
    const base = cat ? cat.__base || cat.items : [];
    const ed = edits();
    const e = ed[id] || { removed: [], added: [] };
    e.removed = e.removed || [];
    e.added = e.added || [];

    /* Re-adding something removed from the original list just un-removes it. */
    if (base.some((it) => keyOf(it) === item.id)) {
      if (!e.removed.includes(item.id)) return false;
      e.removed = e.removed.filter((k) => k !== item.id);
    } else {
      if (e.added.some((it) => it.id === item.id)) return false;
      e.added.push({ ...item, added: Date.now() });
    }

    ed[id] = e;
    if (!e.removed.length && !e.added.length) delete ed[id];
    saveEdits(ed);
    applyEdits(id);
    return true;
  }

  function removeItem(id, key) {
    if (isCustom(id)) {
      const map = mine();
      const before = map[id].items.length;
      map[id].items = map[id].items.filter((it) => it.id !== key);
      if (map[id].items.length === before) return false;
      saveMine(map);
      registerCustom(map[id]);
      return true;
    }

    const ed = edits();
    const e = ed[id] || { removed: [], added: [] };
    e.removed = e.removed || [];
    e.added = e.added || [];
    const wasAdded = e.added.some((it) => it.id === key);
    if (wasAdded) e.added = e.added.filter((it) => it.id !== key);
    else if (!e.removed.includes(key)) e.removed.push(key);
    else return false;

    ed[id] = e;
    if (!e.removed.length && !e.added.length) delete ed[id];
    saveEdits(ed);
    applyEdits(id);
    return true;
  }

  /* Move a catalogue item from one universe to another. */
  function moveItem(fromId, toId, catItem) {
    if (fromId === toId) return "same";
    const stored = itemFromCatalogue(fromId, catItem);
    const added = addItem(toId, stored);
    removeItem(fromId, keyOf(catItem));
    return added ? "moved" : "already";
  }

  function copyItem(fromId, toId, catItem) {
    return addItem(toId, itemFromCatalogue(fromId, catItem));
  }

  /* Custom universes only: nudge an item earlier or later in watch order. */
  function reorder(id, key, dir) {
    if (!isCustom(id)) return false;
    const map = mine();
    const items = map[id].items;
    const i = items.findIndex((it) => it.id === key);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= items.length) return false;
    [items[i], items[j]] = [items[j], items[i]];
    saveMine(map);
    registerCustom(map[id]);
    return true;
  }

  function removedCount(id) {
    const e = (Store.getData(EDIT_KEY, {}) || {})[id];
    return e ? (e.removed || []).length : 0;
  }

  function addedCount(id) {
    const e = (Store.getData(EDIT_KEY, {}) || {})[id];
    return e ? (e.added || []).length : 0;
  }

  function resetEdits(id) {
    const ed = edits();
    if (!ed[id]) return false;
    delete ed[id];
    saveEdits(ed);
    applyEdits(id);
    return true;
  }

  /* Every universe a movie-library title can be put in, grouped for a
     <select>. Country lists are left out - they are hidden from home. */
  function targets(excludeId) {
    const countryLists =
      typeof COUNTRIES !== "undefined"
        ? new Set(
            Object.values(COUNTRIES)
              .map((c) => c.list)
              .filter(Boolean),
          )
        : new Set();
    const groups = [
      { label: "Yours", items: [] },
      { label: "Movie universes", items: [] },
      { label: "Lists", items: [] },
      { label: "Artists", items: [] },
    ];
    list().forEach((u) => {
      if (u.id !== excludeId) groups[0].items.push({ id: u.id, name: u.name });
    });
    UNIS()
      .filter((u) => !u.custom && MOVIE_KINDS.has(u.kind || "movie"))
      .filter((u) => u.id !== excludeId && !countryLists.has(u.id))
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name))
      .forEach((u) => {
        const g = { movie: 1, list: 2, artist: 3 }[u.kind || "movie"];
        groups[g].items.push({ id: u.id, name: u.name });
      });
    return groups.filter((g) => g.items.length);
  }

  function nameOf(id) {
    const u = UNIS().find((x) => x.id === id);
    return u ? u.name : id;
  }

  applyAll();

  /* A cloud pull or another tab can change the records under us. Re-apply
     when the stored blob no longer matches what was registered. */
  let lastSig = sig();
  function sig() {
    try {
      return JSON.stringify([
        Store.getData(UNI_KEY, null),
        Store.getData(EDIT_KEY, null),
      ]);
    } catch (e) {
      return "";
    }
  }
  const listeners = new Set();
  Store.onChange(() => {
    const now = sig();
    if (now === lastSig) return;
    lastSig = now;
    applyAll();
    listeners.forEach((fn) => {
      try {
        fn();
      } catch (e) {
        console.error(e);
      }
    });
  });

  return {
    PAGE,
    keyOf,
    isCustom,
    get,
    list,
    create,
    update,
    remove,
    restore,
    contains,
    addItem,
    removeItem,
    moveItem,
    copyItem,
    reorder,
    removedCount,
    addedCount,
    resetEdits,
    targets,
    nameOf,
    itemFromPick,
    itemFromCatalogue,
    posterOf,
    applyAll,
    onChange: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
})();

/* ---------- the shared page for custom universes ----------
   pages/movies/mine.html?id=<id> is one static page. Before tracker.js
   runs, point it at the requested universe and fill in the hero. */
(() => {
  const body = document.body;
  if (!body || body.dataset.mine !== "1" || !window.MyUniverses) return;

  const id = new URLSearchParams(location.search).get("id") || "";
  const u = MyUniverses.get(id);
  const entry = (typeof UNIVERSES !== "undefined" ? UNIVERSES : []).find(
    (x) => x.id === id,
  );

  const set = (sel, text) => {
    const n = document.getElementById(sel);
    if (n) n.textContent = text;
  };

  if (!u || !entry) {
    body.dataset.universe = "";
    set("uniCrumb", "/ Not found");
    set("uniEyebrow", "Not on this device");
    set("uniH1a", "");
    set("uniH1b", "Universe not found");
    set(
      "uniLede",
      "It may have been deleted, or made on another device that has not synced yet. If you are signed in, this page reloads by itself when it arrives.",
    );
    document.title = "Not found - Media Vault";
    const controls = document.getElementById("controls");
    if (controls) controls.hidden = true;
    MyUniverses.onChange(() => {
      if (MyUniverses.get(id)) location.reload();
    });
    return;
  }

  body.dataset.universe = id;
  body.dataset.kind = u.kind;
  body.classList.add("u-mine");
  body.style.setProperty("--accent", u.accent);
  body.style.setProperty("--accent-2", u.accent2);

  set("uniCrumb", `/ ${u.name}`);
  set("uniEyebrow", entry.page.eyebrow);
  set("uniH1a", "");
  set("uniH1b", u.name);
  set("uniLede", u.tagline || "");
  document.title = `${u.name} - Media Vault`;

  const sw = document.querySelector(".viewswitch");
  if (sw)
    sw.innerHTML =
      u.kind === "movie"
        ? '<button data-view="timeline">Timeline</button><button data-view="rows">Compact</button>'
        : '<button data-view="grid">Grid</button><button data-view="rows">List</button>';

  const labels = entry.page.sortLabels;
  document.querySelectorAll("#sortChips [data-sort]").forEach((b) => {
    if (labels[b.dataset.sort]) b.textContent = labels[b.dataset.sort];
  });
  const rf = document.querySelector('[data-reset-label]');
  if (rf) rf.textContent = `Reset ${u.name} progress`;
})();
