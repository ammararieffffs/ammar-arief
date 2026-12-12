/* ==========================================================================
   CONTENT RENDERER
   Loads content/site.json (edited through /admin) and fills the page before
   main.js starts the animations. The HTML keeps static fallback content, so
   if the JSON can't load the page still shows something sensible.

   Markup hooks:
     data-c="path.to.value"   → text content (element hidden when empty)
     data-img="path.to.image" → fills a <figure class="media"> with the image
                                 (or its placeholder label when there's none)
     data-r="name"            → runs renderers[name](element, content)

   Preview: /admin stores a draft in localStorage; any page opened with
   ?preview in the URL renders that draft instead of the published file.
   ========================================================================== */
window.Content = (function () {
  "use strict";

  const params = new URLSearchParams(location.search);
  const isPreview = params.has("preview");

  /* ---------- helpers ---------- */
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? undefined : o[k]), obj);
  const pad = (n) => String(n).padStart(2, "0");
  const ARROW = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5 4h7v7"/></svg>';
  // Only allow web, mail and relative links from content.
  const safeUrl = (u) => {
    u = String(u || "").trim();
    return /^(https?:|mailto:|\/|\.{0,2}\/|#|[a-z0-9][\w.-]*\.html)/i.test(u) && !/^javascript:/i.test(u) ? u : "";
  };

  // <figure class="media"> inner HTML: the photo, or a placeholder label.
  function mediaInner(img, eager) {
    img = img || {};
    if (img.src) {
      return '<img src="' + esc(img.src) + '" alt="' + esc(img.alt) + '"' + (eager ? "" : ' loading="lazy"') + ' decoding="async">';
    }
    return '<span class="media__label">' + esc(img.label || "Image") + "</span>";
  }
  function media(img, o) {
    o = o || {};
    return '<figure class="media" data-gl data-kind="' + (o.kind || 0) + '" data-seed="' + (o.seed || 1) + '" data-tone="' + (o.tone || 0.45) + '"' +
      (o.z ? ' data-z="' + o.z + '"' : "") + (o.attrs ? " " + o.attrs : "") + ">" + mediaInner(img, o.eager) + "</figure>";
  }

  // Where a project links to: its case study, its live site, or the work index.
  function projectHref(p) {
    if (p.caseStudy && p.caseStudy.enabled) return { href: "case.html?p=" + encodeURIComponent(p.slug), external: false };
    if (safeUrl(p.link)) return { href: safeUrl(p.link), external: true };
    return null;
  }
  const linkAttrs = (h) => h ? 'href="' + esc(h.href) + '"' + (h.external ? ' target="_blank" rel="noopener"' : "") : "";
  const featured = (c) => (c.projects || []).filter((p) => p.featured).slice(0, 3);

  /* ---------- region renderers ---------- */
  const renderers = {
    brandText(el, c) {
      el.innerHTML = esc(c.site.headerLine).replace(/ &amp; /, "<br>&amp; ");
    },

    heroName(el, c) {
      const one = String(c.hero.nameLine1 || ""), two = String(c.hero.nameLine2 || "");
      el.setAttribute("aria-label", (one + " " + two).trim());
      el.innerHTML =
        '<span class="line"><span class="split accent">' + esc(one.charAt(0)) + '</span><span class="split">' + esc(one.slice(1)) + "</span></span>" +
        (two ? '<span class="line"><span class="split">' + esc(two) + "</span></span>" : "");
    },

    heroRoles(el, c) {
      el.innerHTML = (c.hero.roles || []).map((r) => '<span class="line"><span>' + esc(r) + "</span></span>").join("");
    },

    tagline(el, c) {
      const lines = c.hero.tagline || [];
      el.setAttribute("aria-label", lines.join(" "));
      el.innerHTML = lines.map((l) => '<span data-scramble style="display:block">' + esc(l) + "</span>").join("");
    },

    stack(el, c) {
      const items = c.hero.stack || [];
      el.innerHTML = items.map((s) => "<li>" + esc(s) + "</li>").join("");
      const counter = el.parentElement.querySelector(".counter");
      if (counter) counter.innerHTML = "<b>01</b>/ " + pad(items.length);
    },

    heroProjects(el, c) {
      const list = featured(c);
      const rows = list.map((p, i) => {
        const h = projectHref(p) || { href: "work.html" };
        return "<li><a " + linkAttrs(h) + '><span class="projects__n">' + pad(i + 1) + '</span><span class="projects__t">' + esc(p.name) +
          '</span><svg class="projects__ico ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5 4h7v7"/></svg><span class="projects__s">' + esc(p.kind) + "</span></a></li>";
      });
      rows.push('<li><a href="work.html"><span class="projects__n">' + pad(list.length + 1) + '</span><span class="projects__t">More projects</span><svg class="projects__ico ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 12 12 4M5 4h7v7"/></svg><span class="projects__s">And experiments</span></a></li>');
      el.innerHTML = rows.join("");
    },

    facts(el, c) {
      el.innerHTML = (c.intro.facts || []).filter((f) => f.value).map((f) =>
        '<div data-reveal><dt class="mono">' + esc(f.label) + "</dt><dd>" + esc(f.value) + "</dd></div>").join("");
    },

    allProjectsLink(el, c) {
      el.innerHTML = "All " + (c.projects || []).length + " projects " + ARROW;
    },

    cards(el, c) {
      const looks = [
        { cls: "card--a", ratio: "16/10", speed: ".3", kind: 1, tone: ".36" },
        { cls: "card--b", ratio: "4/5", speed: ".8", kind: 0, tone: ".5" },
        { cls: "card--c", ratio: "4/3", speed: ".5", kind: 3, tone: ".45" }
      ];
      el.innerHTML = featured(c).map((p, i) => {
        const L = looks[i], h = projectHref(p);
        const tag = h ? "a" : "div";
        return "<" + tag + ' class="card ' + L.cls + '" ' + linkAttrs(h) + (h ? ' data-cursor="View"' : "") + ' data-speed-y="' + L.speed + '">' +
          '<div class="card__media" style="--ratio:' + L.ratio + '">' + media(p.cover, { kind: L.kind, seed: 6 + i * 2.7, tone: L.tone, attrs: "data-media-reveal" }) + "</div>" +
          '<div class="card__meta"><span class="card__n mono">' + pad(i + 1) + '</span><h3 class="card__name display">' + esc(p.name) + "</h3>" +
          (h ? ARROW.replace('class="ico"', 'class="card__ico ico"') : "") +
          '<span class="card__kind mono">' + esc([p.kind, p.role].filter(Boolean).join(" · ")) + "</span></div></" + tag + ">";
      }).join("");
    },

    marquee(el, c) {
      el.innerHTML = (c.marquee || []).map((m, i) =>
        '<span class="marquee__item display' + (i % 2 ? " marquee__item--outline" : "") + '">' + esc(m) + '</span><span class="marquee__dot"></span>').join("");
    },

    experience(el, c) {
      el.innerHTML = (c.experience || []).map((x, i) =>
        '<li class="row" data-reveal><span class="mono">' + pad(i + 1) + "</span><div>" +
        '<h3 class="row__title display">' + esc(x.title) + "</h3>" +
        ((x.chips || []).length ? '<ul class="row__chips mono">' + x.chips.map((ch) => "<li>" + esc(ch) + "</li>").join("") + "</ul>" : "") +
        '</div><span class="mono muted">' + [x.subtitle, el.dataset.detail === "full" ? x.detail : ""].filter(Boolean).map(esc).join("<br>") + "</span>" +
        '<span class="mono">' + esc(x.dates) + "</span></li>").join("");
    },

    contactMail(el, c) {
      const mail = String(c.contact.email || "").trim();
      el.innerHTML = esc(c.contact.availability) + (mail ? '<br><a class="link" href="mailto:' + esc(mail) + '">' + esc(mail) + "</a>" : "");
    },

    contactLinks(el, c) {
      const links = (c.contact.links || []).filter((l) => l.label && safeUrl(l.url));
      el.innerHTML = links.map((l) =>
        "<li><span>" + esc(l.label) + '</span><a class="link" href="' + esc(safeUrl(l.url)) + '" target="_blank" rel="noopener">' + esc(l.url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")) + "</a></li>").join("") +
        '<li><span>Local time</span><span data-clock>--:-- MYT</span></li>';
    },

    workList(el, c) {
      const kinds = [2, 0, 3, 1];
      el.innerHTML = (c.projects || []).map((p, i) => {
        const h = projectHref(p), tag = h ? "a" : "div";
        return "<li><" + tag + ' class="work-row" ' + linkAttrs(h) + (h ? ' data-cursor="Open"' : "") + ' data-reveal data-preview-kind="' + kinds[i % 4] + '" data-preview-seed="' + (3 + i * 3.1) + '" data-preview-label="' + esc(p.cover && p.cover.label || p.name) + '"' +
          (p.cover && p.cover.src ? ' data-preview-src="' + esc(p.cover.src) + '"' : "") + ">" +
          '<span class="mono green">' + pad(i + 1) + '</span><h2 class="work-row__name display">' + esc(p.name) + "</h2>" +
          '<span class="mono muted">' + esc(p.kind) + "</span>" +
          '<span class="mono">' + esc(p.role) + (p.stack ? '<br><span class="muted">' + esc(p.stack) + "</span>" : "") + "</span>" +
          (h ? ARROW : "<span></span>") + "</" + tag + "></li>";
      }).join("");
    },

    toolkit(el, c) {
      const tiers = c.about.toolkit || [];
      el.innerHTML = tiers.map((t, i) =>
        "<div" + (i === tiers.length - 1 && tiers.length > 3 ? ' class="also"' : "") + ' data-reveal><h3 class="mono">' + esc(t.tier) + "</h3><ul>" +
        (t.items || []).map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul></div>").join("");
    },

    outsideText(el, c) {
      el.innerHTML = (c.about.outside.paragraphs || []).filter(Boolean).map((p) => "<p data-reveal>" + esc(p) + "</p>").join("") +
        (featured(c)[0] && projectHref(featured(c)[0]) ? '<p data-reveal><a class="mono link" ' + linkAttrs(projectHref(featured(c)[0])) + ">Related · " + esc(featured(c)[0].name) + " " + ARROW + "</a></p>" : "");
    },

    // Case study page: everything comes from the project picked by ?p=slug
    caseStudy(el, c) {
      const list = (c.projects || []).filter((p) => p.caseStudy && p.caseStudy.enabled);
      const slug = params.get("p");
      const p = list.find((x) => x.slug === slug) || list[0];
      if (!p) { el.innerHTML = '<section class="case-hero"><h1 class="display">Not found</h1><p class="mono"><a class="link" href="work.html">Back to all work</a></p></section>'; return; }
      const cs = p.caseStudy, idx = c.projects.indexOf(p);
      document.title = p.name + " · " + c.site.name;
      const facts = [["Kind", p.kind], ["My role", p.role], ["Stack", p.stack], ["Year", p.year]].filter((f) => f[1]);
      const live = safeUrl(p.link);
      const next = list[(list.indexOf(p) + 1) % list.length];
      const gallery = (cs.gallery || []).filter((g) => g.src || g.label);
      el.innerHTML =
        '<section class="case-hero"><p class="mono green" data-intro>Case study · ' + pad(idx + 1) + " / " + pad(c.projects.length) + "</p>" +
        '<h1 class="display"><span class="line"><span data-intro-chars>' + esc(p.name) + "</span></span></h1>" +
        '<div class="case-hero__sub">' + (p.subtitle ? "<p data-intro>" + esc(p.subtitle) + "</p>" : "<span></span>") +
        (live ? '<a class="mono link" data-intro href="' + esc(live) + '" target="_blank" rel="noopener">Live site ' + ARROW + "</a>" : "") + "</div></section>" +
        (facts.length ? '<dl class="facts mono">' + facts.map((f) => "<div data-intro><dt>" + f[0] + "</dt><dd>" + esc(f[1]) + "</dd></div>").join("") + "</dl>" : "") +
        '<section class="expand" data-expand aria-label="' + esc(p.name) + '"><div class="expand__media">' + media(p.cover, { kind: 2, seed: 2.1, tone: 0.34, attrs: "data-intro-media" }) + "</div></section>" +
        (cs.sections || []).filter((s) => s.title || s.body).map((s, i, arr) =>
          '<section class="case-body"' + (i === arr.length - 1 ? ' style="padding-bottom: var(--section)"' : "") + '><h2 class="display" data-split>' + esc(s.title) + '</h2><div class="text" data-reveal>' +
          String(s.body || "").split(/\n{2,}/).map((para) => "<p>" + esc(para) + "</p>").join("") +
          (i === 1 && (cs.palette || []).length ? '<div class="swatches">' + cs.palette.map((hex) => '<span style="background:' + esc(hex) + ";color:" + (isDark(hex) ? "#E8E1D3" : "#151613") + '">' + esc(hex) + "</span>").join("") + "</div>" : "") +
          "</div></section>").join("") +
        (gallery.length ? '<section class="hscroll" data-hscroll aria-label="' + esc(p.name) + ' screens"><div class="hscroll__track">' +
          gallery.map((g, i) => '<div class="hscroll__item' + (i % 2 ? " hscroll__item--tall" : "") + '">' + media(g, { kind: [1, 0, 2, 3][i % 4], seed: 21 + i, tone: 0.4 }) + "</div>").join("") + "</div></section>" : "") +
        (next && next !== p
          ? '<a class="next" href="case.html?p=' + encodeURIComponent(next.slug) + '" data-cursor="Next"><span class="mono muted">Next case study</span><span class="next__title display" style="display:block">' + esc(next.name) + "</span></a>"
          : '<a class="next" href="work.html" data-cursor="Back"><span class="mono muted">Back to</span><span class="next__title display" style="display:block">All work</span></a>');
    }
  };

  function isDark(hex) {
    const m = String(hex).replace("#", "").match(/^([0-9a-f]{6})$/i);
    if (!m) return false;
    const n = parseInt(m[1], 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (r * 299 + g * 587 + b * 114) / 1000 < 140;
  }

  /* ---------- apply ---------- */
  function apply(c) {
    document.querySelectorAll("[data-c]").forEach((el) => {
      const v = get(c, el.dataset.c);
      el.textContent = v == null ? "" : v;
      el.hidden = v == null || v === "";
    });
    document.querySelectorAll("[data-img]").forEach((el) => { el.innerHTML = mediaInner(get(c, el.dataset.img), el.hasAttribute("data-eager")); });
    document.querySelectorAll("[data-r]").forEach((el) => {
      const fn = renderers[el.dataset.r];
      if (!fn) return;
      try { fn(el, c); } catch (e) { console.error("Content: region '" + el.dataset.r + "' failed", e); }
    });
    const desc = document.querySelector('meta[name="description"]');
    if (desc && c.site && c.site.description && document.body.dataset.page === "home") desc.setAttribute("content", c.site.description);
    if (isPreview) {
      const tag = document.createElement("div");
      tag.className = "preview-tag mono";
      tag.textContent = "Preview · not published";
      document.body.appendChild(tag);
      // keep preview mode when navigating between pages
      document.querySelectorAll('a[href$=".html"], a[href*=".html?"]').forEach((a) => {
        const u = new URL(a.getAttribute("href"), location.href);
        if (u.origin === location.origin) { u.searchParams.set("preview", ""); a.setAttribute("href", u.pathname.split("/").pop() + u.search + u.hash); }
      });
    }
  }

  async function load() {
    if (isPreview) {
      try { const d = localStorage.getItem("aa-cms-preview"); if (d) return JSON.parse(d); } catch (e) { /* fall through */ }
    }
    const res = await fetch("content/site.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("content/site.json: " + res.status);
    return res.json();
  }

  const ready = load().then(apply).catch((e) => {
    // Static HTML stays as the fallback (e.g. opened from file:// or offline).
    console.warn("Content: using the page's built-in fallback.", e.message);
  });

  return { ready, renderers, media, esc };
})();
