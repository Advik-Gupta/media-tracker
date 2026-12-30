(() => {
  const trigger = document.getElementById("addShow");
  if (!trigger) return;

  const MODE = document.body.dataset.mode === "anime" ? "anime" : "show";
  const NOUN = MODE === "anime" ? "anime" : "show";
  const PLACEHOLDER = `${MODE === "anime" ? "Anime" : "Show"} name or TMDB id…`;

  const API = "/api";
  const DEBOUNCE = 1500;

  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  const backdrop = document.createElement("div");
  backdrop.className = "rnd-backdrop";
  backdrop.hidden = true;

  const modal = document.createElement("aside");
  modal.className = "rnd-modal add-modal";
  modal.hidden = true;
  modal.setAttribute(
    "aria-label",
    `Add ${NOUN === "anime" ? "an anime" : "a show"}`,
  );
  modal.innerHTML = `
    <div class="rnd-head">
      <h3>Add ${NOUN === "anime" ? "an anime" : "a show"}</h3>
      <button class="rnd-close" aria-label="Close"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    <div class="wl-search">
      <input id="addInput" type="text" autocomplete="off" spellcheck="false"
             placeholder="${PLACEHOLDER}" aria-label="Name or id" />
    </div>
    <p class="add-hint" id="addHint">Type a name - results appear once you stop typing.</p>
    <div id="addResults"></div>`;

  document.body.append(backdrop, modal);

  const input = modal.querySelector("#addInput");
  const hint = modal.querySelector("#addHint");
  const results = modal.querySelector("#addResults");

  const open = () => {
    backdrop.hidden = modal.hidden = false;
    requestAnimationFrame(() => {
      backdrop.classList.add("show");
      modal.classList.add("show");
      input.focus();
    });
  };
  const close = () => {
    backdrop.classList.remove("show");
    modal.classList.remove("show");
    setTimeout(() => {
      backdrop.hidden = modal.hidden = true;
    }, 220);
  };

  trigger.addEventListener("click", open);
  backdrop.addEventListener("click", close);
  modal.querySelector(".rnd-close").addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) close();
  });

  let timer = null;
  let lastQuery = "";

  input.addEventListener("input", () => {
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 2 && !/^\d+$/.test(q)) {
      results.innerHTML = "";
      hint.textContent = "Type a name - results appear once you stop typing.";
      return;
    }
    hint.textContent = "Waiting for you to finish…";
    timer = setTimeout(() => search(q), DEBOUNCE);
  });

  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      clearTimeout(timer);
      const q = input.value.trim();
      if (q.length >= 2 || /^\d+$/.test(q)) search(q);
    }
  });

  let proxyDown = false;

  async function search(q) {
    if (q === lastQuery && results.children.length) return;
    lastQuery = q;
    hint.textContent = "Searching…";
    results.innerHTML = "";

    if (proxyDown) return offline();

    if (/^\d+$/.test(q)) {
      let detail = null;
      try {
        const r = await fetch(`${API}/show/${q}`);
        if (r.ok) detail = await r.json();
      } catch (e) {}
      if (!detail || !detail.name) {
        hint.textContent = `No show found with id ${q}.`;
        return;
      }
      lastHits = new Map([
        [
          String(q),
          {
            id: Number(q),
            name: detail.name,
            first_air_date: detail.first_air_date || "",
            poster_path: detail.poster_path || "",
            vote_average: detail.vote_average || 0,
            overview: detail.overview || "",
          },
        ],
      ]);
      drawRows();
      return;
    }

    let data = null;
    try {
      const r = await fetch(`${API}/search?q=${encodeURIComponent(q)}`);
      if (r.ok) data = await r.json();
      else if (r.status === 404) proxyDown = true;
    } catch (e) {
      proxyDown = true;
    }

    if (!data) return offline();

    const hits = (data.results || [])
      .filter((d) => d.poster_path || d.first_air_date)
      .slice(0, 8);

    if (!hits.length) {
      hint.textContent = `Nothing found for “${q}”.`;
      return;
    }

    lastHits = new Map(hits.map((d) => [String(d.id), d]));
    drawRows();
  }
  let lastHits = new Map();

  const hostName = (id) => {
    const host = UserVault.hostOf(id);
    if (String(host) === String(id)) return "";
    const e = UserVault.entry(host);
    return e ? e.name : "";
  };

  const viewHrefFor = (id) => {
    const entry = UserVault.entry(id);
    const folder = (entry ? entry.kind : MODE) === "anime" ? "anime" : "shows";
    return `pages/${folder}/view.html?id=${id}`;
  };

  function drawRows() {
    hint.textContent = "Pick one to see it before adding.";
    results.innerHTML = [...lastHits.values()].map(row).join("");
    results
      .querySelectorAll("[data-add]")
      .forEach((b) =>
        b.addEventListener("click", () => preview(lastHits.get(b.dataset.add))),
      );
    results.querySelectorAll("[data-remove]").forEach((b) =>
      b.addEventListener("click", () => {
        const hit = lastHits.get(b.dataset.remove);
        dropShow(b.dataset.remove, hit ? hit.name : "");
        drawRows();
      }),
    );
  }

  function dropShow(id, name) {
    const entry = UserVault.entry(id);
    if (!entry) return;
    const snapshot = UserVault.remove(entry.uni);
    if (window.vaultHidden) window.vaultHidden.refresh();
    if (typeof toast === "function") {
      toast(`Removed ${name || entry.name} and its progress`, {
        label: "Undo",
        action: () => {
          UserVault.restore(snapshot);
          if (window.vaultHidden) window.vaultHidden.refresh();
          if (lastHits.size && results.querySelector(".wl-sugg-row")) drawRows();
        },
      });
    }
  }

  function row(d) {
    const year = (d.first_air_date || "").slice(0, 4);
    const owned = UserVault.has(d.id);
    return `
      <div class="wl-sugg-row${owned ? " owned" : ""}">
      <button class="wl-sugg" data-add="${d.id}">
        <span class="wl-sugg-thumb${d.poster_path ? "" : " ph"}">
          ${
            d.poster_path
              ? `<img src="https://image.tmdb.org/t/p/w154${d.poster_path}" alt="" loading="lazy">`
              : ""
          }
        </span>
        <span class="wl-sugg-main">
          <b class="wl-sugg-title">${esc(d.name)}</b>
          <span class="wl-sugg-sub">${year}${d.vote_average ? ` · ${d.vote_average.toFixed(1)}` : ""}</span>
        </span>
        <span class="wl-sugg-cta">${owned ? (hostName(d.id) ? `On ${esc(hostName(d.id))}\u2019s page` : "In your list") : "Preview"}</span>
      </button>
      ${
        owned
          ? `<a class="btn sm" href="${viewHrefFor(d.id)}">Open</a>
             <button class="btn sm danger" data-remove="${d.id}">Remove</button>`
          : ""
      }
      </div>`;
  }

  function offline() {
    hint.textContent = "";
    results.innerHTML = `
      <div class="add-cmd">
        <b>Search is not answering</b>
        <p>The show database could not be reached. Check your connection and try again.</p>
        <button class="btn sm" type="button" data-retry>Try again</button>
      </div>`;
    results.querySelector("[data-retry]").addEventListener("click", () => {
      proxyDown = false;
      lastQuery = "";
      search(input.value.trim());
    });
  }

  const ONGOING_STATUS = new Set([
    "Returning Series",
    "In Production",
    "Planned",
    "Pilot",
  ]);

  async function preview(d) {
    if (!d) return;
    const id = String(d.id);
    const name = d.name;

    hint.textContent = "";
    renderPreview(d, null, null, true);

    let detail = null;
    let seasons = null;
    try {
      const [dr, sr] = await Promise.all([
        fetch(`${API}/show/${id}`),
        fetch(`${API}/show/${id}/seasons`),
      ]);
      if (dr.ok) detail = await dr.json();
      if (sr.ok) seasons = await sr.json();
    } catch (e) {}

    renderPreview(d, detail, seasons, false);
  }

  function renderPreview(d, detail, seasons, loading) {
    const id = String(d.id);
    const poster = d.poster_path
      ? `https://image.tmdb.org/t/p/w300${d.poster_path}`
      : null;
    const overview = d.overview;
    const status = detail && detail.status;
    const ongoing = status && ONGOING_STATUS.has(status);

    const seasonList = Array.isArray(seasons)
      ? seasons.filter((s) => s.season_number > 0 && (s.episodes || []).length)
      : [];
    const epCount = seasonList.reduce((n, s) => n + s.episodes.length, 0);

    results.innerHTML = `
      <div class="add-preview">
        <button class="add-preview-back" type="button">← Back to results</button>
        <div class="add-preview-body">
          <div class="add-preview-poster${poster ? "" : " ph"}">
            ${poster ? `<img src="${poster}" alt="" loading="lazy">` : ""}
          </div>
          <div class="add-preview-info">
            <h4>${esc(d.name)}</h4>
            <p class="add-preview-meta">
              ${d.first_air_date ? `<span>${esc(d.first_air_date.slice(0, 4))}</span>` : ""}
              ${d.vote_average ? `<span>${d.vote_average.toFixed(1)} ★</span>` : ""}
              ${
                loading
                  ? '<span class="add-preview-wait"><i class="spinner"></i>Seasons…</span>'
                  : `${seasonList.length ? `<span>${seasonList.length} season${seasonList.length === 1 ? "" : "s"}</span>` : ""}
                     ${epCount ? `<span>${epCount} episodes</span>` : ""}
                     ${ongoing ? '<span class="live">Still airing</span>' : status ? `<span>${esc(status)}</span>` : ""}`
              }
            </p>
            ${overview ? `<p class="add-preview-overview">${esc(overview)}</p>` : ""}
          </div>
        </div>
        <div id="addCmdBox"></div>
      </div>`;

    results.querySelector(".add-preview-back").addEventListener("click", () => {
      hint.textContent = "Pick one to see it before adding.";
      const q = input.value.trim();
      lastQuery = "";
      if (q.length >= 2) search(q);
    });

    if (!loading)
      addAction(d, detail, seasons, document.getElementById("addCmdBox"));
  }

  function addAction(d, detail, seasons, mount) {
    if (!mount) return;
    const id = String(d.id);
    const viewHref = viewHrefFor(id);

    if (UserVault.has(id)) {
      mount.innerHTML = `
        <div class="add-done">
          <span>Already in your ${NOUN === "anime" ? "anime" : "shows"}.</span>
          <a class="btn btn-accent sm" href="${viewHref}">Open it</a>
          <button class="btn sm" data-drop="1">Remove</button>
        </div>`;
      mount.querySelector("[data-drop]").addEventListener("click", () => {
        dropShow(id, d.name);
        addAction(d, detail, seasons, mount);
      });
      return;
    }

    if (!Array.isArray(seasons) || !seasons.length) {
      noEpisodes(d, mount);
      return;
    }

    mount.innerHTML = `
      <div class="add-done">
        <button class="btn btn-accent" data-save="1">
          + Add to my ${NOUN === "anime" ? "anime" : "shows"}
        </button>
        <span class="add-note">Saved here, and to your account if you are signed in.</span>
      </div>`;

    mount.querySelector("[data-save]").addEventListener("click", () => {
      const data = UserVault.transform(d, detail, seasons);
      const ok = UserVault.add(
        {
          id,
          name: d.name,
          kind: MODE,
          poster: d.poster_path
            ? `https://image.tmdb.org/t/p/w342${d.poster_path}`
            : "",
          year: (d.first_air_date || "").slice(0, 4),
        },
        data,
      );

      if (!ok) return addAction(d, detail, seasons, mount);

      if (typeof toast === "function") toast(`Added ${d.name}`);
      if (window.vaultHidden) window.vaultHidden.refresh();
      addAction(d, detail, seasons, mount);
    });
  }

  /* The source lists the show but has no episodes for it, so there is
     nothing to track yet. Say so, and offer the reference list instead. */
  function noEpisodes(d, mount) {
    const id = String(d.id);
    const saved = UserVault.hasWish(id);
    mount.innerHTML = `
      <div class="add-cmd">
        <b>No episode data for this one yet</b>
        <p>The episode source knows ${esc(d.name)} but has not listed its episodes, so there is nothing to tick off. That usually fills in later.</p>
        <button class="btn btn-accent sm" type="button" data-wish ${saved ? "disabled" : ""}>${saved ? "Saved to My List" : "Save to My List for later"}</button>
      </div>`;
    mount.querySelector("[data-wish]").addEventListener("click", () => {
      UserVault.addWish(d, MODE);
      if (typeof toast === "function") toast(`Saved ${d.name} to My List`);
      noEpisodes(d, mount);
    });
  }
})();
