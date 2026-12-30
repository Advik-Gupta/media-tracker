/* ============================================================
   JOURNAL - your own rating and note for a title, plus the date you
   ticked it. Keyed by the same ref as the tick, so it follows the film
   into every universe, list and page it appears on.
   ============================================================ */

window.Journal = (() => {
  const esc = (s) =>
    String(s == null ? "" : s).replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
  const STAR =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.2-4.1 5.8-.8z"/></svg>';
  const WORDS = ["", "Didn't like it", "It was fine", "Good", "Very good", "A favourite"];

  const stars = (ref) => Store.verdict(...ref).stars || 0;

  function seenLine(ref) {
    const at = Store.has(...ref) ? Store.seenAt(...ref) : 0;
    return at
      ? `Watched ${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}`
      : "";
  }

  function block(ref) {
    const v = Store.verdict(...ref);
    const n = v.stars || 0;
    return `
      <section class="verdict" aria-label="Your rating and note">
        <div class="verdict-top">
          <div class="stars" role="group" aria-label="Your rating">
            ${[1, 2, 3, 4, 5]
              .map(
                (i) =>
                  `<button type="button" data-star="${i}" class="${i <= n ? "on" : ""}" aria-pressed="${i === n}" aria-label="${i} of 5, ${WORDS[i].toLowerCase()}">${STAR}</button>`,
              )
              .join("")}
          </div>
          <span class="verdict-word">${n ? WORDS[n] : "Rate it"}</span>
          <span class="verdict-date">${seenLine(ref)}</span>
        </div>
        <textarea rows="1" maxlength="600" placeholder="Add a note to yourself" aria-label="Your note">${esc(v.note || "")}</textarea>
      </section>`;
  }

  /* Wire up a rendered block. `changed` runs after a new rating or note. */
  function bind(root, ref, changed) {
    const box = root.querySelector(".verdict");
    if (!box) return;
    const btns = [...box.querySelectorAll("[data-star]")];
    const word = box.querySelector(".verdict-word");

    box.querySelector(".stars").addEventListener("click", (e) => {
      const b = e.target.closest("[data-star]");
      if (!b) return;
      const n = Number(b.dataset.star);
      const next = stars(ref) === n ? 0 : n;
      Store.setVerdict(...ref, { stars: next });
      btns.forEach((x, i) => {
        x.classList.toggle("on", i < next);
        x.setAttribute("aria-pressed", String(i + 1 === next));
      });
      word.textContent = next ? WORDS[next] : "Rate it";
      if (next && Motion.on())
        Motion.gsap.fromTo(
          btns.slice(0, next),
          { scale: 0.7 },
          { scale: 1, duration: 0.22, stagger: 0.03, clearProps: "transform" },
        );
      if (changed) changed();
    });

    const area = box.querySelector("textarea");
    const fit = () => {
      area.style.height = "auto";
      area.style.height = `${area.scrollHeight + 2}px`;
    };
    requestAnimationFrame(fit);
    area.addEventListener("input", fit);
    area.addEventListener("change", () => {
      Store.setVerdict(...ref, { note: area.value.trim() });
      if (changed) changed();
    });
  }

  /* Small inline mark for cards and rows. */
  const mark = (ref) => {
    const n = stars(ref);
    return n ? `<span class="my-stars" aria-label="You rated it ${n} of 5">${STAR}${n}</span>` : "";
  };

  return { block, bind, mark, stars, WORDS, STAR };
})();
