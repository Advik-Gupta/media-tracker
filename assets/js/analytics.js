(() => {
  const el = (id) => document.getElementById(id);
  const root = el("analytics");
  if (!root) return;

  let UNIS = typeof UNIVERSES !== "undefined" ? UNIVERSES.slice() : [];
  const CATS = window.CATALOGUES || {};
  const COUNTS = { ...(window.SERIES_COUNTS || {}) };
  const EPS = { ...(window.EP_STATS || {}) };

  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );

  const VAULT_OF = (u) =>
    ({ list: "movie", artist: "movie", showlist: "show", animelist: "anime" })[u.kind] ||
    u.kind ||
    "movie";

  const VAULTS = [
    { id: "all", label: "Everything" },
    { id: "movie", label: "Movies" },
    { id: "show", label: "Shows" },
    { id: "anime", label: "Anime" },
  ];

  const state = { vault: "all" };

  /* Series are counted from your own shows and anime, the same ones their
     home pages list. A built-in series only counts if you ticked some of it
     and are not already tracking it yourself. */
  if (typeof UserVault !== "undefined") {
    const all = Store.exportAll();
    const now = Date.now();
    UNIS = UNIS.filter((u) => {
      if (u.kind !== "show" && u.kind !== "anime") return true;
      const shows = (COUNTS[u.id] && COUNTS[u.id].perShow) || [];
      if (shows.some((sh) => UserVault.has(sh.id))) return false;
      return Object.keys(all[u.id] || {}).length > 0;
    });
    UserVault.list().forEach((x) => {
      const data = UserVault.data(x.uni);
      if (!data) return;
      const eps = {};
      data.shows.forEach((sh) =>
        (sh.seasons || []).forEach((se) =>
          se.episodes.forEach((ep) => {
            if (!(ep.d ? new Date(ep.d).getTime() <= now : ep.r != null)) return;
            eps[`e${sh.id}-${se.n}x${ep.n}`] = [
              ep.r != null ? Math.round(ep.r * 10) : null,
              ep.m || 0,
              Number(String(ep.d || "").slice(0, 4)) || 0,
              ep.t,
            ];
          }),
        ),
      );
      EPS[x.uni] = eps;
      COUNTS[x.uni] = UserVault.countsFor(data);
      const host = UserVault.hostOf(x.id);
      UNIS.push({
        id: x.uni,
        name: x.name,
        kind: x.kind,
        cover: x.poster,
        href: `pages/${x.kind === "anime" ? "anime" : "shows"}/view.html?id=${host}`,
      });
    });
  }

  const store = Store.exportAll();
  const EP_KEY = /^e\d+-\d+x\d+$/;

  function gather() {
    const inScope = (u) => state.vault === "all" || VAULT_OF(u) === state.vault;

    const seen = new Set();
    let titles = 0;
    let watched = 0;
    let epTotal = 0;
    let epDone = 0;
    let minutes = 0;

    const byDecade = new Map();
    const byVault = new Map();
    const ratings = new Array(11).fill(0);
    const filmScores = [];
    const genres = new Map();
    const rated = [];
    const shelves = [];
    const records = { best: null, worst: null };

    for (const u of UNIS) {
      if (!inScope(u)) continue;
      const vault = VAULT_OF(u);
      const cat = CATS[u.id];
      const meta = COUNTS[u.id];
      const filler = store[`__filler_${u.id}`] || {};
      const bucket = store[u.id] || {};

      let uTotal = 0;
      let uDone = 0;
      /* The same film can sit on several shelves; a library counts it once. */
      let vTotal = 0;
      let vDone = 0;

      if (meta && EPS[u.id]) {
        for (const [key, [r10, mins, year, epTitle]] of Object.entries(
          EPS[u.id],
        )) {
          if (filler[key]) continue;
          uTotal += 1;
          epTotal += 1;
          const done = !!bucket[key];
          if (!done) continue;
          uDone += 1;
          epDone += 1;
          minutes += mins;

          if (r10 != null) {
            const whole = Math.min(10, Math.max(0, Math.round(r10 / 10)));
            ratings[whole] += 1;
            const rating = r10 / 10;
            if (!records.best || rating > records.best.rating)
              records.best = { rating, key, uni: u, title: epTitle };
            if (!records.worst || rating < records.worst.rating)
              records.worst = { rating, key, uni: u, title: epTitle };
          }

          const d = year ? Math.floor(year / 10) * 10 : 0;
          if (d) {
            const row = byDecade.get(d) || { total: 0, done: 0 };
            row.done += 1;
            byDecade.set(d, row);
          }
        }
        for (const [key, [, , year]] of Object.entries(EPS[u.id])) {
          if (filler[key] || bucket[key]) continue;
          const d = year ? Math.floor(year / 10) * 10 : 0;
          if (!d) continue;
          const row = byDecade.get(d) || { total: 0, done: 0 };
          row.total += 1;
          byDecade.set(d, row);
        }
      }

      if (cat && cat.items) {
        const items =
          typeof resolvedItems === "function" ? resolvedItems(cat) : cat.items;
        for (const it of items) {
          if (it.alias) continue;
          const ref = progressRef(u.id, it);
          const key = ref.join("/");
          const first = !seen.has(key);
          seen.add(key);

          if (first) titles += 1;
          const counts = !(meta && EPS[u.id]);
          if (counts) uTotal += 1;
          if (counts && first) vTotal += 1;

          const d = it.release
            ? Math.floor(Number(it.release.slice(0, 4)) / 10) * 10
            : 0;
          const row = d ? byDecade.get(d) || { total: 0, done: 0 } : null;

          const g = Array.isArray(it.genres) ? it.genres : [];
          const watchedNow = Store.has(...ref);
          if (first) {
            g.forEach((name) => {
              const row = genres.get(name) || { total: 0, done: 0 };
              row.total += 1;
              if (watchedNow) row.done += 1;
              genres.set(name, row);
            });
            const r = typeof it.rgRating === "number" ? it.rgRating : it.score;
            if (watchedNow && typeof r === "number") rated.push(r);
          }

          if (watchedNow) {
            if (counts) uDone += 1;
            if (counts && first) vDone += 1;
            if (first) {
              watched += 1;
              minutes += it.mins || 0;
              if (it.score) filmScores.push(it.score);
              if (row) row.done += 1;
            }
          } else if (row && first) {
            row.total += 1;
          }
          if (row && first) byDecade.set(d, row);
        }
      }

      const v = byVault.get(vault) || { total: 0, done: 0 };
      const eps = meta && EPS[u.id];
      v.total += eps ? uTotal : vTotal;
      v.done += eps ? uDone : vDone;
      byVault.set(vault, v);

      const perShow = (meta && meta.perShow) || [];
      if (perShow.length > 1 && EPS[u.id]) {
        for (const sh of perShow) {
          const prefix = `e${sh.id}-`;
          let t = 0;
          let dn = 0;
          for (const key of Object.keys(EPS[u.id])) {
            if (!key.startsWith(prefix) || filler[key]) continue;
            t += 1;
            if (bucket[key]) dn += 1;
          }
          if (t > 0) {
            shelves.push({
              id: `${u.id}:${sh.id}`,
              name: sh.title,
              href: u.href,
              vault,
              total: t,
              done: dn,
              pct: (dn / t) * 100,
            });
          }
        }
      } else if (uTotal > 0) {
        shelves.push({
          id: u.id,
          name: u.name,
          href: u.href,
          vault,
          total: uTotal,
          done: uDone,
          pct: (uDone / uTotal) * 100,
        });
      }
    }

    for (const [, row] of byDecade) row.total += row.done;

    return {
      titles,
      watched,
      epTotal,
      epDone,
      minutes,
      byDecade: [...byDecade.entries()].sort((a, b) => a[0] - b[0]),
      byVault,
      ratings,
      filmScores,
      genres: [...genres.entries()]
        .map(([name, r]) => ({
          name,
          ...r,
          pct: r.total ? (r.done / r.total) * 100 : 0,
        }))
        .sort((x, y) => y.done - x.done || y.total - x.total),
      rated,
      shelves,
      records,
    };
  }

  const fmtHours = (m) =>
    m >= 1440 ? `${(m / 1440).toFixed(1)}d` : `${Math.round(m / 60)}h`;

  function statCard(value, label, sub) {
    return `<div class="acard">
      <b data-count="${value}">0</b>
      <span>${esc(label)}</span>
      ${sub ? `<em>${esc(sub)}</em>` : ""}
    </div>`;
  }

  function columns(rows, opts = {}) {
    if (!rows.length) return `<p class="a-empty">Nothing to show yet.</p>`;
    const max = Math.max(...rows.map((r) => r.value), 1);

    return `<div class="colchart" role="img" aria-label="${esc(opts.label || "")}">
      ${rows
        .map(
          (r) => `
        <div class="col" tabindex="0"
             title="${esc(r.title || `${r.label}: ${r.value}`)}">
          <span class="col-value">${r.value}</span>
          <span class="col-bar" style="height:${(r.value / max) * 100}%;${
            r.color ? `background:${r.color}` : ""
          }"></span>
          <span class="col-label">${esc(r.label)}</span>
        </div>`,
        )
        .join("")}
    </div>`;
  }

  function bars(rows) {
    if (!rows.length) return `<p class="a-empty">Nothing to show yet.</p>`;
    return `<div class="barlist">
      ${rows
        .map(
          (r) => `
        <a class="barrow" href="${r.href || "#"}" title="${esc(r.title || "")}">
          <span class="barrow-name">${esc(r.label)}</span>
          <span class="barrow-track"><i style="width:${r.pct}%"></i></span>
          <span class="barrow-value">${r.value}</span>
        </a>`,
        )
        .join("")}
    </div>`;
  }

  function ring(done, total, label) {
    const pct = total ? (done / total) * 100 : 0;
    const C = 2 * Math.PI * 52;
    return `<div class="ringwrap">
      <svg viewBox="0 0 120 120" class="bigring" aria-hidden="true">
        <circle cx="60" cy="60" r="52" class="ring-track" />
        <circle cx="60" cy="60" r="52" class="ring-fill"
                style="stroke-dasharray:${C};stroke-dashoffset:${C - (pct / 100) * C}" />
      </svg>
      <div class="ringlabel">
        <b>${Math.round(pct)}%</b>
        <span>${esc(label)}</span>
      </div>
    </div>`;
  }

  const BAND = (r) =>
    r >= 9.7
      ? "cinema"
      : r >= 9
        ? "awesome"
        : r >= 8
          ? "great"
          : r >= 7
            ? "good"
            : r >= 6
              ? "average"
              : r >= 5
                ? "bad"
                : "garbage";

  function describe(rec) {
    if (!rec) return "";
    const m = rec.key.match(/^e(\d+)-(\d+)x(\d+)$/);
    if (!m) return rec.title || rec.key;

    const tmdb = Number(m[1]);
    const meta = COUNTS[rec.uni.id];
    const show = ((meta && meta.perShow) || []).find((s) => s.id === tmdb);
    const showName = (show && show.title) || rec.uni.name;

    const code = `S${String(m[2]).padStart(2, "0")}E${String(m[3]).padStart(2, "0")}`;
    return rec.title
      ? `${rec.title} - ${showName}, ${code}`
      : `${showName}, ${code}`;
  }

  const EPISODIC = new Set(["show", "anime"]);

  function headlineCards(d, totalDone, totalAll) {
    const startedCount = d.shelves.filter((s) => s.done > 0).length;
    const doneCount = d.shelves.filter(
      (s) => s.total && s.done === s.total,
    ).length;
    const v = state.vault;

    if (EPISODIC.has(v)) {
      return [
        statCard(
          totalDone,
          "episodes watched",
          `of ${totalAll.toLocaleString()}`,
        ),
        statCard(
          Math.round(d.minutes / 60),
          "hours watched",
          fmtHours(d.minutes),
        ),
        statCard(startedCount, "series started", `of ${d.shelves.length}`),
        statCard(doneCount, "completed", "every episode"),
      ].join("");
    }

    if (v === "movie") {
      return [
        statCard(totalDone, "films watched", `of ${totalAll.toLocaleString()}`),
        statCard(startedCount, "shelves started", `of ${d.shelves.length}`),
        statCard(doneCount, "completed", "start to finish"),
        statCard(
          Math.round(d.minutes / 60),
          "hours logged",
          "where runtimes are known",
        ),
      ].join("");
    }

    return [
      statCard(totalDone, "finished", `of ${totalAll.toLocaleString()}`),
      statCard(
        Math.round(d.minutes / 60),
        "hours watched",
        fmtHours(d.minutes),
      ),
      statCard(startedCount, "shelves started", `of ${d.shelves.length}`),
      statCard(doneCount, "completed", "start to finish"),
    ].join("");
  }

  function qualityPanel(d) {
    const v = state.vault;
    const anyEpisodes = d.ratings.some((n) => n > 0);

    if ((v === "all" || EPISODIC.has(v)) && anyEpisodes) {
      return `<section class="a-panel">
        <h2>How good was it?</h2>
        <p class="a-sub">Every episode you have watched, by its rating.</p>
        ${columns(
          d.ratings
            .map((n, i) => ({ n, i }))
            .filter((r) => r.i >= 3)
            .map((r) => ({
              label: String(r.i),
              value: r.n,
              color: `var(--b-${BAND(r.i)})`,
              title: `${r.n} episodes rated around ${r.i}`,
            })),
        )}
      </section>`;
    }

    const top = d.shelves
      .filter((s) => s.done > 0)
      .sort((a, b) => b.done - a.done)
      .slice(0, 8);

    const noun = v === "movie" ? "films" : "titles";

    return `<section class="a-panel">
      <h2>Where it went</h2>
      <p class="a-sub">The shelves you have put the most ${noun} into.</p>
      ${bars(
        top.map((s) => ({
          label: s.name,
          value: String(s.done),
          pct: (s.done / (top[0] ? top[0].done : 1)) * 100,
          href: s.href,
          title: `${s.done} of ${s.total}`,
        })),
      )}
    </section>`;
  }

  const busiestDecade = (d) => {
    const rows = d.byDecade.filter(([, r]) => r.done > 0);
    if (!rows.length) return null;
    const [decade, row] = rows.reduce((a, b) =>
      b[1].done > a[1].done ? b : a,
    );
    return { decade, done: row.done };
  };

  function genrePanel(d) {
    const top = d.genres.filter((g) => g.done > 0).slice(0, 12);
    if (!top.length) return "";

    const max = Math.max(...top.map((g) => g.done), 1);
    return `<section class="a-panel">
      <h2>What you actually watch</h2>
      <p class="a-sub">By genre, counting only what you have finished.</p>
      <div class="barlist">
        ${top
          .map(
            (g) => `
          <div class="barrow" title="${g.done} of ${g.total} in this genre">
            <span class="barrow-name">${esc(g.name)}</span>
            <span class="barrow-track"><i style="width:${(g.done / max) * 100}%"></i></span>
            <span class="barrow-value">${g.done}</span>
          </div>`,
          )
          .join("")}
      </div>
    </section>`;
  }

  /* ---------- when it was watched ---------- */

  const DAY = 86400000;
  const WEEKS = 26;
  const dayKey = (t) => {
    const x = new Date(t);
    return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
  };
  const EP = /^e(\d+)-(\d+)x(\d+)$/;

  /* A log entry back to something readable: { title, sub, href, vault }. */
  function readEntry({ bucket, id }) {
    const m = id.match(EP);
    if (m) {
      const code = `S${m[2]} E${m[3]}`;
      const own = typeof UserVault !== "undefined" && UserVault.entry(m[1]);
      if (own)
        return {
          title: own.name,
          sub: code,
          href: `pages/${own.kind === "anime" ? "anime" : "shows"}/view.html?id=${m[1]}`,
          vault: own.kind,
          poster: own.poster,
        };
      const u = UNIS.find((x) => x.id === bucket);
      const meta = COUNTS[bucket];
      const show = ((meta && meta.perShow) || []).find((x) => String(x.id) === m[1]);
      return u && { title: show ? show.title : u.name, sub: code, href: u.href, vault: VAULT_OF(u), poster: (show && show.poster) || u.cover };
    }
    const f = typeof FILMS !== "undefined" && FILMS[id];
    if (f)
      return { title: f.title, sub: String(f.release || "").slice(0, 4), href: `pages/movies/view.html?film=${encodeURIComponent(id)}`, vault: "movie", poster: f.poster };
    if (bucket.startsWith("__seen_")) return { title: id, sub: "", href: "pages/watchlist.html", vault: "movie" };
    for (const u of UNIS) {
      const cat = CATS[u.id];
      if (!cat || (bucket !== "__shared" && u.id !== bucket)) continue;
      const it = (cat.items || []).find((x) => (bucket === "__shared" ? x.link === id : x.id === id));
      if (it) return { title: it.title, sub: String(it.release || "").slice(0, 4), href: u.href, vault: VAULT_OF(u), poster: it.poster };
    }
    return null;
  }

  function activityPanel() {
    const log = Store.seenLog()
      .map((e) => ({ ...e, ...(readEntry(e) || {}) }))
      .filter((e) => e.title && (state.vault === "all" || e.vault === state.vault));
    if (!log.length)
      return `<section class="a-panel a-activity">
        <h2>Recent activity</h2>
        <p class="a-empty">Dates are kept from now on. Tick something and it shows up here.</p>
      </section>`;

    const per = new Map();
    log.forEach((e) => per.set(dayKey(e.at), (per.get(dayKey(e.at)) || 0) + 1));

    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const start = new Date(today.getTime() - ((WEEKS - 1) * 7 + ((today.getDay() + 6) % 7)) * DAY);
    const max = Math.max(...per.values());
    const cells = [];
    for (let t = start.getTime(); t <= today.getTime() + 1000; t += DAY) {
      const n = per.get(dayKey(t)) || 0;
      const lvl = n ? Math.max(1, Math.ceil((n / max) * 4)) : 0;
      cells.push(
        `<i data-l="${lvl}" title="${n ? `${n} watched` : "Nothing"} on ${new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}"></i>`,
      );
    }

    let run = 0;
    for (let t = today.getTime(); ; t -= DAY) {
      if (per.has(dayKey(t))) run += 1;
      else if (t !== today.getTime()) break;
    }
    const month = log.filter((e) => {
      const d = new Date(e.at);
      return d.getMonth() === today.getMonth() && d.getFullYear() === today.getFullYear();
    }).length;

    return `<section class="a-panel a-activity">
      <div class="a-act-cal">
        <h2>Recent activity</h2>
        <p class="a-sub">${month} watched this month${run > 1 ? ` · ${run} days in a row` : ""}</p>
        <div class="cal" role="img" aria-label="Titles watched per day over the last ${WEEKS} weeks">${cells.join("")}</div>
        <p class="cal-key">Less <i data-l="0"></i><i data-l="1"></i><i data-l="2"></i><i data-l="3"></i><i data-l="4"></i> More</p>
      </div>
      <ol class="a-recent">
        ${log
          .slice(0, 6)
          .map(
            (e) => `<li><a href="${esc(e.href)}">
              <span class="a-thumb">${e.poster ? `<img src="${esc(e.poster)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>
              <span><b>${esc(e.title)}</b><small>${esc(e.sub)}</small></span>
              <time>${new Date(e.at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</time></a></li>`,
          )
          .join("")}
      </ol>
    </section>`;
  }

  let first = true;
  function render() {
    const d = gather();

    const totalDone = d.epDone + d.watched;
    const totalAll = d.epTotal + d.titles;

    const inProgress = d.shelves
      .filter((s) => s.done > 0 && s.done < s.total)
      .sort((a, b) => b.pct - a.pct || b.done - a.done)
      .slice(0, 10);

    const finished = d.shelves
      .filter((s) => s.total > 0 && s.done === s.total)
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);

    root.innerHTML = `
      <div class="a-filters">
        ${VAULTS.map(
          (v) => `<button class="chip${state.vault === v.id ? " active" : ""}"
                    data-vault="${v.id}">${v.label}</button>`,
        ).join("")}
      </div>

      <section class="a-stats">${headlineCards(d, totalDone, totalAll)}</section>

      ${activityPanel()}

      <div class="a-row">
        <section class="a-panel a-ring-panel">
          <h2>Overall</h2>
          ${ring(totalDone, totalAll, "of everything in view")}
          <div class="vault-legend">
            ${[...d.byVault.entries()]
              .sort((a, b) => b[1].done - a[1].done)
              .map(
                ([k, v]) => `<div class="vl-row">
                  <span class="vl-name">${{ movie: "Movies", show: "Shows", anime: "Anime" }[k] || esc(k)}</span>
                  <span class="vl-track"><i style="width:${v.total ? (v.done / v.total) * 100 : 0}%"></i></span>
                  <span class="vl-val">${v.done} / ${v.total}</span>
                </div>`,
              )
              .join("")}
          </div>
        </section>

        <section class="a-panel">
          <h2>By decade</h2>
          <p class="a-sub">Everything you have finished, by when it came out.</p>
          ${columns(
            d.byDecade.map(([dec, row]) => ({
              label: String(dec),
              value: row.done,
              title: `${dec}s - ${row.done} of ${row.total} finished`,
            })),
            { label: "Finished titles by decade" },
          )}
        </section>
      </div>

      <div class="a-row">
        ${qualityPanel(d)}

        <section class="a-panel">
          <h2>Furthest along</h2>
          <p class="a-sub">Of everything you are partway through, closest to done first.</p>
          ${bars(
            inProgress.map((s) => ({
              label: s.name,
              value: `${Math.round(s.pct)}%`,
              pct: s.pct,
              href: s.href,
              title: `${s.done} of ${s.total}`,
            })),
          )}
        </section>
      </div>

      <div class="a-row">
        ${genrePanel(d)}

        <section class="a-panel">
          <h2>Finished</h2>
          <p class="a-sub">Seen start to finish, biggest first.</p>
          ${bars(
            finished.map((s) => ({
              label: s.name,
              value: `${s.total}`,
              pct: 100,
              href: s.href,
              title: `all ${s.total} watched`,
            })),
          )}
        </section>

        <section class="a-panel">
          <h2>Records</h2>
          <div class="records">
            ${
              d.records.best &&
              (state.vault === "all" || EPISODIC.has(state.vault))
                ? `<div class="record">
                     <span class="rlabel">Best you have seen</span>
                     <b class="r-${BAND(d.records.best.rating)}">${d.records.best.rating.toFixed(1)}</b>
                     <span class="rname">${esc(describe(d.records.best))}</span>
                   </div>`
                : ""
            }
            ${
              d.records.worst &&
              (state.vault === "all" || EPISODIC.has(state.vault))
                ? `<div class="record">
                     <span class="rlabel">Worst you have seen</span>
                     <b class="r-${BAND(d.records.worst.rating)}">${d.records.worst.rating.toFixed(1)}</b>
                     <span class="rname">${esc(describe(d.records.worst))}</span>
                   </div>`
                : ""
            }
            ${
              d.minutes
                ? `<div class="record">
                     <span class="rlabel">Time invested</span>
                     <b>${fmtHours(d.minutes)}</b>
                     <span class="rname">${Math.round(d.minutes / 60).toLocaleString()} hours of screen time</span>
                   </div>`
                : ""
            }
            ${
              d.rated.length
                ? `<div class="record">
                     <span class="rlabel">Your average</span>
                     <b>${(d.rated.reduce((s, r) => s + r, 0) / d.rated.length).toFixed(1)}</b>
                     <span class="rname">across ${d.rated.length} rated titles you finished</span>
                   </div>`
                : ""
            }
            ${
              d.genres.filter((g) => g.done > 0)[0]
                ? `<div class="record">
                     <span class="rlabel">Your genre</span>
                     <b>${esc(d.genres.filter((g) => g.done > 0)[0].name)}</b>
                     <span class="rname">${d.genres.filter((g) => g.done > 0)[0].done} finished, more than any other</span>
                   </div>`
                : ""
            }
            ${
              busiestDecade(d)
                ? `<div class="record">
                     <span class="rlabel">Your decade</span>
                     <b>${busiestDecade(d).decade}s</b>
                     <span class="rname">${busiestDecade(d).done} finished, more than any other</span>
                   </div>`
                : ""
            }
          </div>
        </section>
      </div>`;

    root.querySelectorAll("[data-vault]").forEach((b) =>
      b.addEventListener("click", () => {
        state.vault = b.dataset.vault;
        render();
      }),
    );

    countUp();
  }

  function countUp() {
    root.querySelectorAll("[data-count]").forEach((n) =>
      Motion.count(n, Number(n.dataset.count) || 0, (v) => Math.round(v).toLocaleString()),
    );
    if (first) Motion.enter(root.querySelectorAll(".a-stats .acard, .a-panel"));
    first = false;
    if (Motion.on()) {
      const seen = (sel) => [...root.querySelectorAll(sel)].filter((n) => Motion.inView(n));
      const cols = seen(".col-bar");
      const rows = seen(".barrow-track i, .vl-track i");
      if (cols.length)
        Motion.gsap.from(cols, { scaleY: 0, transformOrigin: "bottom", duration: 0.5, stagger: 0.02, clearProps: "transform" });
      if (rows.length)
        Motion.gsap.from(rows, { scaleX: 0, transformOrigin: "left", duration: 0.5, stagger: 0.02, clearProps: "transform" });
    }
  }

  render();
})();
