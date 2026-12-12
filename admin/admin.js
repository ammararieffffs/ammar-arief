/* ==========================================================================
   AMMAR ARIEF · CMS (vanilla JavaScript, no build step)

   How it works
   1. You connect a GitHub repo with a fine-grained token (Contents: read/write).
   2. The CMS reads content/site.json from that repo.
   3. The forms below are generated from SCHEMA and edit that JSON in memory.
   4. Images are resized in the browser and queued.
   5. Publish writes site.json + new images to GitHub as ONE commit
      (Git Data API). Vercel sees the commit and redeploys the site.

   Drafts autosave to this browser, so a closed tab doesn't lose work.
   ========================================================================== */
(function () {
  "use strict";

  const API = "https://api.github.com";
  const CONTENT_PATH = "content/site.json";
  const SITE_BASE = "../";                 // the site lives one folder up from /admin
  const MAX_IMAGE_SIDE = 2400;             // px, longest side after resizing
  const KEYS = { cfg: "aa-cms-config", token: "aa-cms-token", draft: "aa-cms-draft", preview: "aa-cms-preview" };

  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, attrs, ...kids) => {
    const n = document.createElement(tag);
    for (const k in attrs || {}) {
      const v = attrs[k];
      if (v == null || v === false) continue;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    }
    kids.flat().forEach((c) => c != null && n.append(c));
    return n;
  };
  const store = {
    get(k, session) { try { return (session ? sessionStorage : localStorage).getItem(k); } catch (e) { return null; } },
    set(k, v, session) { try { (session ? sessionStorage : localStorage).setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) {} }
  };
  // replaceChildren() would print "null" for empty slots, so drop them first
  const clean = (list) => list.filter((x) => x != null && x !== false);
  let uid = 0;
  const nextId = (p) => (p || "f") + "-" + (++uid);

  /* ------------------------------------------------------------------------
     STATE
     ---------------------------------------------------------------------- */
  const state = {
    cfg: null,            // { owner, repo, branch, token }
    local: false,         // editing without GitHub
    content: null,        // the JSON being edited
    loadedSha: null,      // blob sha of site.json when loaded (conflict check)
    pending: {},          // repo path -> { dataUrl, base64 } for new images
    shown: {},            // repo path -> data URL for images published this session (thumbnails until Vercel deploys)
    dirty: false,
    section: "site",
    errors: []
  };

  /* ------------------------------------------------------------------------
     UTF-8 SAFE BASE64
     ---------------------------------------------------------------------- */
  function toBase64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(bin);
  }
  function fromBase64(b64) {
    const bin = atob(b64.replace(/\s/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  /* ------------------------------------------------------------------------
     GITHUB
     ---------------------------------------------------------------------- */
  function ghMessage(status, msg) {
    if (status === 401) return "GitHub rejected the token. Check it hasn't expired, then sign in again.";
    if (status === 403) return "The token can't write to this repo. Give it Contents: Read and write for this repository." + (msg && /rate limit/i.test(msg) ? " (GitHub rate limit reached, try again in a few minutes.)" : "");
    if (status === 404) return "Not found. Check the username, repository and branch, and that the token has access to this repo.";
    if (status === 409 || status === 422) return "GitHub refused the update (" + (msg || "conflict") + "). Reload the CMS and try again.";
    return "GitHub error " + status + (msg ? ": " + msg : "") + ".";
  }
  async function gh(path, opts = {}) {
    let res;
    try {
      res = await fetch(API + path, {
        method: opts.method || "GET",
        headers: Object.assign({
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          Authorization: "Bearer " + state.cfg.token
        }, opts.body ? { "Content-Type": "application/json" } : {}),
        body: opts.body ? JSON.stringify(opts.body) : undefined,
        cache: "no-store"
      });
    } catch (e) {
      throw new Error("Couldn't reach GitHub. Check your connection and try again.");
    }
    if (!res.ok) {
      let msg = "";
      try { msg = (await res.json()).message; } catch (e) {}
      const err = new Error(ghMessage(res.status, msg));
      err.status = res.status;
      throw err;
    }
    return res.status === 204 ? null : res.json();
  }
  const repoPath = () => "/repos/" + encodeURIComponent(state.cfg.owner) + "/" + encodeURIComponent(state.cfg.repo);

  async function fetchRemoteContent() {
    const file = await gh(repoPath() + "/contents/" + CONTENT_PATH + "?ref=" + encodeURIComponent(state.cfg.branch));
    return { json: JSON.parse(fromBase64(file.content)), sha: file.sha };
  }

  /* ------------------------------------------------------------------------
     SCHEMA: what the forms edit
     Field types: text, email, url, textarea, check, strings, paragraphs,
     colors, image, group, array. `key: "."` binds an array item itself.
     ---------------------------------------------------------------------- */
  const IMG_HELP = "JPG, PNG or WebP. Resized to 2400px and graded green on the site automatically.";
  const SCHEMA = [
    { id: "site", title: "Site & contact", page: "index.html", intro: "Your name, location and how people reach you. Shown on every page.", fields: [
      { type: "group", key: "site", label: "Site", fields: [
        { type: "row", fields: [
          { type: "text", key: "name", label: "Your name", required: true },
          { type: "text", key: "location", label: "Location", required: true }
        ] },
        { type: "text", key: "headerLine", label: "Header line", help: "Next to the AA logo, e.g. “Front-end developer & creative”." },
        { type: "textarea", key: "description", label: "Search description", help: "Shown in Google results for the home page.", max: 160 }
      ] },
      { type: "group", key: "contact", label: "Contact", fields: [
        { type: "text", key: "availability", label: "Availability line", help: "Shown above your email in the footer." },
        { type: "email", key: "email", label: "Email", help: "Leave empty to hide." },
        { type: "array", key: "links", label: "Links", item: "link", title: (x) => x.label || "New link", blank: () => ({ label: "", url: "" }), fields: [
          { type: "row", fields: [
            { type: "text", key: "label", label: "Label", required: true },
            { type: "url", key: "url", label: "URL", help: "Links without a URL are hidden." }
          ] }
        ] }
      ] }
    ] },

    { id: "hero", title: "Home hero", page: "index.html", intro: "The first screen of the home page.", fields: [
      { type: "group", key: "hero", label: "Name", fields: [
        { type: "row", fields: [
          { type: "text", key: "nameLine1", label: "First line", required: true, help: "Its first letter is the green one." },
          { type: "text", key: "nameLine2", label: "Second line" }
        ] },
        { type: "strings", key: "roles", label: "Roles", item: "role", help: "The mono lines under your name." },
        { type: "strings", key: "tagline", label: "Tagline lines", item: "line", help: "Top of the collage. One short line each." },
        { type: "strings", key: "stack", label: "Stack list", item: "item", help: "The cycling list under the collage." }
      ] },
      { type: "group", key: "hero", label: "Collage images", fields: [
        { type: "image", key: "images.portrait", label: "Portrait (large, centre)", help: "Portrait orientation, about 4:5." },
        { type: "image", key: "images.detail", label: "Top right (tall)", help: "Dark detail shot, e.g. the SRV250." },
        { type: "image", key: "images.streak", label: "Bottom left", help: "Motion or light, e.g. a night ride." },
        { type: "image", key: "images.texture", label: "Bottom right (small)", help: "A texture or detail." }
      ] }
    ] },

    { id: "intro", title: "Home sections", page: "index.html", intro: "The “In short” paragraph, facts and the tools marquee.", fields: [
      { type: "group", key: "intro", label: "In short", fields: [
        { type: "textarea", key: "text", label: "Paragraph", required: true },
        { type: "array", key: "facts", label: "Facts", item: "fact", title: (x) => x.label || "New fact", blank: () => ({ label: "", value: "" }), fields: [
          { type: "row", fields: [
            { type: "text", key: "label", label: "Label" },
            { type: "text", key: "value", label: "Value", help: "Empty facts are hidden." }
          ] }
        ] }
      ] },
      { type: "group", key: null, label: "Marquee", fields: [
        { type: "strings", key: "marquee", label: "Tools in the scrolling band", item: "tool" }
      ] }
    ] },

    { id: "projects", title: "Projects", page: "work.html", intro: "All projects, in the order shown on the Work page. The first three marked Featured appear on the home page.", fields: [
      { type: "array", key: "projects", label: "Projects", item: "project", big: true,
        title: (x) => x.name || "New project",
        tags: (x) => [x.featured && "Featured", x.caseStudy && x.caseStudy.enabled && "Case study"].filter(Boolean),
        blank: () => ({ slug: "", name: "", subtitle: "", kind: "", role: "", stack: "", year: "", link: "", featured: false,
          cover: { src: "", alt: "", label: "Screenshot" },
          caseStudy: { enabled: false, sections: [{ title: "What it is", body: "" }, { title: "Decisions", body: "" }, { title: "Build", body: "" }], palette: [], gallery: [] } }),
        fields: [
          { type: "row", fields: [
            { type: "text", key: "name", label: "Name", required: true },
            { type: "text", key: "slug", label: "URL slug", required: true, pattern: /^[a-z0-9]+(-[a-z0-9]+)*$/, patternMsg: "Use lowercase letters, numbers and hyphens, e.g. my-project.", help: "case.html?p=slug", slugFrom: "name" }
          ] },
          { type: "row", fields: [
            { type: "text", key: "kind", label: "Kind", help: "e.g. Personal project, School website." },
            { type: "text", key: "year", label: "Year" }
          ] },
          { type: "text", key: "subtitle", label: "Subtitle", help: "Shown under the title on the case study." },
          { type: "text", key: "role", label: "My role", help: "Be specific: what you designed, built or contributed." },
          { type: "row", fields: [
            { type: "text", key: "stack", label: "Stack", help: "e.g. HTML · CSS · GSAP" },
            { type: "url", key: "link", label: "Live site URL" }
          ] },
          { type: "check", key: "featured", label: "Featured on the home page", help: "Only the first three featured projects are shown." },
          { type: "image", key: "cover", label: "Cover image", help: "Used on cards, the Work preview and the case study." },
          { type: "group", key: "caseStudy", label: "Case study page", fields: [
            { type: "check", key: "enabled", label: "This project has a case study page" },
            { type: "array", key: "sections", label: "Sections", item: "section", title: (x) => x.title || "New section", blank: () => ({ title: "", body: "" }), fields: [
              { type: "text", key: "title", label: "Heading" },
              { type: "textarea", key: "body", label: "Text", help: "Leave a blank line between paragraphs." }
            ] },
            { type: "colors", key: "palette", label: "Palette", item: "colour", help: "Hex colours, e.g. #153D2D. Shown in the second section." },
            { type: "array", key: "gallery", label: "Gallery", item: "image", title: (x) => x.label || x.alt || "Image", blank: () => ({ src: "", alt: "", label: "" }), fields: [
              { type: "image", key: ".", label: "Image" }
            ] }
          ] }
        ] }
    ] },

    { id: "about", title: "About", page: "about.html", intro: "Your About page.", fields: [
      { type: "group", key: "about", label: "Intro", fields: [
        { type: "textarea", key: "lead", label: "Lead paragraph", required: true },
        { type: "image", key: "portrait", label: "Portrait", help: "Portrait orientation, about 4:5." },
        { type: "textarea", key: "background", label: "Background paragraph" }
      ] },
      { type: "group", key: "about", label: "Toolkit", fields: [
        { type: "array", key: "toolkit", label: "Tiers", item: "tier", title: (x) => x.tier || "New tier", blank: () => ({ tier: "", items: [] }), fields: [
          { type: "text", key: "tier", label: "Tier name", help: "e.g. Daily, Comfortable, Exploring." },
          { type: "strings", key: "items", label: "Tools", item: "tool" }
        ] }
      ] },
      { type: "group", key: "about.outside", label: "Outside the editor", fields: [
        { type: "text", key: "title", label: "Heading" },
        { type: "paragraphs", key: "paragraphs", label: "Paragraphs", item: "paragraph" },
        { type: "image", key: "image", label: "Image" }
      ] }
    ] },

    { id: "experience", title: "Experience", page: "about.html", intro: "Work and study rows, shown on Home and About.", fields: [
      { type: "array", key: "experience", label: "Rows", item: "row", title: (x) => x.title || "New row", blank: () => ({ title: "", subtitle: "", detail: "", dates: "", chips: [] }), fields: [
        { type: "text", key: "title", label: "Title", required: true, help: "Company or qualification." },
        { type: "row", fields: [
          { type: "text", key: "subtitle", label: "Subtitle", help: "Role or institution." },
          { type: "text", key: "dates", label: "Dates", help: "e.g. Mar 2025 – Jun 2025" }
        ] },
        { type: "textarea", key: "detail", label: "Detail", help: "Shown on the About page only." },
        { type: "strings", key: "chips", label: "Tags", item: "tag", help: "e.g. projects you contributed to." }
      ] }
    ] }
  ];

  /* ------------------------------------------------------------------------
     PATH HELPERS
     ---------------------------------------------------------------------- */
  function resolve(obj, key, create) {
    if (key == null || key === ".") return obj;
    const parts = key.split(".");
    let o = obj;
    for (let i = 0; i < parts.length; i++) {
      if (o[parts[i]] == null) { if (!create) return undefined; o[parts[i]] = i === parts.length - 1 ? undefined : {}; }
      if (i < parts.length - 1) o = o[parts[i]];
    }
    return { parent: o, prop: parts[parts.length - 1] };
  }
  function getVal(obj, key) { if (key === ".") return obj; const r = resolve(obj, key, false); return r ? r.parent[r.prop] : undefined; }
  function setVal(obj, key, v) { const r = resolve(obj, key, true); r.parent[r.prop] = v; }
  function ensure(obj, key, fallback) { let v = getVal(obj, key); if (v == null) { v = fallback(); setVal(obj, key, v); } return v; }

  /* ------------------------------------------------------------------------
     FORM BUILDER
     ---------------------------------------------------------------------- */
  function changed() {
    state.dirty = true;
    updateStatus();
    saveDraftSoon();
  }

  function fieldWrap(id, f, control, extra) {
    const err = el("p", { class: "field__error", id: id + "-err", hidden: true });
    const help = f.help ? el("p", { class: "field__help", id: id + "-help", text: f.help }) : null;
    const describedBy = [help && id + "-help", id + "-err"].filter(Boolean).join(" ");
    control.setAttribute("aria-describedby", describedBy);
    return el("div", { class: "field", "data-field": id },
      el("label", { for: id, text: f.label + (f.required ? " *" : "") }), control, help, extra, err);
  }

  function validateField(f, value) {
    const v = String(value == null ? "" : value).trim();
    if (f.required && !v) return f.label + " is required.";
    if (!v) return "";
    if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "Enter an email like name@example.com.";
    if (f.type === "url" && !/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(v)) return "Enter a full web address starting with https://";
    if (f.pattern && !f.pattern.test(v)) return f.patternMsg;
    if (f.max && v.length > f.max) return "Keep it under " + f.max + " characters (" + v.length + " now).";
    return "";
  }
  function showError(wrap, msg) {
    const p = wrap.querySelector(".field__error");
    wrap.classList.toggle("is-invalid", !!msg);
    p.textContent = msg; p.hidden = !msg;
    const input = wrap.querySelector("input, textarea");
    if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
  }

  function renderFields(fields, obj, ctx) { return fields.map((f) => renderField(f, obj, ctx)); }

  function renderField(f, obj, ctx) {
    switch (f.type) {
      case "row": return el("div", { class: "row2" }, renderFields(f.fields, obj, ctx));
      case "group": {
        const target = f.key ? ensure(obj, f.key, () => ({})) : obj;
        return el("section", { class: "group", "aria-label": f.label }, el("h2", { text: f.label }), renderFields(f.fields, target, ctx));
      }
      case "text": case "email": case "url": case "textarea": return renderInput(f, obj, ctx);
      case "check": {
        const id = nextId("chk");
        const input = el("input", { type: "checkbox", id });
        input.checked = !!getVal(obj, f.key);
        input.addEventListener("change", () => { setVal(obj, f.key, input.checked); changed(); if (ctx && ctx.refreshTitle) ctx.refreshTitle(); });
        return el("div", { class: "field" }, el("label", { class: "check", for: id }, input, f.label), f.help ? el("p", { class: "field__help", text: f.help }) : null);
      }
      case "strings": case "paragraphs": case "colors": return renderStrings(f, obj);
      case "image": return renderImage(f, obj);
      case "array": return renderArray(f, obj);
    }
    return el("p", { text: "Unknown field " + f.type });
  }

  function renderInput(f, obj, ctx) {
    const id = nextId("in");
    const isArea = f.type === "textarea";
    const input = el(isArea ? "textarea" : "input", {
      id, name: f.key, required: f.required,
      type: isArea ? null : (f.type === "text" ? "text" : f.type),
      spellcheck: f.type === "text" || isArea ? "true" : "false",
      autocomplete: "off",
      rows: isArea ? 4 : null
    });
    input.value = getVal(obj, f.key) || "";
    const count = f.max ? el("p", { class: "field__count", "aria-hidden": "true" }) : null;
    const updateCount = () => { if (count) count.textContent = input.value.length + " / " + f.max; };
    updateCount();
    const wrap = fieldWrap(id, f, input, count);
    wrap._validate = () => { const m = validateField(f, input.value); showError(wrap, m); return m ? { msg: m, id } : null; };
    input.addEventListener("input", () => {
      setVal(obj, f.key, input.value);
      updateCount();
      if (wrap.classList.contains("is-invalid")) wrap._validate();   // clear errors as soon as they're fixed
      changed();
      if (ctx && ctx.refreshTitle) ctx.refreshTitle();
    });
    input.addEventListener("blur", () => {
      // generate a slug from the name the first time
      if (f.slugFrom && !input.value.trim()) {
        const src = String(obj[f.slugFrom] || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (src) { input.value = src; setVal(obj, f.key, src); changed(); }
      }
      wrap._validate();
    });
    return wrap;
  }

  // simple lists of strings (one input per row)
  function renderStrings(f, obj) {
    const arr = ensure(obj, f.key, () => []);
    const box = el("div", { class: "list" });
    const legendId = nextId("lg");
    function draw(focusIndex) {
      box.replaceChildren(...clean([
        el("div", { class: "list__head" }, el("span", { class: "field__label", id: legendId, text: f.label }),
          el("button", { class: "btn btn--small", type: "button", onclick: () => { arr.push(f.type === "colors" ? "#" : ""); changed(); draw(arr.length - 1); } }, "+ Add " + f.item)),
        f.help ? el("p", { class: "field__help", text: f.help }) : null,
        arr.length ? null : el("p", { class: "list__empty", text: "No " + f.item + "s yet." }),
        ...arr.map((v, i) => {
          const id = nextId("s");
          const input = el(f.type === "paragraphs" ? "textarea" : "input", { id, "aria-label": f.label + " " + (i + 1), rows: f.type === "paragraphs" ? 3 : null, spellcheck: f.type === "colors" ? "false" : "true" });
          input.value = v;
          const sw = f.type === "colors" ? el("span", { class: "swatch", "aria-hidden": "true" }) : null;
          const paint = () => { if (sw) sw.style.background = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(input.value) ? input.value : "transparent"; };
          paint();
          input.addEventListener("input", () => { arr[i] = input.value; paint(); changed(); });
          return el("div", { class: "strings__row field" }, sw, input, ...moveButtons(arr, i, f.item, draw));
        })
      ]));
      if (focusIndex != null) { const inputs = box.querySelectorAll("input, textarea"); if (inputs[focusIndex]) inputs[focusIndex].focus(); }
    }
    draw();
    return el("div", { class: "field", role: "group", "aria-labelledby": legendId }, box);
  }

  function moveButtons(arr, i, noun, redraw, opts) {
    opts = opts || {};
    return [
      el("button", { class: "icon-btn", type: "button", "aria-label": "Move " + noun + " " + (i + 1) + " up", disabled: i === 0, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; changed(); redraw(i - 1); } }, "↑"),
      el("button", { class: "icon-btn", type: "button", "aria-label": "Move " + noun + " " + (i + 1) + " down", disabled: i === arr.length - 1, onclick: () => { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; changed(); redraw(i + 1); } }, "↓"),
      el("button", { class: "icon-btn icon-btn--danger", type: "button", "aria-label": "Remove " + noun + " " + (i + 1), onclick: async () => {
        if (opts.confirm && !(await confirmDialog({ title: "Remove " + opts.confirm(arr[i]) + "?", text: "It disappears from the site when you publish. You can't undo this after publishing.", ok: "Remove" }))) return;
        arr.splice(i, 1); changed(); redraw(Math.min(i, arr.length - 1));
      } }, "✕")
    ];
  }

  // arrays of objects (projects, links, experience…)
  function renderArray(f, obj) {
    const arr = ensure(obj, f.key, () => []);
    const box = el("div", { class: "list" });
    const open = new Set();
    const legendId = nextId("lg");
    function draw(focusIndex) {
      box.replaceChildren(...clean([
        el("div", { class: "list__head" }, el("span", { class: f.big ? "group__title" : "field__label", id: legendId, text: f.label + " (" + arr.length + ")" }),
          el("button", { class: "btn btn--small" + (f.big ? " btn--primary" : ""), type: "button", onclick: () => {
            arr.push(f.blank()); open.add(arr[arr.length - 1]); changed(); draw(arr.length - 1);
          } }, "+ Add " + f.item)),
        arr.length ? null : el("p", { class: "list__empty", text: "No " + f.item + "s yet." }),
        ...arr.map((item, i) => {
          const bodyId = nextId("ib");
          const isOpen = open.has(item);
          const titleSpan = el("span", { text: f.title(item) });
          const tags = el("span", { class: "item__tags" });
          const paintTags = () => { tags.replaceChildren(...(f.tags ? f.tags(item) : []).map((t) => el("span", { class: "item__tag", text: t }))); };
          paintTags();
          const toggle = el("button", { class: "item__toggle", type: "button", "aria-expanded": isOpen ? "true" : "false", "aria-controls": bodyId, onclick: () => {
            open.has(item) ? open.delete(item) : open.add(item);
            const nowOpen = open.has(item);
            card.classList.toggle("is-open", nowOpen);
            toggle.setAttribute("aria-expanded", nowOpen ? "true" : "false");
          } }, el("span", { class: "item__chev", "aria-hidden": "true", text: "▶" }), el("span", { class: "item__n", text: String(i + 1).padStart(2, "0") }), titleSpan);
          const ctx = { refreshTitle: () => { titleSpan.textContent = f.title(item); paintTags(); } };
          const card = el("div", { class: "item" + (isOpen ? " is-open" : ""), "data-list": f.key, "data-index": i },
            el("div", { class: "item__bar" }, toggle, tags, ...moveButtons(arr, i, f.item, draw, { confirm: (x) => "“" + f.title(x) + "”" })),
            el("div", { class: "item__body", id: bodyId }, renderFields(f.fields, item, ctx)));
          return card;
        })
      ]));
      if (focusIndex != null && focusIndex >= 0) { const t = box.querySelectorAll(".item__toggle")[focusIndex]; if (t) t.focus(); }
    }
    draw();
    return el("div", { role: "group", "aria-labelledby": legendId }, box);
  }

  /* ------------------------------------------------------------------------
     IMAGES: resize in the browser, queue for the next publish
     ---------------------------------------------------------------------- */
  function imageUrl(src) {
    if (!src) return "";
    if (state.pending[src]) return state.pending[src].dataUrl;
    if (state.shown[src]) return state.shown[src];
    if (/^(https?:|data:)/.test(src)) return src;
    return SITE_BASE + src.replace(/^\//, "");
  }

  async function processImage(file) {
    if (!/^image\/(jpeg|png|webp|avif)$/.test(file.type)) throw new Error("Use a JPG, PNG, WebP or AVIF image.");
    if (file.size > 30 * 1024 * 1024) throw new Error("That image is over 30 MB. Export a smaller version first.");
    const bmp = await createImageBitmap(file).catch(() => { throw new Error("This browser couldn't read that image. Try a JPG."); });
    const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bmp.width, bmp.height));
    const w = Math.round(bmp.width * scale), h = Math.round(bmp.height * scale);
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    canvas.getContext("2d").drawImage(bmp, 0, 0, w, h);
    if (bmp.close) bmp.close();
    let blob = await new Promise((r) => canvas.toBlob(r, "image/webp", 0.84));
    if (!blob || blob.type !== "image/webp") blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.86));   // older Safari can't encode WebP
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const dataUrl = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
    const base = file.name.replace(/\.[^.]+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "image";
    const path = "images/" + base + "-" + Date.now().toString(36) + "." + ext;
    return { path, dataUrl, base64: dataUrl.split(",")[1], w, h, kb: Math.round(blob.size / 1024) };
  }

  function renderImage(f, obj) {
    const img = f.key === "." ? obj : ensure(obj, f.key, () => ({ src: "", alt: "", label: "" }));
    const fileId = nextId("file"), altId = nextId("alt");
    const thumb = el("div", { class: "img-field__thumb" });
    const info = el("p", { class: "img-field__file", "aria-live": "polite" });
    const removeBtn = el("button", { class: "btn btn--small btn--danger", type: "button" }, "Remove image");
    const fileInput = el("input", { type: "file", id: fileId, accept: "image/jpeg,image/png,image/webp,image/avif", class: "sr-only" });
    const alt = el("input", { id: altId, type: "text", autocomplete: "off" });
    alt.value = img.alt || "";
    alt.addEventListener("input", () => { img.alt = alt.value; changed(); });

    function paint() {
      const url = imageUrl(img.src);
      thumb.replaceChildren(url ? el("img", { src: url, alt: "" }) : document.createTextNode("No image · placeholder shows on the site"));
      removeBtn.hidden = !img.src;
      info.replaceChildren(img.src ? document.createTextNode(img.src) : "", state.pending[img.src] ? el("span", { class: "img-field__pending", text: " · uploads on publish" }) : "");
    }
    async function take(file) {
      if (!file) return;
      if (state.local) { info.textContent = "Uploading needs a GitHub connection. Sign in to add images."; return; }
      info.textContent = "Resizing…";
      try {
        const out = await processImage(file);
        state.pending[out.path] = { dataUrl: out.dataUrl, base64: out.base64 };
        img.src = out.path;
        if (!img.alt) { img.alt = ""; }
        changed(); paint();
        info.append(document.createTextNode(" · " + out.w + "×" + out.h + ", " + out.kb + " KB"));
        if (!alt.value) alt.focus();
      } catch (e) { info.textContent = e.message; }
    }
    fileInput.addEventListener("change", () => { take(fileInput.files[0]); fileInput.value = ""; });
    removeBtn.addEventListener("click", () => { img.src = ""; changed(); paint(); });
    ["dragenter", "dragover"].forEach((t) => thumb.addEventListener(t, (e) => { e.preventDefault(); thumb.classList.add("is-drop"); }));
    ["dragleave", "drop"].forEach((t) => thumb.addEventListener(t, () => thumb.classList.remove("is-drop")));
    thumb.addEventListener("drop", (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); });
    paint();

    return el("div", { class: "field" },
      el("span", { class: "field__label", text: f.label }),
      el("div", { class: "img-field" }, thumb,
        el("div", { class: "img-field__side" },
          el("div", { class: "img-field__actions" },
            el("label", { class: "btn btn--small", for: fileId }, img.src ? "Replace image" : "Upload image"), fileInput, removeBtn),
          info,
          el("div", { class: "field" }, el("label", { for: altId, text: "Alt text" }), alt,
            el("p", { class: "field__help", text: "Describe the image for screen readers. " + (f.help || IMG_HELP) })))));
  }

  /* ------------------------------------------------------------------------
     NAVIGATION + PANELS
     ---------------------------------------------------------------------- */
  function renderNav() {
    const nav = $("#nav"), sel = $("#nav-select");
    nav.replaceChildren(...SCHEMA.map((s) => el("li", null, el("a", { href: "#" + s.id, "aria-current": s.id === state.section ? "page" : null },
      s.title, s.id === "projects" ? el("span", { class: "sidenav__badge", text: String((state.content.projects || []).length) }) : null))));
    sel.replaceChildren(...SCHEMA.map((s) => { const o = el("option", { value: s.id, text: s.title }); o.selected = s.id === state.section; return o; }));
  }
  function renderPanel() {
    const s = SCHEMA.find((x) => x.id === state.section) || SCHEMA[0];
    state.section = s.id;
    $("#panel").replaceChildren(
      el("div", { class: "panel__head" }, el("div", null, el("h1", { text: s.title }), el("p", { text: s.intro }))),
      el("div", { class: "panel__body" }, renderFields(s.fields, state.content))
    );
    renderNav();
  }
  function go(id) {
    if (!SCHEMA.some((s) => s.id === id)) id = SCHEMA[0].id;
    state.section = id;
    renderPanel();
    $("#editor").focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", () => go(location.hash.slice(1)));
  $("#nav-select").addEventListener("change", (e) => { location.hash = e.target.value; });

  /* ------------------------------------------------------------------------
     STATUS, DRAFTS
     ---------------------------------------------------------------------- */
  function setStatus(msg, kind) {
    const s = $("#status");
    s.textContent = msg; s.className = "topbar__status" + (kind ? " is-" + kind : "");
  }
  function updateStatus() {
    const n = Object.keys(state.pending).filter(isReferenced).length;
    $("#publish-btn").disabled = !state.dirty || state.local;
    if (state.dirty) setStatus("Unpublished changes" + (n ? " · " + n + " new image" + (n > 1 ? "s" : "") : ""), "dirty");
  }
  function isReferenced(path) { return JSON.stringify(state.content).includes('"' + path + '"'); }

  let draftTimer;
  function saveDraftSoon() {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => {
      const draft = { content: state.content, baseSha: state.loadedSha, at: Date.now(), pending: state.pending };
      if (!store.set(KEYS.draft, JSON.stringify(draft))) {
        // too big for local storage (large images): keep the text, drop pending images
        store.set(KEYS.draft, JSON.stringify(Object.assign(draft, { pending: {}, droppedImages: true })));
      }
    }, 500);
  }
  function offerDraft() {
    let d;
    try { d = JSON.parse(store.get(KEYS.draft) || "null"); } catch (e) { d = null; }
    if (!d || JSON.stringify(d.content) === JSON.stringify(state.content)) return;
    const when = new Date(d.at).toLocaleString();
    $("#draft-text").textContent = "You have unpublished changes from " + when + "." +
      (d.baseSha && d.baseSha !== state.loadedSha ? " The site changed since then, so restoring will replace the newer version." : "") +
      (d.droppedImages ? " New images in that draft were too large to keep and need re-uploading." : "");
    $("#draft-banner").hidden = false;
    $("#draft-restore").onclick = () => {
      state.content = d.content; state.pending = d.pending || {}; state.dirty = true;
      $("#draft-banner").hidden = true; renderPanel(); updateStatus();
    };
    $("#draft-discard").onclick = () => { store.del(KEYS.draft); $("#draft-banner").hidden = true; };
  }
  window.addEventListener("beforeunload", (e) => { if (state.dirty) { e.preventDefault(); e.returnValue = ""; } });

  /* ------------------------------------------------------------------------
     VALIDATION (all sections, before publishing)
     ---------------------------------------------------------------------- */
  function validateAll() {
    const errors = [];
    const c = state.content;
    const check = (cond, msg, section) => { if (!cond) errors.push({ msg, section }); };
    check(String(c.site && c.site.name || "").trim(), "Site: your name is empty.", "site");
    check(String(c.hero && c.hero.nameLine1 || "").trim(), "Home hero: the first name line is empty.", "hero");
    if (c.contact && c.contact.email) check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.contact.email.trim()), "Contact: the email address isn't valid.", "site");
    (c.contact && c.contact.links || []).forEach((l, i) => { if (l.url) check(/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(l.url.trim()), "Contact: link " + (i + 1) + " (" + (l.label || "no label") + ") needs a full https:// address.", "site"); });
    const slugs = {};
    (c.projects || []).forEach((p, i) => {
      const name = p.name || "Project " + (i + 1);
      check(String(p.name || "").trim(), "Projects: project " + (i + 1) + " has no name.", "projects");
      check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug || ""), "Projects: “" + name + "” needs a URL slug (lowercase letters, numbers, hyphens).", "projects");
      if (p.slug) { check(!slugs[p.slug], "Projects: “" + name + "” uses the same slug as “" + slugs[p.slug] + "”.", "projects"); slugs[p.slug] = name; }
      if (p.link) check(/^https?:\/\/[^\s.]+\.[^\s]+$/i.test(p.link.trim()), "Projects: “" + name + "” live site URL needs to start with https://", "projects");
      ((p.caseStudy && p.caseStudy.palette) || []).forEach((hex) => check(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(hex), "Projects: “" + name + "” palette colour “" + hex + "” isn't a hex colour like #153D2D.", "projects"));
    });
    const feat = (c.projects || []).filter((p) => p.featured).length;
    if (feat > 3) errors.push({ msg: "Projects: " + feat + " are marked Featured, but only the first 3 appear on the home page. Untick the extras or reorder.", section: "projects", warn: true });
    return errors;
  }
  function showErrorSummary(errors) {
    const box = $("#error-summary");
    const blocking = errors.filter((e) => !e.warn);
    box.hidden = !blocking.length;
    $("#error-list").replaceChildren(...blocking.map((e) => el("li", null, el("a", { href: "#" + e.section, text: e.msg }))));
    if (blocking.length) { window.scrollTo(0, 0); box.focus(); }
    return blocking.length === 0;
  }

  /* ------------------------------------------------------------------------
     CONFIRM DIALOG (native <dialog>: focus trap + Escape built in)
     ---------------------------------------------------------------------- */
  function confirmDialog({ title, text, ok, input }) {
    const d = $("#confirm-dialog");
    $("#confirm-title").textContent = title;
    $("#confirm-text").textContent = text || "";
    $("#confirm-ok").textContent = ok || "OK";
    $("#confirm-input-wrap").hidden = !input;
    if (input) { $("#confirm-input-label").textContent = input.label; $("#confirm-input").value = input.value || ""; }
    return new Promise((resolve) => {
      d.addEventListener("close", function onClose() {
        d.removeEventListener("close", onClose);
        resolve(d.returnValue === "ok" ? (input ? $("#confirm-input").value : true) : false);
      });
      d.returnValue = "";
      d.showModal();
      (input ? $("#confirm-input") : $("#confirm-ok")).focus();
    });
  }

  /* ------------------------------------------------------------------------
     PREVIEW: hand the draft to the real site pages via localStorage
     ---------------------------------------------------------------------- */
  function preview() {
    const c = JSON.parse(JSON.stringify(state.content));
    // swap unpublished image paths for their data URLs
    let json = JSON.stringify(c);
    Object.keys(state.pending).forEach((p) => { json = json.split('"' + p + '"').join('"' + state.pending[p].dataUrl + '"'); });
    let ok = store.set(KEYS.preview, json);
    if (!ok) ok = store.set(KEYS.preview, JSON.stringify(c));   // too large with images: preview text only
    const s = SCHEMA.find((x) => x.id === state.section);
    let page = s ? s.page : "index.html";
    if (state.section === "projects") {
      // the project you're editing: its case study if it has one, otherwise the Work page
      const open = document.querySelector('.item.is-open[data-list="projects"]');
      const p = open && (state.content.projects || [])[+open.dataset.index];
      page = p && p.caseStudy && p.caseStudy.enabled && p.slug ? "case.html?p=" + encodeURIComponent(p.slug) : "work.html";
    }
    window.open(SITE_BASE + page + (page.includes("?") ? "&" : "?") + "preview", "aa-preview");
    setStatus(ok ? "Preview opened in a new tab." : "Preview opened without new images (too large to pass to the preview).", ok ? "ok" : "error");
  }

  /* ------------------------------------------------------------------------
     PUBLISH: one commit with site.json + new images (Git Data API)
     ---------------------------------------------------------------------- */
  async function publish() {
    const errors = validateAll();
    if (!showErrorSummary(errors)) { setStatus("Fix the highlighted problems first.", "error"); return; }
    const warn = errors.find((e) => e.warn);
    if (warn && !(await confirmDialog({ title: "Publish anyway?", text: warn.msg, ok: "Publish anyway" }))) return;

    const message = await confirmDialog({ title: "Publish changes", text: "This commits to " + state.cfg.owner + "/" + state.cfg.repo + " (" + state.cfg.branch + "). Vercel redeploys in about a minute.", ok: "Publish", input: { label: "Change note (optional)", value: "" } });
    if (message === false) return;

    const btn = $("#publish-btn");
    btn.disabled = true;
    try {
      setStatus("Checking for changes on GitHub…");
      const remote = await gh(repoPath() + "/contents/" + CONTENT_PATH + "?ref=" + encodeURIComponent(state.cfg.branch)).catch((e) => { if (e.status === 404) return null; throw e; });
      if (remote && state.loadedSha && remote.sha !== state.loadedSha) {
        const go = await confirmDialog({ title: "The site changed on GitHub", text: "site.json was updated after you opened the CMS (another device or a direct edit). Publishing replaces that version with yours.", ok: "Replace it" });
        if (!go) { setStatus("Publish cancelled."); updateStatus(); return; }
      }

      const ref = await gh(repoPath() + "/git/ref/heads/" + encodeURIComponent(state.cfg.branch));
      const headSha = ref.object.sha;
      const head = await gh(repoPath() + "/git/commits/" + headSha);

      const uploads = Object.keys(state.pending).filter(isReferenced);
      const files = uploads.map((p) => ({ path: p, base64: state.pending[p].base64 }));
      files.push({ path: CONTENT_PATH, base64: toBase64(JSON.stringify(state.content, null, 2) + "\n") });

      const tree = [];
      for (let i = 0; i < files.length; i++) {
        setStatus(files[i].path === CONTENT_PATH ? "Saving content…" : "Uploading image " + (i + 1) + " of " + uploads.length + "…");
        const blob = await gh(repoPath() + "/git/blobs", { method: "POST", body: { content: files[i].base64, encoding: "base64" } });
        tree.push({ path: files[i].path, mode: "100644", type: "blob", sha: blob.sha });
        if (files[i].path === CONTENT_PATH) state.newSha = blob.sha;
      }
      setStatus("Creating commit…");
      const newTree = await gh(repoPath() + "/git/trees", { method: "POST", body: { base_tree: head.tree.sha, tree } });
      const commit = await gh(repoPath() + "/git/commits", { method: "POST", body: {
        message: (message && message.trim()) || "Update site content" + (uploads.length ? " and " + uploads.length + " image" + (uploads.length > 1 ? "s" : "") : ""),
        tree: newTree.sha, parents: [headSha]
      } });
      await gh(repoPath() + "/git/refs/heads/" + encodeURIComponent(state.cfg.branch), { method: "PATCH", body: { sha: commit.sha, force: false } });

      state.loadedSha = state.newSha;
      state.dirty = false;
      // published images are now real files in the repo: stop queueing them, keep their thumbnails
      uploads.forEach((p) => { state.shown[p] = state.pending[p].dataUrl; delete state.pending[p]; });
      Object.keys(state.pending).forEach((p) => { if (!isReferenced(p)) delete state.pending[p]; });
      store.del(KEYS.draft);
      setStatus("Published. Vercel is deploying, live in about a minute.", "ok");
      $("#publish-btn").disabled = true;
    } catch (e) {
      setStatus(e.message, "error");
      btn.disabled = false;
    }
  }

  function download() {
    const blob = new Blob([JSON.stringify(state.content, null, 2) + "\n"], { type: "application/json" });
    const a = el("a", { href: URL.createObjectURL(blob), download: "site.json" });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setStatus("Downloaded. Replace content/site.json in your project with it.", "ok");
  }

  /* ------------------------------------------------------------------------
     START-UP
     ---------------------------------------------------------------------- */
  function showApp() {
    $("#loading").hidden = true;
    $("#signin").hidden = true;
    $("#app").hidden = false;
    $("#repo-label").textContent = state.local ? "Local mode · not connected" : state.cfg.owner + "/" + state.cfg.repo + " · " + state.cfg.branch;
    $("#publish-btn").hidden = state.local;
    $("#download-btn").hidden = !state.local;
    go(location.hash.slice(1) || "site");
    setStatus(state.local ? "Changes stay in this browser until you download site.json." : "Up to date with GitHub.", state.local ? "" : "ok");
    offerDraft();
  }
  function showSignin(error) {
    $("#loading").hidden = true;
    $("#app").hidden = true;
    $("#signin").hidden = false;
    let saved = {};
    try { saved = JSON.parse(store.get(KEYS.cfg) || "{}"); } catch (e) {}
    ["owner", "repo", "branch"].forEach((k) => { if (saved[k]) $("#cfg-" + k).value = saved[k]; });
    const errBox = $("#signin-error");
    errBox.textContent = error || ""; errBox.hidden = !error;
  }

  async function connect(cfg) {
    state.cfg = cfg; state.local = false;
    const { json, sha } = await fetchRemoteContent();
    state.content = json; state.loadedSha = sha; state.pending = {}; state.dirty = false;
  }

  $("#signin-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const cfg = { owner: $("#cfg-owner").value.trim(), repo: $("#cfg-repo").value.trim(), branch: $("#cfg-branch").value.trim() || "main", token: $("#cfg-token").value.trim() };
    let bad = false;
    [["owner", "Enter your GitHub username."], ["repo", "Enter the repository name."], ["token", "Paste your access token."]].forEach(([k, msg]) => {
      const err = $("#cfg-" + k + "-err"), input = $("#cfg-" + k);
      const missing = !cfg[k];
      if (err) { err.textContent = missing ? msg : ""; err.hidden = !missing; }
      input.setAttribute("aria-invalid", missing ? "true" : "false");
      if (missing && !bad) { input.focus(); bad = true; }
    });
    if (bad) return;
    const btn = $("#signin-btn");
    btn.disabled = true; btn.textContent = "Connecting…";
    try {
      await connect(cfg);
      const remember = $("#cfg-remember").checked;
      store.set(KEYS.cfg, JSON.stringify({ owner: cfg.owner, repo: cfg.repo, branch: cfg.branch }));
      store.del(KEYS.token);
      store.set(KEYS.token, cfg.token, !remember);
      showApp();
    } catch (err) {
      const box = $("#signin-error");
      box.textContent = err.status === 404 ? "Couldn't find content/site.json in " + cfg.owner + "/" + cfg.repo + " on branch “" + cfg.branch + "”. Check the names, and that the site files (including the content folder) are pushed to GitHub." : err.message;
      box.hidden = false;
    } finally { btn.disabled = false; btn.textContent = "Connect"; }
  });

  $("#local-btn").addEventListener("click", async () => {
    try {
      const res = await fetch(SITE_BASE + CONTENT_PATH, { cache: "no-store" });
      if (!res.ok) throw new Error();
      state.content = await res.json();
      state.local = true; state.cfg = null; state.loadedSha = null;
      showApp();
    } catch (e) { showSignin("Couldn't load content/site.json from this site."); }
  });

  $("#preview-btn").addEventListener("click", preview);
  $("#publish-btn").addEventListener("click", publish);
  $("#download-btn").addEventListener("click", download);
  $("#signout-btn").addEventListener("click", async () => {
    if (state.dirty && !(await confirmDialog({ title: "Sign out with unpublished changes?", text: "Your changes stay saved as a draft in this browser.", ok: "Sign out" }))) return;
    store.del(KEYS.token);
    state.dirty = false;
    location.hash = "";
    showSignin();
  });

  (async function init() {
    let cfg = null;
    try { cfg = JSON.parse(store.get(KEYS.cfg) || "null"); } catch (e) {}
    const token = store.get(KEYS.token) || store.get(KEYS.token, true);
    if (cfg && token) {
      try { await connect(Object.assign(cfg, { token })); showApp(); return; }
      catch (e) { showSignin(e.message); return; }
    }
    showSignin();
  })();
})();
