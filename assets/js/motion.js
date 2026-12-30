/* ============================================================
   MOTION - the site's shared animation helpers, on top of GSAP.

   Every helper changes state first and animates second, so if GSAP
   did not load, or the visitor prefers reduced motion, the page ends
   up in exactly the same place without the movement.
   ============================================================ */

window.Motion = (() => {
  const g = window.gsap || null;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const on = () =>
    !!g && !reduced.matches && document.visibilityState !== "hidden";

  if (g) g.defaults({ ease: "power2.out", duration: 0.32, overwrite: "auto" });
  if (on()) document.documentElement.classList.add("has-motion");

  const inView = (el, pad = 60) => {
    const r = el.getBoundingClientRect();
    return (
      r.width > 0 &&
      r.bottom > -pad &&
      r.top < window.innerHeight + pad &&
      r.right > -pad &&
      r.left < window.innerWidth + pad
    );
  };

  /* Short staggered arrival. The whole group lands within about half a
     second however many there are. */
  function enter(nodes, { y = 12, delay = 0 } = {}) {
    const els = [...nodes];
    els.forEach((n) => n.classList.add("in"));
    if (!on() || !els.length) return;
    g.fromTo(
      els,
      { opacity: 0, y },
      {
        opacity: 1,
        y: 0,
        delay,
        duration: 0.42,
        stagger: { amount: Math.min(0.26, els.length * 0.035) },
        clearProps: "opacity,transform",
      },
    );
  }

  /* .reveal elements arrive together, in groups, as they come into view. */
  let io = null;
  function reveal(els) {
    if (!els.length) return;
    if (!on() || !("IntersectionObserver" in window)) {
      els.forEach((n) => n.classList.add("in"));
      return;
    }
    io ||= new IntersectionObserver(
      (entries) => {
        const batch = entries.filter((e) => e.isIntersecting).map((e) => e.target);
        if (!batch.length) return;
        batch.forEach((n) => io.unobserve(n));
        enter(batch);
      },
      { rootMargin: "0px 0px 8% 0px" },
    );
    els.forEach((n) => io.observe(n));
  }

  /* First-Last-Invert-Play. Runs `mutate`, then slides whatever is still
     there from its old position and fades in what is new. Elements are
     matched by data-flip, so `mutate` may rebuild the DOM. */
  function flip(root, mutate, { duration = 0.36, max = 90 } = {}) {
    const roots = (Array.isArray(root) ? root : [root]).filter(Boolean);
    const collect = () =>
      roots.flatMap((r) => [...r.querySelectorAll("[data-flip]")]);
    if (!on()) return mutate();

    const before = new Map();
    collect()
      .filter((n) => inView(n))
      .slice(0, max)
      .forEach((n) => before.set(n.dataset.flip, n.getBoundingClientRect()));
    g.killTweensOf(collect());
    const out = mutate();

    const fresh = [];
    collect()
      .filter((n) => inView(n))
      .slice(0, max)
      .forEach((n) => {
        n.classList.add("in");
        const was = before.get(n.dataset.flip);
        if (!was) return void fresh.push(n);
        const now = n.getBoundingClientRect();
        const dx = was.left - now.left;
        const dy = was.top - now.top;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
        g.fromTo(
          n,
          { x: dx, y: dy },
          { x: 0, y: 0, duration, ease: "power3.out", clearProps: "transform" },
        );
      });
    if (fresh.length)
      g.fromTo(
        fresh,
        { opacity: 0, scale: 0.97 },
        {
          opacity: 1,
          scale: 1,
          duration: 0.28,
          stagger: { amount: Math.min(0.12, fresh.length * 0.02) },
          clearProps: "opacity,transform",
        },
      );
    return out;
  }

  /* A tick being made: the box presses in and the mark is drawn. */
  function tick(btn, done) {
    if (!btn || !on()) return;
    g.fromTo(
      btn,
      { scale: 0.8 },
      { scale: 1, duration: 0.24, clearProps: "transform" },
    );
    const path = btn.querySelector("path");
    if (path && done)
      g.fromTo(
        path,
        { strokeDasharray: 18, strokeDashoffset: 18 },
        { strokeDashoffset: 0, duration: 0.26, clearProps: "all" },
      );
  }

  /* Move a number to its new value. Only animates an actual change. */
  function count(el, to, fmt = (n) => String(Math.round(n))) {
    if (!el) return;
    const from = Number(el.dataset.n || 0);
    el.dataset.n = to;
    if (!on() || from === to) {
      el.textContent = fmt(to);
      return;
    }
    const v = { n: from };
    g.to(v, {
      n: to,
      duration: 0.5,
      onUpdate: () => (el.textContent = fmt(v.n)),
      onComplete: () => (el.textContent = fmt(to)),
    });
  }

  /* Bars grow from nothing the first time they are seen. */
  function bars(els) {
    [...els].forEach((n) => (n.style.width = `${n.dataset.pct}%`));
    if (!on()) return;
    const seen = [...els].filter((n) => Number(n.dataset.pct) > 0 && inView(n));
    if (seen.length)
      g.from(seen, {
        width: 0,
        duration: 0.6,
        stagger: { amount: 0.15 },
        ease: "power3.out",
      });
  }

  /* Height open/close for drawers. */
  function drawer(el, open) {
    if (!on()) {
      el.hidden = !open;
      return;
    }
    g.killTweensOf(el);
    if (open) {
      el.hidden = false;
      g.fromTo(
        el,
        { height: 0, opacity: 0, overflow: "hidden" },
        { height: "auto", opacity: 1, duration: 0.3, clearProps: "all" },
      );
    } else {
      g.to(el, {
        height: 0,
        opacity: 0,
        overflow: "hidden",
        duration: 0.22,
        ease: "power2.in",
        onComplete: () => {
          el.hidden = true;
          g.set(el, { clearProps: "all" });
        },
      });
    }
  }

  /* Swap one element's content with a short crossfade. */
  function swap(el, mutate) {
    if (!on()) return mutate();
    g.to(el, {
      opacity: 0,
      y: -6,
      duration: 0.16,
      ease: "power2.in",
      onComplete: () => {
        mutate();
        g.fromTo(
          el,
          { opacity: 0, y: 8 },
          { opacity: 1, y: 0, duration: 0.28, clearProps: "opacity,transform" },
        );
      },
    });
  }

  /* ---------- swipe a phone sheet down to close it ---------- */

  const SHEETS = ".sheet, .ue-modal, .rnd-modal, .filler-modal";
  const CLOSERS = ".sheet-close, .ue-close, .rnd-close, .filler-close";
  const phone = window.matchMedia("(max-width: 640px)");
  let pull = null;

  document.addEventListener(
    "touchstart",
    (e) => {
      if (!phone.matches || e.touches.length > 1) return;
      const sheet = e.target.closest && e.target.closest(SHEETS);
      if (!sheet || e.target.closest("input, select, textarea")) return;
      for (let n = e.target; n && n !== sheet.parentElement; n = n.parentElement)
        if (n.scrollTop > 0) return;
      const t = e.touches[0];
      pull = { sheet, x: t.clientX, y: t.clientY, at: Date.now(), dy: 0, live: false };
    },
    { passive: true },
  );
  document.addEventListener(
    "touchmove",
    (e) => {
      if (!pull) return;
      const t = e.touches[0];
      const dy = t.clientY - pull.y;
      if (!pull.live) {
        if (Math.abs(t.clientX - pull.x) > 10 || dy < -4) return void (pull = null);
        if (dy < 10) return;
        pull.live = true;
        pull.sheet.style.transition = "none";
      }
      if (e.cancelable) e.preventDefault();
      pull.dy = Math.max(0, dy - 10);
      pull.sheet.style.transform = `translateY(${pull.dy}px)`;
    },
    { passive: false },
  );
  const release = () => {
    if (!pull) return;
    const { sheet, dy, at, live } = pull;
    pull = null;
    if (!live) return;
    sheet.style.transition = "";
    const fast = dy / Math.max(1, Date.now() - at) > 0.55;
    const btn = sheet.querySelector(CLOSERS);
    if ((dy > 120 || (fast && dy > 30)) && btn) {
      sheet.style.transform = "translateY(100%)";
      btn.click();
      setTimeout(() => (sheet.style.transform = ""), 450);
    } else sheet.style.transform = "";
  };
  document.addEventListener("touchend", release);
  document.addEventListener("touchcancel", release);

  return { on, gsap: g, inView, enter, reveal, flip, tick, count, bars, drawer, swap };
})();
