(() => {
  const root = document.getElementById("mvRoot");
  if (!root) return;

  const crumb = document.getElementById("mvCrumb");
  const params = new URLSearchParams(location.search);
  const key = (params.get("film") || "").trim();

  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  const reg = (typeof FILMS !== "undefined" && FILMS[key]) || null;

  if (!key || !reg) {
    root.innerHTML = `
      <div class="view-fail" style="margin-top:var(--s5)">
        <b>No film specified.</b>
        <p>This page needs a film key, like ?film=inception-2010.</p>
        <a class="btn" href="index.html">← All universes</a>
      </div>`;
    crumb.textContent = "/ Not found";
    return;
  }

  const year = reg.release ? reg.release.slice(0, 4) : "";
  const ref =
    typeof progressRef === "function"
      ? progressRef("__shared", { film: key })
      : ["__shared", key];

  document.title = `${reg.title} - Media Vault`;
  crumb.textContent = `/ ${reg.title}`;

  function shelves() {
    const ids = (window.FILM_SHELVES || {})[key] || [];
    const meta = window.SHELF_META || {};
    return ids.map((id) => meta[id]).filter(Boolean);
  }

  /* Other catalogued films by the same director. */
  function moreBy(name) {
    if (!name || !window.FILM_DETAILS) return [];
    const first = name.split(/,\s*/)[0];
    return Object.entries(window.FILM_DETAILS)
      .filter(([k, d]) => k !== key && FILMS[k] && FILMS[k].poster && String(d.d || "").split(/,\s*/).includes(first))
      .map(([k]) => ({ k, f: FILMS[k] }))
      .sort((a, b) => (b.f.rgRating ?? b.f.score ?? 0) - (a.f.rgRating ?? a.f.score ?? 0))
      .slice(0, 12);
  }

  function render(omdb, state) {
    const watched = Store.has(...ref);
    const poster = reg.poster || (omdb && omdb.poster) || null;
    const genres =
      reg.genres && reg.genres.length
        ? reg.genres
        : (omdb && omdb.genres) || [];
    const rating = reg.rgRating != null ? reg.rgRating : reg.score;
    const where = shelves();
    const known = (window.FILM_DETAILS || {})[key] || {};
    const director = (omdb && omdb.director) || known.d || "";
    const plot = (omdb && omdb.plot) || reg.synopsis || known.s || "";
    const more = moreBy(director);
    const onList = Store.watchlist().some((e) => e.film === key || e.id === key);

    const fact = (label, value) =>
      value ? `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>` : "";

    const people = (label, names) =>
      names && names.length
        ? `<div class="wc-people"><dt>${label}</dt><dd>${names
            .map((n) => `<span>${esc(n)}</span>`)
            .join("")}</dd></div>`
        : "";

    root.innerHTML = `
      <article class="mv">
        <div class="mv-poster${poster ? "" : " ph"}">
          ${poster ? `<img src="${esc(poster)}" alt="Poster for ${esc(reg.title)}">` : `<span class="ph-init">${esc(reg.title.slice(0, 2).toUpperCase())}</span>`}
        </div>

        <div class="mv-body">
          <h1>${esc(reg.title)}</h1>

          <p class="mv-line">
            ${year ? `<span>${esc(year)}</span>` : ""}
            ${omdb && omdb.mins ? `<span>${fmtRuntime(omdb.mins)}</span>` : reg.mins ? `<span>${fmtRuntime(reg.mins)}</span>` : ""}
            ${omdb && omdb.rated && omdb.rated !== "N/A" ? `<span>${esc(omdb.rated)}</span>` : ""}
            ${omdb && omdb.countries.length ? `<span>${esc(omdb.countries[0])}</span>` : ""}
          </p>

          ${
            genres.length
              ? `<p class="wc-genres">${genres
                  .map((g) => `<span class="wc-genre">${esc(g)}</span>`)
                  .join("")}</p>`
              : ""
          }

          <div class="wc-scores">
            ${rating != null ? `<span class="wc-score imdb"><b>${Number(rating).toFixed(1)}</b>IMDb${reg.rgVotes ? ` · ${reg.rgVotes.toLocaleString()}` : ""}</span>` : ""}
            ${omdb && omdb.rt ? `<span class="wc-score rt"><b>${esc(omdb.rt)}</b>Rotten Tomatoes</span>` : ""}
            ${omdb && omdb.mc ? `<span class="wc-score mc"><b>${esc(omdb.mc)}</b>Metacritic</span>` : ""}
            ${state === "loading" ? '<span class="wc-loading"><i class="spinner"></i>Looking up…</span>' : ""}
          </div>

          <div class="mv-actions">
            <button class="btn ${watched ? "" : "btn-accent"}" id="mvToggle">
              ${watched ? "Mark as unwatched" : "Mark as watched"}
            </button>
            <button class="btn" id="mvList">${onList ? "On My List" : "Add to My List"}</button>
            ${
              window.UniEdit
                ? `<label class="btn mv-file"><span>Add to…</span><select id="mvTarget" aria-label="Add to a universe, list or artist">${UniEdit.targetOptions(null, "Add to…")}</select></label>`
                : ""
            }
            ${omdb && omdb.imdbID ? `<a class="btn" href="https://www.imdb.com/title/${esc(omdb.imdbID)}/" target="_blank" rel="noopener">IMDb ↗</a>` : ""}
          </div>

          ${Journal.block(ref)}

          ${plot ? `<p class="mv-plot">${esc(plot)}</p>` : ""}

          <dl class="wc-credits mv-credits">
            ${fact("Director", director)}
            ${omdb ? people("Cast", omdb.cast) : ""}
            ${omdb ? people("Writers", omdb.writers) : ""}
            ${omdb ? fact("Language", (omdb.languages || []).join(", ")) : ""}
            ${omdb ? fact("Country", (omdb.countries || []).join(", ")) : ""}
            ${omdb ? fact("Released", omdb.released) : ""}
            ${omdb ? fact("Box office", omdb.boxOffice) : ""}
            ${omdb ? fact("Awards", omdb.awards) : ""}
          </dl>

          ${
            state === "missing"
              ? `<p class="mv-missing">
                   No further details found for this film - OMDb has no entry
                   for it. Older and non-English titles are often missing.
                 </p>`
              : ""
          }

          ${
            where.length
              ? `<div class="mv-where">
                   <span class="rlabel">Appears in</span>
                   <p>${where
                     .map(
                       (u) =>
                         `<a class="badge" style="--bc:${u.accent}" href="${u.href}">${esc(u.name)}</a>`,
                     )
                     .join(" ")}</p>
                 </div>`
              : ""
          }
        </div>
      </article>
      ${
        more.length
          ? `<section class="mv-more">
               <h2>More from ${esc(director.split(/,\s*/)[0])}</h2>
               <div class="mv-strip">${more
                 .map(
                   ({ k, f }) => `<a class="pcard${Store.has("__shared", k) ? " done" : ""}" href="pages/movies/view.html?film=${esc(k)}">
                     <span class="pcard-poster"><img src="${esc(f.poster)}" alt="" loading="lazy" onerror="this.remove()"></span>
                     <span class="pcard-title">${esc(f.title)}</span>
                     <span class="pcard-meta"><span>${esc(String(f.release || "").slice(0, 4))}</span></span></a>`,
                 )
                 .join("")}</div>
             </section>`
          : ""
      }`;

    root.querySelector("#mvToggle").addEventListener("click", () => {
      Store.toggle(...ref);
      render(omdb, state);
    });
    Journal.bind(root, ref);

    root.querySelector("#mvList").addEventListener("click", () => {
      const list = Store.watchlist();
      const at = list.findIndex((e) => e.film === key || e.id === key);
      if (at >= 0) Store.watchlistRemove(at);
      else
        Store.watchlistAdd({ title: reg.title, film: key, id: key, year, poster: poster || "", mins: reg.mins });
      toast(at >= 0 ? `Took ${reg.title} off My List` : `Added ${reg.title} to My List`);
      render(omdb, state);
    });
    const target = root.querySelector("#mvTarget");
    if (target)
      target.addEventListener("change", () => {
        const v = target.value;
        target.value = "";
        UniEdit.chooseTarget(v, (id) => {
          const ok = MyUniverses.addItem(id, MyUniverses.itemFromPick({ film: key, title: reg.title }));
          const u = UNIVERSES.find((x) => x.id === id);
          toast(ok ? `Added to ${MyUniverses.nameOf(id)}` : `Already in ${MyUniverses.nameOf(id)}`, {
            label: "Open",
            action: () => u && (location.href = u.href),
          });
        });
      });
  }

  render(null, "loading");
  Motion.enter(root.querySelectorAll(".mv-poster, .mv-body"));

  if (!OMDb.enabled()) {
    render(null, "missing");
    return;
  }

  OMDb.lookup({ title: reg.title, year })
    .then((d) => render(d, d ? "ok" : "missing"))
    .catch(() => render(null, "missing"));
})();
