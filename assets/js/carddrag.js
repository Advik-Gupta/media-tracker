/* ============================================================
   CARD DRAG - pick a library card up and put it down somewhere else,
   in the same section or another one.

   Mouse: press and move. Touch: press and hold, so a swipe still pages
   the carousel. While a card is held, a dock at the bottom of the
   screen offers each section directly, because the sections are often
   further apart than one screen. Escape puts the card back.
   ============================================================ */

window.CardDrag = (() => {
  const HOLD = 320;
  const SLOP = 7;

  /* opts: { grids: {kind: el}, targets(kind) -> [kind], label(kind),
             size() -> cards per page, turn(kind, dir), onDrop(info), onCancel() } */
  function attach(opts) {
    let press = null;
    let drag = null;

    const kindOfGrid = (grid) =>
      Object.keys(opts.grids).find((k) => opts.grids[k] === grid);
    const cardsIn = (grid) => [...grid.querySelectorAll("[data-uni]")];

    function start(card, x, y, touch) {
      const box = card.getBoundingClientRect();
      const grid = card.closest("[data-sortable]");
      const from = kindOfGrid(grid);
      const allowed = opts.targets(from);

      const ghost = card.cloneNode(true);
      ghost.classList.add("card-ghost");
      ghost.classList.remove("reveal");
      ghost.removeAttribute("data-uni");
      ghost.removeAttribute("data-flip");
      Object.assign(ghost.style, {
        width: `${box.width}px`,
        height: `${box.height}px`,
        left: `${box.left}px`,
        top: `${box.top}px`,
      });
      document.body.append(ghost);
      card.classList.add("dragging");
      document.body.classList.add("is-dragging");
      allowed.forEach((k) => opts.grids[k].classList.add("reordering"));

      let dock = null;
      if (allowed.length > 1) {
        dock = document.createElement("div");
        dock.className = "drag-dock";
        dock.innerHTML = allowed
          .map(
            (k) =>
              `<span data-dock="${k}"${k === from ? ' class="here"' : ""}>${opts.label(k)}</span>`,
          )
          .join("");
        document.body.append(dock);
        requestAnimationFrame(() => dock && dock.classList.add("show"));
      }

      drag = {
        card, ghost, dock, from, allowed, touch,
        id: card.dataset.uni,
        dx: x - box.left, dy: y - box.top,
        ox: box.left, oy: box.top,
        x, y,
        quiet: 0, edge: null, over: null, docked: null,
      };
      if (Motion.on())
        Motion.gsap.to(ghost, { scale: 1.03, rotation: 0.6, duration: 0.18 });
      if (touch && navigator.vibrate) navigator.vibrate(8);
      move(x, y);
      drag.raf = requestAnimationFrame(loop);
    }

    /* Keep every page at its full count while cards shift around. */
    function repage(grid) {
      const pages = [...grid.querySelectorAll(".carousel-page")];
      if (!pages.length) return;
      const n = opts.size();
      const cells = pages.flatMap((p) => [...p.children]);
      cells.forEach((c, i) => {
        let page = pages[Math.floor(i / n)];
        if (!page) {
          page = pages[0].cloneNode(false);
          grid.append(page);
          pages.push(page);
        }
        if (page.children[i % n] !== c)
          page.insertBefore(c, page.children[i % n] || null);
      });
      pages.forEach((p) => !p.children.length && p.remove());
    }

    function place(grid, ref, after) {
      const { card } = drag;
      const was = card.closest("[data-sortable]");
      const at = ref ? (after ? ref.nextSibling : ref) : null;
      if (at === card || (ref && !after && card.nextSibling === ref)) return;
      Motion.flip(
        [was, grid === was ? null : grid],
        () => {
          if (ref) ref.parentElement.insertBefore(card, at);
          else {
            let page = grid.querySelector(".carousel-page:last-child");
            if (!page && !grid.classList.contains("uni-grid")) {
              page = document.createElement("div");
              page.className = "carousel-page";
              page.style.setProperty("--cols", opts.cols());
              grid.append(page);
            }
            (page || grid).append(card);
          }
          repage(was);
          if (grid !== was) repage(grid);
        },
        { duration: 0.24 },
      );
      drag.quiet = performance.now() + 200;
    }

    function move(x, y) {
      drag.x = x;
      drag.y = y;
      drag.ghost.style.left = `${x - drag.dx}px`;
      drag.ghost.style.top = `${y - drag.dy}px`;

      const hit = document.elementFromPoint(x, y);
      const dock = hit && hit.closest("[data-dock]");
      drag.docked = dock ? dock.dataset.dock : null;
      if (drag.dock)
        drag.dock.querySelectorAll("[data-dock]").forEach((n) =>
          n.classList.toggle("on", n === dock),
        );
      if (dock || !hit || performance.now() < drag.quiet) return;

      const section = hit.closest("[data-section]");
      const kind = section && section.dataset.section;
      if (!kind || !drag.allowed.includes(kind)) return;
      const grid = opts.grids[kind];
      const over = hit.closest("[data-uni]");
      if (over && over !== drag.card && grid.contains(over)) {
        const r = over.getBoundingClientRect();
        place(grid, over, x > r.left + r.width / 2);
      } else if (!over && !grid.contains(drag.card)) {
        /* Over the section but not a card: join the page being looked at. */
        const seen = cardsIn(grid).filter((c) => Motion.inView(c, 0));
        place(grid, seen[seen.length - 1] || null, true);
      }
    }

    function loop() {
      if (!drag) return;
      const { x, y, docked } = drag;
      if (!docked) {
        const h = window.innerHeight;
        let v = 0;
        if (y < 110) v = -Math.ceil((110 - y) / 7);
        else if (y > h - 130) v = Math.ceil((y - (h - 130)) / 9);
        if (v) {
          window.scrollBy({ top: v, behavior: "instant" });
          if (performance.now() > drag.quiet) move(x, y);
        }

        const hit = document.elementFromPoint(x, y);
        const track = hit && hit.closest("[data-track]");
        let dir = 0;
        if (track) {
          const b = track.getBoundingClientRect();
          const zone = Math.min(56, b.width * 0.12);
          dir = x < b.left + zone ? -1 : x > b.right - zone ? 1 : 0;
        }
        const now = performance.now();
        if (!dir) drag.edge = null;
        else if (!drag.edge || drag.edge.dir !== dir) drag.edge = { dir, at: now + 480 };
        else if (now > drag.edge.at) {
          opts.turn(track.dataset.track, dir);
          drag.edge.at = now + 850;
          drag.quiet = now + 420;
        }
      }
      drag.raf = requestAnimationFrame(loop);
    }

    function teardown() {
      const d = drag;
      drag = null;
      cancelAnimationFrame(d.raf);
      document.body.classList.remove("is-dragging");
      Object.values(opts.grids).forEach((g) => g.classList.remove("reordering"));
      if (d.dock) {
        d.dock.classList.remove("show");
        setTimeout(() => d.dock.remove(), 200);
      }
      return d;
    }

    function swallowClick() {
      const stop = (e) => {
        e.preventDefault();
        e.stopPropagation();
      };
      window.addEventListener("click", stop, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", stop, true), 60);
    }

    function settle(d, done) {
      const finish = () => {
        d.ghost.remove();
        d.card.classList.remove("dragging");
        done();
      };
      if (!Motion.on() || !d.card.isConnected) return finish();
      const r = d.card.getBoundingClientRect();
      Motion.gsap.to(d.ghost, {
        left: r.left,
        top: r.top,
        scale: 1,
        rotation: 0,
        duration: 0.2,
        onComplete: finish,
      });
    }

    function drop() {
      const d = teardown();
      swallowClick();
      if (d.docked && d.docked !== d.from) {
        d.ghost.remove();
        d.card.classList.remove("dragging");
        const first = cardsIn(opts.grids[d.docked]).find((c) => c !== d.card);
        opts.onDrop({
          id: d.id, from: d.from, to: d.docked,
          beforeId: first ? first.dataset.uni : null,
          first: true,
        });
        return;
      }
      const grid = d.card.closest("[data-sortable]");
      const list = cardsIn(grid);
      const at = list.indexOf(d.card);
      const info = {
        id: d.id,
        from: d.from,
        to: kindOfGrid(grid),
        beforeId: list[at + 1] ? list[at + 1].dataset.uni : null,
        afterId: list[at - 1] ? list[at - 1].dataset.uni : null,
      };
      settle(d, () => opts.onDrop(info));
    }

    function cancel() {
      if (!drag) return;
      const d = teardown();
      swallowClick();
      d.ghost.remove();
      d.card.classList.remove("dragging");
      opts.onCancel();
    }

    /* ---------- input ---------- */

    const clearPress = () => {
      if (press) clearTimeout(press.timer);
      press = null;
    };

    Object.values(opts.grids).forEach((grid) => {
      grid.addEventListener("pointerdown", (e) => {
        if (drag || (e.pointerType === "mouse" && e.button !== 0)) return;
        const card = e.target.closest("[data-uni]");
        if (!card || e.target.closest("button")) return;
        clearPress();
        const touch = e.pointerType !== "mouse";
        press = { card, x: e.clientX, y: e.clientY, touch, id: e.pointerId };
        if (touch)
          press.timer = setTimeout(() => {
            const p = press;
            press = null;
            if (p) start(p.card, p.x, p.y, true);
          }, HOLD);
      });
      /* Anchors and images have their own native drag; this replaces it. */
      grid.addEventListener("dragstart", (e) => e.preventDefault());
      grid.addEventListener("contextmenu", (e) => {
        if (drag || (press && press.touch)) e.preventDefault();
      });
      /* Must be non-passive and present before the touch begins, or the
         browser claims the gesture for scrolling. */
      grid.addEventListener("touchmove", (e) => drag && e.preventDefault(), {
        passive: false,
      });
    });

    window.addEventListener("pointermove", (e) => {
      if (drag) return move(e.clientX, e.clientY);
      if (!press || e.pointerId !== press.id) return;
      const far = Math.hypot(e.clientX - press.x, e.clientY - press.y);
      if (far < SLOP) return;
      const p = press;
      clearPress();
      if (!p.touch) start(p.card, e.clientX, e.clientY, false);
    });
    window.addEventListener("pointerup", () => {
      clearPress();
      if (drag) drop();
    });
    window.addEventListener("pointercancel", () => {
      clearPress();
      cancel();
    });
    window.addEventListener("blur", cancel);
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && drag) cancel();
    });
  }

  return { attach };
})();
