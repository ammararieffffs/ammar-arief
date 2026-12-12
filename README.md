# Ammar Arief · Portfolio

Cream, forest green and near-black. Condensed italic display type, mono labels, a layered photographic collage. Built with plain HTML, CSS and JavaScript, plus GSAP and Three.js. No framework, no build step.

## Run it

Serve the folder. WebGL textures need a server, so don't just double-click the HTML file:

```bash
npx serve .
```

or

```bash
python3 -m http.server 8000
```

## Files

```
index.html         Home: hero collage, intro, selected work, marquee, experience, contact
work.html          All projects; a WebGL preview follows the cursor
case.html          Case study page for any project: case.html?p=<slug>
hardline.html      Redirect to case.html?p=hardline (keeps old links working)
about.html         Background, toolkit, experience, outside the editor
content/site.json  ALL editable content: text, projects, image paths
admin/             The CMS (open /admin on your site)
css/style.css      Whole design system, commented and sectioned (tokens at the top)
js/content.js      Fills the pages from content/site.json
js/gl.js           Three.js image layer
js/main.js         All animation and interaction, one block per feature
images/            Photos (the CMS uploads here)
_archive/          The earlier "Working Copy" build, kept for reference
```

Libraries come from CDNs, pinned to exact versions:
- Three.js r128
- GSAP 3.13.0 and ScrollTrigger
- Lenis 1.1.13

## Content management (CMS)

Everything you can change lives in `content/site.json`. You edit it at **yoursite.vercel.app/admin**. Publishing commits to your GitHub repo, and Vercel redeploys automatically, usually live within a minute.

### One-time setup

1. Push this whole folder to your GitHub repo, including `content/` and `admin/`.
2. Create a GitHub token:
   - Settings → Developer settings → **Fine-grained tokens** → Generate new token.
   - Repository access: **Only select repositories** → this repo.
   - Permissions → Repository → **Contents: Read and write**. Nothing else.
   - Set an expiry date.
3. Open `/admin` and enter your username, the repo name, the branch Vercel deploys (usually `main`) and the token.

The token stays in your browser and is only ever sent to api.github.com. Without it, `/admin` can't change anything, but you can still keep the page private if you like with Vercel's password protection.

### Editing

| Section | What you edit |
|---|---|
| Site & contact | Name, location, header line, search description, availability, email, links |
| Home hero | Name lines, roles, tagline, stack list, the four collage images |
| Home sections | "In short" paragraph and facts, marquee tools |
| Projects | All projects in order; Featured (first 3 shown on Home); cover image; case-study page with sections, palette and gallery |
| About | Lead, portrait, background, toolkit tiers, "Outside the editor" |
| Experience | Rows shown on Home and About |

**Working in the editor:**
- **Images** are resized to 2400px and converted to WebP in your browser before upload. The site grades them to the green duotone automatically.
- **Preview** opens the real site with your unpublished changes. Pages show a "Preview · not published" badge.
- **Drafts** autosave in your browser. If you close the tab, the CMS offers to restore them next time.
- **Publish** checks for problems first (missing names, bad URLs, duplicate slugs) and lists them at the top.
- **Each publish is one Git commit**, so any change can be undone from GitHub's history.

**Edit without GitHub** on the sign-in screen lets you edit and preview, then download `site.json` to replace the file by hand. Image uploads need the GitHub connection.

### Editing the JSON by hand

You can also edit `content/site.json` directly. Images are objects like `{ "src": "images/photo.webp", "alt": "…", "label": "…" }`. When `src` is empty, the site shows a generated placeholder with the label. Empty text fields are hidden on the site.

## How the images work

Every image slot is a `<figure class="media" data-gl ...>`. Three.js draws it on one canvas behind the page and keeps it aligned with the element every frame. That's what makes these effects possible:
- **hover:** a ripple distortion
- **fast scrolling:** a slight bend and colour split
- **reveals:** a wipe from the left
- **grading:** a film grain and green duotone

**Until you add a photo**, the slot shows a generated placeholder. `data-kind` picks the type:

| `data-kind` | Placeholder |
|---|---|
| `0` | portrait light |
| `1` | dark texture |
| `2` | light streak |
| `3` | water |

**To add a real photo**, upload it in the CMS. Static pages without content hooks can still take an `<img>` inside the figure:

```html
<figure class="media" data-gl data-kind="0" data-seed="1.3" data-tone=".58" data-z="1">
  <img src="images/portrait.jpg" alt="Ammar Arief">
  <span class="media__label">IMG 01 · Portrait</span>   <!-- delete the label -->
</figure>
```

The photo is graded to the site's green duotone automatically, so any decent photo will fit. Without WebGL, or with reduced motion on, the `<img>` shows normally with a CSS filter.

## Placeholders to replace

Use the CMS. Empty images show a generated placeholder, and empty text fields are hidden.

**Suggested shots for the hero collage**
- **IMG 01:** a portrait, 4:5, window light.
- **IMG 02:** an SRV250 detail in low light.
- **IMG 03:** a night ride or light trails, in place of the stock "light streak".
- **IMG 04:** a texture.

**Project screenshots**
- **IMG 05:** HARDLINE.
- **IMG 06:** WIE.
- **IMG 07:** SRIWI.
- **IMG 08–10:** Bike Bear (only if allowed), E-ADUAN and the ED system.
- **IMG 11–15:** HARDLINE gallery screens.
- **IMG 16:** the SRV250 on the About page.

**Facts to confirm**
- Your role on SRIWI and WIE.
- The stack for WIE and E-ADUAN.
- Bike Bear dates and your scope on each project.
- HARDLINE's year and live link.
- Institution and years.
- Email and social links.
- Bike modification list.

## Motion system

Rules that keep it polished:
- Every element enters once.
- Ambient loops are slow and small.
- There's one pinned scene per page at most.

| Moment | What happens | Ease / timing |
|---|---|---|
| First visit | Green curtain, counter 000→100, curtain lifts | ~1.6s, once per session |
| Page change | Curtain rises from the bottom, next page lifts it | 0.9s expo.inOut |
| Hero intro | Name letters rise, ghost blocks grow, images wipe in, arc draws, list slides in, labels scramble | ~2.4s, expo.out / expo.inOut |
| Hero ambient | Arc rotates (80s), arrows nudge, green "A" sheen every 7s, stack list cycles | sine.inOut |
| Hero mouse | Collage layers parallax at different depths; name letters widen near the cursor | power3.out |
| Hero scroll (desktop) | Hero pins; images drift right at different speeds and fade over each other; name and menu stay | scrubbed |
| Sections | Headings rise letter by letter, blocks fade up, images wipe in, cards parallax | expo.out |
| Intro text | Words fill in as you read | scrubbed |
| Marquee | Speed, direction and skew follow your scroll | — |
| Work list | Preview follows the cursor and tilts with movement | power3.out |
| Case study | Image expands to full screen; gallery scrolls sideways | scrubbed |
| Cursor | Dot grows into a label over projects; buttons are magnetic | power3.out |

**Reduced motion:** no curtain, no scroll scenes, no WebGL. Content shows immediately.
