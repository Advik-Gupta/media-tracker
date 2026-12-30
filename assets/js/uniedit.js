/* ============================================================
   UNIVERSE EDITING UI

   - [data-new-uni="movie|list|artist"] buttons open the "New…" form.
   - #uniEdit on a universe page opens the editor: search to add,
     and every title with move / remove (and reorder for your own).
   - UniEdit.decorateSheet() adds Move / Remove to the detail sheet.
   - UniEdit.targetOptions() / chooseTarget() power "Add to universe"
     pickers elsewhere (My List).
   ============================================================ */

window.UniEdit = (() => {
  if (!window.MyUniverses) return null;
  const MU = window.MyUniverses;

  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const say = (msg, opts) => typeof toast === "function" && toast(msg, opts);

  const UNIVERSE = document.body.dataset.universe || "";
  const MOVIE_MODE = (document.body.dataset.mode || "movie") === "movie";

  /* ---------- modal shell ---------- */

  let modal = null;
  let backdrop = null;
  let onClose = null;
  let returnTo = null;

  function openModal(title, html, { wide, closed } = {}) {
    closeModal(true);
    backdrop = document.createElement("div");
    backdrop.className = "ue-backdrop";
    modal = document.createElement("aside");
    modal.className = `ue-modal${wide ? " wide" : ""}`;
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.setAttribute("aria-label", title);
    returnTo = document.activeElement;
    modal.innerHTML = `
      <div class="ue-head">
        <h3>${esc(title)}</h3>
        <button type="button" class="ue-close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <div class="ue-body">${html}</div>`;
    document.body.append(backdrop, modal);
    onClose = closed || null;
    backdrop.addEventListener("click", () => closeModal());
    modal.querySelector(".ue-close").addEventListener("click", () => closeModal());
    requestAnimationFrame(() => {
      backdrop.classList.add("show");
      modal.classList.add("show");
    });
    return modal;
  }

  function closeModal(instant) {
    if (!modal) return;
    const m = modal;
    const b = backdrop;
    const done = onClose;
    modal = backdrop = onClose = null;
    m.classList.remove("show");
    b.classList.remove("show");
    const drop = () => {
      m.remove();
      b.remove();
    };
    instant ? drop() : setTimeout(drop, 200);
    if (done) done();
    if (!instant && returnTo && returnTo.isConnected) returnTo.focus({ preventScroll: true });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && modal) {
      e.stopPropagation();
      closeModal();
    }
  });

  /* ---------- create ---------- */

  const KINDS = [
    { id: "movie", name: "Universe", blurb: "A franchise in watch order", hint: "e.g. The Hunger Games", tag: "e.g. Panem, in watch order" },
    { id: "list", name: "List", blurb: "Any set of titles you like", hint: "e.g. Rainy day films", tag: "e.g. Slow, quiet and good" },
    { id: "artist", name: "Artist", blurb: "A director or actor's work", hint: "e.g. Denis Villeneuve", tag: "e.g. Director" },
  ];
  const kindOf = (id) => KINDS.find((k) => k.id === id) || KINDS[0];
  const kindRadios = (current, blurbs) =>
    KINDS.map(
      (k) => `<label><input type="radio" name="kind" value="${k.id}" ${k.id === current ? "checked" : ""}>
        <span><b>${k.name}</b>${blurbs ? `<small>${k.blurb}</small>` : ""}</span></label>`,
    ).join("");

  /* Who directed what, from the catalogue's detail file. It is large and
     only needed here, so it loads the first time someone makes an artist. */
  let directors = null;
  function loadDirectors() {
    directors ||= new Promise((resolve) => {
      const read = () => {
        const map = new Map();
        Object.entries(window.FILM_DETAILS || {}).forEach(([film, d]) => {
          if (typeof FILMS === "undefined" || !FILMS[film]) return;
          String(d.d || "")
            .split(/,\s*/)
            .filter(Boolean)
            .forEach((n) => {
              const k = n.toLowerCase();
              if (!map.has(k)) map.set(k, { name: n, films: [] });
              map.get(k).films.push(film);
            });
        });
        const year = (f) => Number(String(FILMS[f].release || "").slice(0, 4));
        map.forEach((v) => {
          v.films.sort((a, b) =>
            String(FILMS[a].release || "").localeCompare(String(FILMS[b].release || "")),
          );
          /* The catalogue holds some films twice, dated a year apart. */
          v.films = v.films.filter(
            (f, i) =>
              !v.films
                .slice(0, i)
                .some((g) => FILMS[g].title === FILMS[f].title && Math.abs(year(f) - year(g)) <= 1),
          );
        });
        resolve(map);
      };
      if (window.FILM_DETAILS) return read();
      const el = document.createElement("script");
      el.src = "assets/js/data/_details.js";
      el.onload = el.onerror = read;
      document.head.append(el);
    });
    return directors;
  }

  function openCreate({ kind = "movie", name = "", onCreated } = {}) {
    const m = openModal(
      "New",
      `
      <form class="ue-form" id="ueCreate">
        <div class="ue-kind" role="radiogroup" aria-label="What to make">
          ${kindRadios(kindOf(kind).id, true)}
        </div>
        <label class="ue-field"><span>Name</span>
          <input name="name" type="text" required maxlength="60" autocomplete="off"
                 value="${esc(name)}"></label>
        <div class="ue-found" id="ueFound" hidden></div>
        <label class="ue-field"><span>Tagline <em>optional</em></span>
          <input name="tagline" type="text" maxlength="90" autocomplete="off"></label>
        <div class="ue-actions">
          <button type="submit" class="btn btn-accent">Create and add titles</button>
          <button type="button" class="btn btn-ghost" data-cancel>Cancel</button>
        </div>
        <p class="ue-note">Saved to this browser, and to your account if you are signed in.</p>
      </form>`,
    );
    const form = m.querySelector("#ueCreate");
    const nameInput = form.querySelector('[name="name"]');
    setTimeout(() => nameInput.focus(), 50);
    const found = form.querySelector("#ueFound");
    const chosen = () => form.querySelector('[name="kind"]:checked').value;
    let films = [];

    /* Offer the films the catalogue already knows for this name. */
    async function suggest() {
      films = [];
      if (chosen() !== "artist") {
        found.hidden = true;
        return;
      }
      const map = await loadDirectors();
      if (chosen() !== "artist" || !form.isConnected) return;
      const q = nameInput.value.trim().toLowerCase();
      const exact = map.get(q);
      if (exact) {
        films = exact.films;
        found.innerHTML = `
          <label class="wl-check"><input type="checkbox" name="fill" checked>
            <span>Start with the ${films.length} ${films.length === 1 ? "film" : "films"} catalogued as directed by ${esc(exact.name)}</span></label>
          <p class="ue-found-list">${films
            .slice(0, 6)
            .map((f) => esc(FILMS[f].title))
            .join(", ")}${films.length > 6 ? ` and ${films.length - 6} more` : ""}</p>`;
        found.hidden = false;
        return;
      }
      const near =
        q.length < 2
          ? []
          : [...map.values()]
              .filter((d) => d.name.toLowerCase().includes(q))
              .sort((a, b) => b.films.length - a.films.length)
              .slice(0, 5);
      found.innerHTML = near
        .map(
          (d) =>
            `<button type="button" class="chip" data-name="${esc(d.name)}">${esc(d.name)}<span class="n">${d.films.length}</span></button>`,
        )
        .join("");
      found.hidden = !near.length;
    }
    found.addEventListener("click", (e) => {
      const b = e.target.closest("[data-name]");
      if (!b) return;
      nameInput.value = b.dataset.name;
      suggest();
    });
    nameInput.addEventListener("input", suggest);

    const relabel = () => {
      const k = kindOf(chosen());
      nameInput.placeholder = k.hint;
      form.querySelector('[name="tagline"]').placeholder = k.tag;
      suggest();
    };
    form.querySelector(".ue-kind").addEventListener("change", relabel);
    relabel();

    form.querySelector("[data-cancel]").addEventListener("click", () => closeModal());
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const u = MU.create({
        name: fd.get("name"),
        kind: fd.get("kind"),
        tagline: fd.get("tagline"),
      });
      if (!u) {
        nameInput.focus();
        return;
      }
      if (films.length && fd.get("fill"))
        MU.addItems(
          u.id,
          films.map((f) => MU.itemFromPick({ film: f, title: FILMS[f].title })),
        );
      closeModal(true);
      if (onCreated) onCreated(u);
      else location.href = `${MU.PAGE}?id=${encodeURIComponent(u.id)}&edit=1`;
    });
  }

  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-new-uni]");
    if (!b) return;
    e.preventDefault();
    openCreate({ kind: b.dataset.newUni });
  });

  /* ---------- target pickers ---------- */

  function targetOptions(excludeId, placeholder) {
    const groups = MU.targets(excludeId)
      .map(
        (g) =>
          `<optgroup label="${esc(g.label)}">${g.items
            .map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`)
            .join("")}</optgroup>`,
      )
      .join("");
    return `<option value="">${esc(placeholder || "Choose…")}</option>
      <optgroup label="Make a new one">
        <option value="__new:movie">+ New universe…</option>
        <option value="__new:list">+ New list…</option>
        <option value="__new:artist">+ New artist…</option>
      </optgroup>${groups}`;
  }

  /* Resolve a <select> value to a universe id, creating one if asked.
     Calls back with the id (or nothing if cancelled). */
  function chooseTarget(value, cb) {
    if (!value) return;
    if (value.startsWith("__new:")) {
      openCreate({ kind: value.slice(6), onCreated: (u) => cb(u.id) });
      return;
    }
    cb(value);
  }

  /* ---------- the current page ---------- */

  const page = () => window.TrackerPage || null;
  const refresh = () => {
    const p = page();
    if (p) p.reload();
  };

  function catItems() {
    const cat = (window.CATALOGUES || {})[UNIVERSE];
    return cat ? resolvedItems(cat) : [];
  }

  function removeWithUndo(it) {
    const key = MU.keyOf(it);
    const stored = MU.itemFromCatalogue(UNIVERSE, it);
    const custom = MU.isCustom(UNIVERSE);
    const prevIndex = custom
      ? (MU.get(UNIVERSE).items || []).findIndex((x) => x.id === key)
      : -1;
    if (!MU.removeItem(UNIVERSE, key)) return;
    refresh();
    say(`Removed ${it.title}`, {
      label: "Undo",
      action: () => {
        MU.addItem(UNIVERSE, stored);
        if (custom && prevIndex >= 0) {
          const now = MU.get(UNIVERSE).items.length - 1;
          for (let i = now; i > prevIndex; i--) MU.reorder(UNIVERSE, key, -1);
        }
        refresh();
        if (editorOpen) paintEditor();
      },
    });
  }

  function moveTo(it, toId, { copy } = {}) {
    const name = MU.nameOf(toId);
    if (copy) {
      const ok = MU.copyItem(UNIVERSE, toId, it);
      say(ok ? `Added ${it.title} to ${name}` : `${it.title} is already in ${name}`);
      return ok;
    }
    const r = MU.moveItem(UNIVERSE, toId, it);
    refresh();
    say(
      r === "already"
        ? `${it.title} was already in ${name} - removed from here`
        : `Moved ${it.title} to ${name}`,
      {
        label: "Open",
        action: () => {
          const u = (typeof UNIVERSES !== "undefined" ? UNIVERSES : []).find(
            (x) => x.id === toId,
          );
          if (u) location.href = u.href;
        },
      },
    );
    return true;
  }

  /* ---------- detail sheet ---------- */

  function decorateSheet(root, it, { close } = {}) {
    if (!MOVIE_MODE || !UNIVERSE || !root) return;
    const box = document.createElement("div");
    box.className = "sheet-manage";
    box.innerHTML = `
      <span class="rlabel">Organise</span>
      <div class="sheet-manage-row">
        <select aria-label="Move to another universe" data-move>
          ${targetOptions(UNIVERSE, "Move to…")}
        </select>
        <select aria-label="Also add to another universe" data-copy>
          ${targetOptions(UNIVERSE, "Also add to…")}
        </select>
      </div>
      <button type="button" class="btn btn-ghost danger sm" data-remove>
        Remove from ${esc(MU.nameOf(UNIVERSE))}
      </button>`;
    const actions = root.querySelector(".sheet-actions");
    if (actions) actions.insertAdjacentElement("afterend", box);
    else root.appendChild(box);

    box.querySelector("[data-move]").addEventListener("change", (e) => {
      const v = e.target.value;
      e.target.value = "";
      chooseTarget(v, (id) => {
        moveTo(it, id);
        if (close) close();
      });
    });
    box.querySelector("[data-copy]").addEventListener("change", (e) => {
      const v = e.target.value;
      e.target.value = "";
      chooseTarget(v, (id) => moveTo(it, id, { copy: true }));
    });
    box.querySelector("[data-remove]").addEventListener("click", () => {
      if (close) close();
      removeWithUndo(it);
    });
  }

  /* ---------- editor ---------- */

  let editorOpen = false;
  let search = null;

  function openEditor() {
    if (!UNIVERSE) return;
    const custom = MU.isCustom(UNIVERSE);
    const u = custom ? MU.get(UNIVERSE) : null;
    const m = openModal(
      `Edit ${MU.nameOf(UNIVERSE)}`,
      `
      ${
        custom
          ? `<details class="ue-settings">
               <summary>Name, type and cover</summary>
               <form class="ue-form" id="mvSettings">
                 <label class="ue-field"><span>Name</span>
                   <input name="name" type="text" maxlength="60" value="${esc(u.name)}" required></label>
                 <label class="ue-field"><span>Tagline</span>
                   <input name="tagline" type="text" maxlength="90" value="${esc(u.tagline || "")}"></label>
                 <label class="ue-field"><span>Cover image URL <em>optional - defaults to the first poster</em></span>
                   <input name="cover" type="url" spellcheck="false" value="${esc(u.cover || "")}" placeholder="https://…"></label>
                 <div class="ue-kind compact" role="radiogroup" aria-label="Filed under">
                   ${kindRadios(u.kind)}
                 </div>
                 <div class="ue-actions">
                   <button type="submit" class="btn sm">Save</button>
                   <button type="button" class="btn btn-ghost danger sm" data-delete>Delete this ${MU.KIND_NOUN[u.kind]}</button>
                 </div>
               </form>
             </details>`
          : ""
      }
      <div class="ue-search">
        <input id="mvSearch" type="text" autocomplete="off" spellcheck="false"
               placeholder="Search films and series to add…" aria-label="Search titles to add">
        <div class="wl-suggest" id="mvSuggest" hidden></div>
      </div>
      <div class="ue-list-head">
        <h4 id="mvCount"></h4>
        <span id="mvRestore"></span>
      </div>
      <ol class="ue-items" id="mvItems"></ol>`,
      {
        wide: true,
        closed: () => {
          editorOpen = false;
          search = null;
        },
      },
    );
    editorOpen = true;

    search = TitleSearch.attach({
      input: m.querySelector("#mvSearch"),
      box: m.querySelector("#mvSuggest"),
      inline: true,
      cta: "Add",
      isAdded: (p) => MU.contains(UNIVERSE, MU.itemFromPick(p)),
      foot: "Enter adds the highlighted (or first) match",
      onPick: (p) => {
        const item = MU.itemFromPick(p);
        const ok = MU.addItem(UNIVERSE, item);
        say(ok ? `Added ${item.title}` : `${item.title} is already here`);
        refresh();
        paintEditor();
        if (search) search.refresh();
      },
    });
    setTimeout(() => m.querySelector("#mvSearch").focus(), 60);

    if (custom) {
      const form = m.querySelector("#mvSettings");
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const cover = String(fd.get("cover") || "").trim();
        if (cover && !/^https?:\/\//i.test(cover)) {
          say("The cover needs to be a full http(s) image URL");
          return;
        }
        MU.update(UNIVERSE, {
          name: fd.get("name"),
          tagline: fd.get("tagline"),
          cover,
          kind: fd.get("kind"),
        });
        /* Name, accent and view type are baked into the page chrome. */
        location.reload();
      });
      form.querySelector("[data-delete]").addEventListener("click", () => {
        const cur = MU.get(UNIVERSE);
        if (
          !confirm(
            `Delete "${cur.name}"? Its ${cur.items.length} title(s) leave with it. Watched ticks on those titles are kept.`,
          )
        )
          return;
        MU.remove(UNIVERSE);
        location.href = document.querySelector(".brand")
          ? document.querySelector(".brand").getAttribute("href")
          : "index.html";
      });
    }

    m.querySelector("#mvItems").addEventListener("click", onItemClick);
    m.querySelector("#mvItems").addEventListener("change", onItemChange);
    m.querySelector("#mvRestore").addEventListener("click", (e) => {
      if (!e.target.closest("[data-restore]")) return;
      if (!confirm("Put back every title you removed, and drop the ones you added?")) return;
      MU.resetEdits(UNIVERSE);
      refresh();
      paintEditor();
      say("Back to the original list");
    });
    paintEditor();
  }

  function paintEditor() {
    if (!modal || !editorOpen) return;
    const items = catItems().filter((it) => !it.alias);
    const custom = MU.isCustom(UNIVERSE);
    const sorted = custom ? items : items.slice().sort((a, b) => a.w - b.w);

    modal.querySelector("#mvCount").textContent =
      `${items.length} ${items.length === 1 ? "title" : "titles"}`;

    const restore = modal.querySelector("#mvRestore");
    const removed = custom ? 0 : MU.removedCount(UNIVERSE);
    const added = custom ? 0 : MU.addedCount(UNIVERSE);
    restore.innerHTML =
      removed || added
        ? `${removed ? `${removed} removed` : ""}${removed && added ? " · " : ""}${added ? `${added} added by you` : ""}
           <button type="button" class="ue-link" data-restore>Reset to original</button>`
        : "";

    const list = modal.querySelector("#mvItems");
    if (!sorted.length) {
      list.innerHTML = `<li class="ue-empty">Nothing here yet. Search above - catalogued titles show first, anything else appears after a moment.</li>`;
      return;
    }
    const opts = targetOptions(UNIVERSE, "Move to…");
    list.innerHTML = sorted
      .map((it, i) => {
        const key = MU.keyOf(it);
        const poster = MU.posterOf(it) || it.poster || "";
        return `
        <li class="ue-item" data-key="${esc(key)}">
          <span class="wl-sugg-thumb${poster ? "" : " ph"}">
            <span class="ph-init">${esc(TitleSearch.initials(it.title))}</span>
            ${poster ? `<img src="${esc(poster)}" alt="" loading="lazy" onerror="this.closest('.wl-sugg-thumb').classList.add('ph');this.remove();">` : ""}
          </span>
          <span class="ue-item-text">
            <b>${esc(it.title)}</b>
            <small>${(it.release || "").slice(0, 4) || "-"}${it.sub ? ` · ${esc(it.sub)}` : ""}${it.userAdded ? " · added by you" : ""}</small>
          </span>
          <span class="ue-item-tools">
            ${
              custom
                ? `<button type="button" class="ue-icon" data-up aria-label="Earlier" ${i === 0 ? "disabled" : ""}>↑</button>
                   <button type="button" class="ue-icon" data-down aria-label="Later" ${i === sorted.length - 1 ? "disabled" : ""}>↓</button>`
                : ""
            }
            <select class="ue-move" aria-label="Move ${esc(it.title)}">${opts}</select>
            <button type="button" class="ue-icon danger" data-remove aria-label="Remove ${esc(it.title)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
          </span>
        </li>`;
      })
      .join("");
  }

  const itemFor = (li) =>
    catItems().find((it) => MU.keyOf(it) === li.dataset.key) || null;

  function onItemClick(e) {
    const li = e.target.closest(".ue-item");
    if (!li) return;
    const it = itemFor(li);
    if (!it) return;
    if (e.target.closest("[data-remove]")) {
      removeWithUndo(it);
      paintEditor();
    } else if (e.target.closest("[data-up]") || e.target.closest("[data-down]")) {
      MU.reorder(UNIVERSE, li.dataset.key, e.target.closest("[data-up]") ? -1 : 1);
      refresh();
      paintEditor();
      const again = modal.querySelector(
        `.ue-item[data-key="${CSS.escape(li.dataset.key)}"] ${e.target.closest("[data-up]") ? "[data-up]" : "[data-down]"}`,
      );
      if (again && !again.disabled) again.focus();
    }
  }

  function onItemChange(e) {
    const sel = e.target.closest(".ue-move");
    if (!sel) return;
    const li = sel.closest(".ue-item");
    const it = itemFor(li);
    const v = sel.value;
    sel.value = "";
    if (!it) return;
    chooseTarget(v, (id) => {
      moveTo(it, id);
      if (editorOpen) paintEditor();
      else openEditor();
    });
  }

  const trigger = document.getElementById("uniEdit");
  if (trigger && MOVIE_MODE && UNIVERSE) {
    trigger.hidden = false;
    trigger.addEventListener("click", openEditor);
    const params = new URLSearchParams(location.search);
    if (params.get("edit") === "1") {
      params.delete("edit");
      const qs = params.toString();
      history.replaceState(null, "", location.pathname + (qs ? `?${qs}` : "") + location.hash);
      setTimeout(openEditor, 250);
    }
  }

  /* Edits arriving from elsewhere (a cloud pull, another tab). */
  MU.onChange(() => {
    refresh();
    if (editorOpen) paintEditor();
  });

  return { openCreate, openEditor, decorateSheet, targetOptions, chooseTarget, closeModal };
})();
