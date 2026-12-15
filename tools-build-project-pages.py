#!/usr/bin/env python3
"""Build the active SB 684 project pages (properties/the-*.html).

    python3 tools-build-project-pages.py

Shell (head, header, footer) is borrowed from properties/gonzaga-residence.html so nav,
footer and asset versions stay in sync. Edit PROJECTS below, then re-run. No returns,
projections or offering terms belong on these pages (Rule 506(b)).
"""
import html as H
import json
import os
import re

os.chdir(os.path.dirname(os.path.abspath(__file__)))
SITE = "https://assemble.capital/"

INTERIORS = [  # (file stem, label, floor)
    ("kitchen", "Kitchen", "First floor"), ("living", "Living", "First floor"), ("powder", "Powder room", "First floor"),
    ("bedroom-1", "Bedroom 1", "Second floor"), ("bath-1", "Bath 1", "Second floor"),
    ("bedroom-2", "Bedroom 2", "Second floor"), ("bath-2", "Bath 2", "Second floor"),
    ("primary-bedroom", "Primary bedroom", "Third floor"), ("primary-bath", "Primary bath", "Third floor"),
    ("closet", "Walk-in closet", "Third floor"), ("rooftop-deck", "Rooftop deck", "Roof"),
]

PROJECTS = [
    dict(
        slug="the-culver-vi", name="The Culver VI", addr="3850 Westwood Blvd", entity="AC III LLC",
        hero="culver-vi-aerial-hd.jpg", hero_pos="center 28%", hero_alt="Conceptual aerial rendering of The Culver VI, six fee-simple homes with rooftop decks at 3850 Westwood Blvd, Culver City",
        status="Tentative Map in City Review", homes="6",
        ledger=[("6", "Fee-simple homes"), ("3 / 3.5", "Bedrooms / baths (concept)"), ("In Review", "Tentative tract map"), ("Q4 2027", "Target sellout (est.)")],
        lede="Six new fee-simple homes on a single Culver City lot, and, to our knowledge, the first SB&nbsp;684 subdivision application filed in the city.",
        body=[
            "The Culver VI turns one infill lot on Westwood Boulevard into six homes, each on its own legal parcel and each sold individually, like a single-family home, with no HOA. It is Assemble Capital&rsquo;s first SB&nbsp;684 project and, to our knowledge, the first SB&nbsp;684 subdivision application filed in Culver City.",
            "The project has refinanced into its construction loan. Its tentative tract map (Case No. P2026-0186) is in city review, and construction documents are underway for Building &amp; Safety plan check. Construction is expected to begin in 2027 (est.).",
        ],
        highlights=[
            ("First in Culver City", "To our knowledge, the first SB&nbsp;684 subdivision application filed in the city."),
            ("Six homes, six parcels", "Fee-simple ownership: buyers own their home and the land under it, with no HOA."),
            ("Three levels plus a roof deck", "Concept plan of three bedrooms and three and a half baths, a primary-suite balcony and a private rooftop deck."),
            ("Construction financing in place", "Refinanced into the construction loan; personally guaranteed by the principals, never by investors."),
        ],
        specs=[("Address", "3850 Westwood Blvd, Culver City, CA"), ("Ownership entity", "AC III LLC"),
               ("Program", "6 fee-simple homes on individual parcels"), ("Pathway", "SB&nbsp;684 ministerial small-lot subdivision"),
               ("Home concept", "3 stories &middot; 3 bedrooms &middot; 3.5 baths &middot; balcony &middot; private roof deck"),
               ("First floor", "Kitchen, living, dining, powder room"), ("Second floor", "Two bedrooms, each with a bath"),
               ("Third floor", "Primary suite with walk-in closet and balcony"),
               ("Developer &amp; builder", "Thornton Development Group"), ("Status", "Tentative Tract Map in City Review (Case No. P2026-0186)"),
               ("Construction start", "2027 (est.)"), ("Target sellout", "Q4 2027 (est.)")],
        stage=1, gallery_ext=[("culver-vi-aerial-hd.jpg", "Aerial concept"), ("culver-vi-street.jpg", "Street view concept"), ("culver-vi-rooftop.jpg", "Rooftop deck concept")], interiors=True, skip_interiors=("rooftop-deck",),
    ),
    dict(
        slug="the-harter-v", name="The Harter V", addr="4058 Harter Ave", entity="AC VI LLC",
        hero="harter-hd.jpg", hero_alt="Conceptual exterior rendering of The Harter V, five fee-simple homes at 4058 Harter Ave, Culver City",
        status="In Entitlement", homes="5",
        ledger=[("5", "Fee-simple homes"), ("SB 684", "Ministerial pathway"), ("In Entitlement", "Current stage"), ("Q1 2028", "Target sellout (est.)")],
        lede="Five fee-simple homes on a Culver City flats lot, following the playbook proven at The Culver VI.",
        body=[
            "The Harter V subdivides one Culver City lot into five homes, each on its own parcel and sold individually with no HOA. It runs the same SB&nbsp;684 sequence, with the same architect and the same development team, as The Culver VI.",
            "The project is in entitlement. Our SB&nbsp;684 projects have taken about 12 months from entitlement start to ready-to-issue permits, trending toward 9 to 10.",
        ],
        highlights=[
            ("Five homes, five parcels", "Fee-simple ownership with no HOA, priced for owner-occupant buyers."),
            ("Repeatable playbook", "Same ministerial pathway, architect and team as The Culver VI and The Helms VI."),
            ("Culver City flats", "A flat infill lot in a city with strong owner-occupant demand."),
            ("Shared design concept", "Organic-modern interiors and private rooftop decks; final plans in progress."),
        ],
        specs=[("Address", "4058 Harter Ave, Culver City, CA"), ("Ownership entity", "AC VI LLC"),
               ("Program", "5 fee-simple homes on individual parcels"), ("Pathway", "SB&nbsp;684 ministerial small-lot subdivision"),
               ("Design", "Shared organic-modern concept; final plans in progress"),
               ("Developer &amp; builder", "Thornton Development Group"), ("Status", "In Entitlement"),
               ("Target sellout", "Q1 2028 (est.)")],
        stage=1, gallery_ext=[("harter-hd.jpg", "Exterior concept")], interiors=True,
    ),
    dict(
        slug="the-helms-vi", name="The Helms VI", addr="3562 Helms Ave", entity="AC VII LLC",
        hero="helms-hero-hd.jpg", hero_pos="center 30%", hero_alt="Conceptual aerial street-front rendering of The Helms VI, six fee-simple homes with rooftop decks at 3562 Helms Ave, Culver City",
        status="Tract Map Filed", homes="6",
        ledger=[("6", "Fee-simple homes"), ("SB 684", "Ministerial pathway"), ("Map Filed", "Current stage"), ("Q1 2028", "Target sellout (est.)")],
        lede="Six fee-simple homes on a Culver City flats lot, with its tentative tract map filed.",
        body=[
            "The Helms VI subdivides one Culver City lot into six homes, each on its own parcel and sold individually with no HOA. It follows the same SB&nbsp;684 sequence, with the same architect and development team, as The Culver VI and The Harter V.",
            "The tentative tract map has been filed. Our SB&nbsp;684 projects have taken about 12 months from entitlement start to ready-to-issue permits, trending toward 9 to 10.",
        ],
        highlights=[
            ("Six homes, six parcels", "Fee-simple ownership with no HOA, priced for owner-occupant buyers."),
            ("Tract Map Filed", "Moving through the ministerial SB&nbsp;684 approval pathway."),
            ("Culver City flats", "A flat infill lot in a city with strong owner-occupant demand."),
            ("Shared design concept", "Organic-modern interiors and private rooftop decks; final plans in progress."),
        ],
        specs=[("Address", "3562 Helms Ave, Culver City, CA"), ("Ownership entity", "AC VII LLC"),
               ("Program", "6 fee-simple homes on individual parcels"), ("Pathway", "SB&nbsp;684 ministerial small-lot subdivision"),
               ("Design", "Shared organic-modern concept; final plans in progress"),
               ("Developer &amp; builder", "Thornton Development Group"), ("Status", "Tentative Tract Map Filed"),
               ("Target sellout", "Q1 2028 (est.)")],
        stage=1, gallery_ext=[("helms-hero-hd.jpg", "Aerial street-front concept"), ("helms-aerial-hd.jpg", "Aerial concept, second view"), ("helms-street.jpg", "Street view concept"), ("helms-rooftop.jpg", "Rooftop deck concept")], interiors=True, skip_interiors=("rooftop-deck",),
    ),
    dict(
        slug="the-sentney-vi", name="The Sentney VI", addr="3011 Sentney Ave", entity="AC VIII LLC",
        hero="sentney-aerial.jpg", hero_pos="center 62%", hero_alt="Conceptual aerial rendering of The Sentney VI, six fee-simple homes at 3011 Sentney Ave, Culver City",
        status="In Entitlement", homes="6",
        ledger=[("6", "Fee-simple homes"), ("~1,300", "Square feet per home"), ("5,401", "Lot square feet"), ("Entitlement", "Current stage")],
        lede="Six three-story homes on a 5,401&nbsp;square foot Culver City lot, the fourth run of our SB&nbsp;684 playbook.",
        body=[
            "The Sentney VI is planned as six new fee-simple homes of about 1,300 square feet each across three stories, every one with a private rooftop deck. Each home will sit on its own parcel and sell individually, like a single-family home, with no HOA.",
            "AC VIII LLC has closed on the lot, and the project is now in SB&nbsp;684 entitlement. It is the fourth time the team has run the ministerial SB&nbsp;684 playbook in Culver City, with the same architect and the same sequence as The Culver VI, The Harter V and The Helms VI.",
        ],
        highlights=[
            ("Six homes, six parcels", "Fee-simple ownership with no HOA, priced for owner-occupant buyers."),
            ("Three stories, private roof decks", "About 1,300 square feet per home, with outdoor living one floor up."),
            ("Fourth in the series", "Same ministerial pathway, architect and team as our three Culver City SB&nbsp;684 projects."),
            ("Shared design concept", "Organic-modern interiors with warm wood, natural stone and soft light."),
        ],
        specs=[("Address", "3011 Sentney Ave, Culver City, CA"), ("Ownership entity", "AC VIII LLC"),
               ("Lot size", "5,401 square feet"), ("Program", "6 fee-simple homes on individual parcels"),
               ("Home concept", "3 stories &middot; about 1,300 square feet &middot; private roof deck"),
               ("Pathway", "SB&nbsp;684 ministerial small-lot subdivision"),
               ("Developer &amp; builder", "Thornton Development Group"), ("Status", "Acquired; In SB&nbsp;684 Entitlement"),
               ("Target sellout", "2029 (est.)")],
        stage=1, gallery_ext=[("sentney-aerial.jpg", "Aerial concept"), ("sentney-rooftop.jpg", "Rooftop concept")], interiors=True,
    ),
    dict(
        slug="the-galvin-viii", name="The Galvin VIII", addr="10760 Galvin Ave", entity="",
        hero="galvin-aerial.jpg", hero_alt="Conceptual aerial rendering of The Galvin VIII, eight fee-simple homes with rooftop decks at 10760 Galvin Ave, Culver City",
        status="In Contract", homes="8",
        ledger=[("8", "Fee-simple homes"), ("~1,350", "Square feet per home"), ("3 / 3.5", "Bedrooms / baths"), ("In Contract", "Current stage")],
        lede="Eight three-bedroom homes on one Culver City lot, our largest SB&nbsp;684 plan to date and the fifth run of the playbook.",
        body=[
            "The Galvin VIII is planned as eight new fee-simple homes of about 1,350 square feet each, with three bedrooms, three and a half baths and a private rooftop deck. Each home will sit on its own parcel and sell individually, like a single-family home, with no HOA.",
            "The property is in contract, with closing expected in Q1 2027. It may not close. If it does, it will be the fifth time the team has run the ministerial SB&nbsp;684 playbook in Culver City, with the same architect and the same sequence as The Culver VI, The Harter V, The Helms VI and The Sentney VI.",
        ],
        highlights=[
            ("Eight homes, eight parcels", "Fee-simple ownership with no HOA, priced for owner-occupant buyers."),
            ("Three bedrooms, private roof decks", "About 1,350 square feet per home, with three bedrooms, three and a half baths and outdoor living on the roof."),
            ("Fifth in the series", "Same ministerial pathway, architect and team as our four Culver City SB&nbsp;684 projects."),
            ("Shared design concept", "Organic-modern interiors with warm wood, natural stone and soft light."),
        ],
        specs=[("Address", "10760 Galvin Ave, Culver City, CA"),
               ("Program", "8 fee-simple homes on individual parcels"),
               ("Home concept", "3 bedrooms &middot; 3.5 baths &middot; about 1,350 square feet &middot; private roof deck"),
               ("Pathway", "SB&nbsp;684 ministerial small-lot subdivision"),
               ("Developer &amp; builder", "Thornton Development Group"), ("Status", "In Contract; Closing Expected Q1 2027 (may not close)")],
        stage=0, gallery_ext=[("galvin-aerial.jpg", "Aerial concept"), ("galvin-front.jpg", "Street view concept"), ("galvin-aerial-2.jpg", "Aerial concept, second view")], interiors=True,
    ),
]

STAGES = ["Acquisition", "Entitlement", "Permits (RTI)", "Construction", "Sellout"]

# BUILD JOURNAL: milestone updates shown on each project page, newest first.
# An entry renders on the live page only when live=True. Entries with live=False show
# only in a local preview build:  JOURNAL_DRAFTS=1 python3 tools-build-project-pages.py
# Rules: real dates and real site photos only (no renderings posing as progress); no
# purchase prices, loan amounts, lenders, budgets, returns or sale prices (Rule 506(b)
# and the deal-figure rule in ~/dev/CLAUDE.md). Photos go in assets/img/journal/<slug>/.
#   dict(date="2026-11-04", stage=0, title="...", text="...",
#        photos=[("journal/the-galvin-viii/escrow-site.jpg", "Alt text")], live=False)
JOURNAL = {
    "the-culver-vi": [
        dict(date="TBD", stage=2, title="Construction financing in place",
             text="The project refinanced into its construction loan, personally guaranteed by the principals. Final map and plan check continue toward ready-to-issue permits.",
             photos=[], live=False),
        dict(date="TBD", stage=1, title="Tentative tract map approved",
             text="Culver City approved the SB&nbsp;684 tentative tract map for six fee-simple homes, to our knowledge the first SB&nbsp;684 tentative map approved in the city.",
             photos=[], live=False),
        dict(date="TBD", stage=0, title="Site acquired",
             text="AC III LLC closed on the Westwood Boulevard lot and began SB&nbsp;684 entitlement work with the project architect.",
             photos=[], live=False),
    ],
    "the-sentney-vi": [
        dict(date="TBD", stage=0, title="Site acquired",
             text="AC VIII LLC closed on a 5,401-square-foot Culver City lot planned for six fee-simple homes and began SB&nbsp;684 entitlement work.",
             photos=[], live=False),
    ],
    "the-galvin-viii": [
        dict(date="2026-11", stage=0, title="Site under contract",
             text="Assemble Capital went under contract on a Culver City lot planned for eight fee-simple homes, each with three bedrooms, three and a half baths and a private rooftop deck. Closing is expected in Q1 2027 and may not occur.",
             photos=[], live=False),
    ],
}
SHOW_DRAFTS = os.environ.get("JOURNAL_DRAFTS") == "1"
MONTHS = "January February March April May June July August September October November December".split()


def fmt_date(d):
    m = re.fullmatch(r"(\d{4})-(\d{2})(?:-(\d{2}))?", d)
    if not m:
        return d
    y, mo, day = m.groups()
    return f"{MONTHS[int(mo) - 1]} {int(day)}, {y}" if day else f"{MONTHS[int(mo) - 1]} {y}"


def journal(p):
    entries = [e for e in JOURNAL.get(p["slug"], []) if e.get("live") or SHOW_DRAFTS]
    if not entries:
        return ""
    items = []
    for e in entries:
        pics = "".join(f'<figure><img src="../assets/img/{f}" alt="{H.escape(a, quote=True)}" loading="lazy"></figure>' for f, a in e.get("photos", []))
        draft = '' if e.get("live") else ' <span class="jr-draft">Draft</span>'
        dt = f' datetime="{e["date"]}"' if re.match(r"\d{4}-", e["date"]) else ""
        items.append(f'''      <li class="jr-item">
        <div class="jr-meta"><time{dt}>{fmt_date(e["date"])}</time><span>{STAGES[e["stage"]]}</span></div>
        <div class="jr-body"><h3>{e["title"]}{draft}</h3><p>{e["text"]}</p>{f'<div class="jr-photos">{pics}</div>' if pics else ""}</div>
      </li>''')
    nl = "\n"
    return f'''
    <!-- BUILD JOURNAL -->
    <div class="split reveal" style="align-items:end;margin:4.5rem 0 2.2rem">
      <div>
        <p class="eyebrow">Build Journal</p>
        <h2 class="h-lg">Project Updates.</h2>
      </div>
      <p class="muted" style="max-width:34rem;margin:0">Milestones from the site, newest first. Photos are of the actual site unless labeled otherwise.</p>
    </div>
    <ol class="journal reveal">
{nl.join(items)}
    </ol>
'''

CULVER = [
    ("A city of its own", "About five square miles and roughly 40,000 residents, surrounded by Los&nbsp;Angeles&rsquo; Westside, with its own city hall, police, fire and planning department."),
    ("Studios and offices", "Home to Sony Pictures Studios and Amazon MGM Studios, with media and tech offices across downtown and the Hayden Tract."),
    ("Schools", "Served by Culver City Unified School District, a draw for the owner-occupant buyers these homes are designed for."),
    ("Getting around", "Metro&rsquo;s E Line stops in Culver City, the Ballona Creek bike path runs to the coast, and Santa Monica, Downtown and LAX are all close."),
    ("Downtown Culver City", "A walkable core of restaurants, theaters and the Culver Steps, with the Baldwin Hills Scenic Overlook nearby."),
    ("No Measure ULA", "Culver City is outside the City of Los&nbsp;Angeles, so LA&rsquo;s Measure ULA transfer tax does not apply. Culver City has its own transfer tax."),
]


def shell():
    s = open("properties/gonzaga-residence.html").read()
    a = s.index('<main id="main">')
    b = s.index("</main>") + len("</main>")
    return s[:a], s[b:]


def head(top, p):
    title = f"{p['name']} | {p['addr']}, Culver City | Assemble Capital"
    desc = (f"{p['name']} at {p['addr']}, Culver City: {p['homes']} new fee-simple homes under SB 684 by Assemble Capital. "
            f"Highlights, specs, design concepts and the Culver City market.")
    url = f"{SITE}properties/{p['slug']}.html"
    img = f"{SITE}assets/img/{p['hero']}"
    alt = H.escape(p["hero_alt"], quote=True)
    t = top
    t = re.sub(r"<title>.*?</title>", f"<title>{title}</title>", t)
    for k in ("description", "og:description", "twitter:description"):
        t = re.sub(rf'(<meta (?:name|property)="{k}" content=")[^"]*"', rf'\g<1>{desc}"', t)
    for k in ("og:title", "twitter:title"):
        t = re.sub(rf'(<meta (?:name|property)="{k}" content=")[^"]*"', rf'\g<1>{title}"', t)
    for k in ("og:image", "twitter:image"):
        t = re.sub(rf'(<meta (?:name|property)="{k}" content=")[^"]*"', rf'\g<1>{img}"', t)
    for k in ("og:image:alt", "twitter:image:alt"):
        t = re.sub(rf'(<meta (?:name|property)="{k}" content=")[^"]*"', rf'\g<1>{alt}"', t)
    t = re.sub(r'<meta property="og:image:(width|height)" content="\d+">\n', "", t)
    t = re.sub(r'(<link rel="canonical" href=")[^"]*"', rf'\g<1>{url}"', t)
    t = re.sub(r'(<meta property="og:url" content=")[^"]*"', rf'\g<1>{url}"', t)
    hero_m = os.path.splitext(p["hero"])[0] + "-m.webp"
    t = re.sub(r'(<link rel="preload" as="image" href=")[^"]*(" media="\(min-width)', rf'\g<1>../assets/img/{p["hero"]}\g<2>', t)
    t = re.sub(r'(<link rel="preload" as="image" href=")[^"]*(" media="\(max-width)', rf'\g<1>../assets/img/{hero_m}\g<2>', t)
    ld = {"@context": "https://schema.org", "@type": "WebPage", "name": f"{p['name']} | {p['addr']}, Culver City",
          "description": desc, "url": url,
          "primaryImageOfPage": {"@type": "ImageObject", "url": img, "caption": p["hero_alt"]},
          "about": {"@type": "Residence", "name": p["name"],
                    "address": {"@type": "PostalAddress", "streetAddress": p["addr"], "addressLocality": "Culver City",
                                "addressRegion": "CA", "addressCountry": "US"}},
          "isPartOf": {"@type": "WebSite", "name": "Assemble Capital", "url": SITE},
          "publisher": {"@type": "Organization", "name": "Assemble Capital", "url": SITE}}
    t = re.sub(r'<script type="application/ld\+json" data-seo="auto">\s*\{\s*"@context": "https://schema.org",\s*"@type": "WebPage".*?</script>',
               lambda m: '<script type="application/ld+json" data-seo="auto">\n' + json.dumps(ld, indent=2, ensure_ascii=False) + "\n</script>", t, count=1, flags=re.S)
    bc = {"@context": "https://schema.org", "@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": 1, "name": "Home", "item": SITE},
        {"@type": "ListItem", "position": 2, "name": "Current Projects", "item": SITE + "portfolio.html"},
        {"@type": "ListItem", "position": 3, "name": p["name"], "item": url}]}
    t = re.sub(r'<script type="application/ld\+json" data-seo="auto">\s*\{\s*"@context": "https://schema.org",\s*"@type": "BreadcrumbList".*?</script>',
               lambda m: '<script type="application/ld+json" data-seo="auto">\n' + json.dumps(bc, indent=2, ensure_ascii=False) + "\n</script>", t, count=1, flags=re.S)
    return t


def gallery(p):
    items = [(f"../assets/img/{f}", f"../assets/img/{f}", f"{p['name']}: {lab.lower()} (conceptual rendering)") for f, lab in p["gallery_ext"]]
    if p["interiors"]:
        items += [(f"../assets/img/concepts/sb684-{k}.jpg", f"../assets/img/concepts/thumbs/sb684-{k}.jpg",
                   f"Interior concept: {lab.lower()}, {fl.lower()}") for k, lab, fl in INTERIORS if k not in p.get("skip_interiors", ())]
    n = len(items)
    btns = "\n".join(f'        <button type="button" data-full="{full}" aria-label="View image {i} of {n}"><img src="{th}" alt="{H.escape(alt, quote=True)}" loading="lazy"></button>'
                     for i, (full, th, alt) in enumerate(items, 1))
    return n, btns


def main_html(p, prev, nxt):
    ledger = "\n".join(f'      <div class="cell"><div class="num">{a}</div><div class="lbl">{b}</div></div>' for a, b in p["ledger"])
    body = "\n".join(f"      <p>{x}</p>" for x in p["body"])
    hl = "\n".join(f'      <div class="hl"><h3>{a}</h3><p>{b}</p></div>' for a, b in p["highlights"])
    specs = "\n".join(f"        <div><dt>{a}</dt><dd>{b}</dd></div>" for a, b in p["specs"])
    steps = "".join(f'<li class="{"done" if i < p["stage"] else "now" if i == p["stage"] else ""}"><span>{s}</span></li>' for i, s in enumerate(STAGES))
    n, btns = gallery(p)
    culver = "\n".join(f'      <div><b>{a}</b><span>{b}</span></div>' for a, b in CULVER)
    return f'''<main id="main">

<section class="hero short" style="padding:0">
  <div class="bg" style="--hero-m:url('/assets/img/{os.path.splitext(p['hero'])[0]}-m.webp');background-image:url('../assets/img/{p['hero']}');background-position:{p.get('hero_pos','center')}" role="img" aria-label="{H.escape(p['hero_alt'], quote=True)}"></div>
  <div class="wrap">
    <p class="eyebrow">SB&nbsp;684 Small-Lot Homes &middot; Culver City</p>
    <h1 class="display">&ldquo;{p['name']}&rdquo;</h1>
    <p class="sub">{' &middot; '.join(x for x in (p['addr'], p['entity'], p['status']) if x)}</p>
  </div>
</section>

<!-- HEADLINE STATS -->
<section>
  <div class="wrap">
    <div class="ledger reveal">
{ledger}
    </div>
    <ol class="stage-track reveal" aria-label="Project stage">{steps}</ol>{journal(p)}
  </div>
</section>

<!-- OVERVIEW -->
<section class="on-warm">
  <div class="wrap split reveal">
    <div>
      <p class="eyebrow">The Project</p>
      <p class="lede">{p['lede']}</p>
    </div>
    <div>
{body}
    </div>
  </div>
</section>

<!-- HIGHLIGHTS + SPECS -->
<section>
  <div class="wrap">
    <div class="reveal" style="margin-bottom:2.2rem">
      <p class="eyebrow">Highlights</p>
      <h2 class="h-lg">Why It Works.</h2>
    </div>
    <div class="hl-grid reveal">
{hl}
    </div>
    <div class="split reveal" style="align-items:start;margin-top:4rem">
      <div>
        <p class="eyebrow">Specifications</p>
        <h2 class="h-lg">The Details.</h2>
        <p class="muted" style="max-width:26rem">Plans are conceptual and may change through entitlement, plan check and construction.</p>
      </div>
      <dl class="spec-list">
{specs}
      </dl>
    </div>
  </div>
</section>

<!-- GALLERY -->
<section class="on-warm">
  <div class="wrap">
    <div class="reveal" style="display:flex;flex-wrap:wrap;align-items:end;justify-content:space-between;gap:1.5rem;margin-bottom:2.2rem">
      <div>
        <p class="eyebrow">Design Concepts</p>
        <h2 class="h-lg">Inside the Homes.</h2>
        <p class="muted" style="max-width:38rem;margin:.8rem 0 0">Organic-modern and earthy: light oak cabinetry and floors, travertine- and limestone-toned stone, soft plaster walls, matte black fixtures and layered, warm light, with a private rooftop deck for outdoor living.</p>
      </div>
      <span class="stamp">{n} conceptual renderings</span>
    </div>
    <div class="gallery reveal">
{btns}
    </div>
    <p class="footnote reveal" style="margin-top:1.4rem">Conceptual renderings for illustration only. Interiors show a shared design concept used across our Culver City SB&nbsp;684 projects; final plans, layouts, square footage, finishes, fixtures, landscaping and amenities will vary by project and home and are subject to change. Furniture and d&eacute;cor are not included.</p>
  </div>
</section>

<div class="lightbox" role="dialog" aria-modal="true" aria-label="Rendering viewer">
  <button class="lb-close" type="button" aria-label="Close viewer">&#10005;</button>
  <button class="lb-prev" type="button" aria-label="Previous image">&larr;</button>
  <img alt="">
  <button class="lb-next" type="button" aria-label="Next image">&rarr;</button>
  <span class="lb-count"></span>
</div>

<!-- CULVER CITY -->
<section class="on-dark">
  <div class="wrap">
    <div class="split reveal" style="align-items:end;margin-bottom:2.4rem">
      <div>
        <p class="eyebrow">The Location</p>
        <h2 class="h-lg">Why Culver City.</h2>
      </div>
      <p class="muted" style="max-width:34rem;margin:0">One of the most active places in Los&nbsp;Angeles County for SB&nbsp;684: multifamily-zoned blocks in the flats, strong owner-occupant demand, and a location between the Westside and Downtown. <a href="../blog/sb-684-culver-city.html" class="text-link-inline">SB&nbsp;684 in Culver City &rarr;</a></p>
    </div>
    <div class="finish-grid city-grid reveal">
{culver}
    </div>
  </div>
</section>

<!-- CTA -->
<section class="cta-band on-warm">
  <div class="wrap reveal">
    <p class="eyebrow">Investor Relationships</p>
    <h2 class="h-lg">Interested in How We Work?</h2>
    <p class="muted" style="max-width:40rem;margin:1.4rem auto 0">We develop Los Angeles residential projects alongside investors we know well, and the principals personally guarantee the project loans, never our investors. Project financials are shared privately, through each offering&rsquo;s documents.</p>
    <div class="actions">
      <a class="btn" style="border-color:var(--line-strong)" href="../contact.html#inquiry" data-schedule>Schedule an intro call</a>
      <a class="btn" style="border-color:var(--line-strong)" href="../investors.html">How we work with investors</a>
    </div>
    <p class="footnote" style="max-width:44rem;margin:2rem auto 0">This page is for informational purposes only and is not an offer to sell or a solicitation of an offer to buy any security. Target dates are estimates, not commitments. Stages reflect the project as of October 2026. See <a href="../disclosures.html">Risks &amp; Disclosures</a>.</p>
  </div>
</section>

<!-- PREV / NEXT -->
<nav class="pn-nav" aria-label="Project navigation">
  <a class="prev" href="{prev['slug']}.html"><span class="k">&larr; Previous</span><span class="n">&ldquo;{prev['name']}&rdquo;</span></a>
  <a class="next" href="{nxt['slug']}.html"><span class="k">Next &rarr;</span><span class="n">&ldquo;{nxt['name']}&rdquo;</span></a>
</nav>

</main>'''


def build():
    top, bottom = shell()
    for i, p in enumerate(PROJECTS):
        prev, nxt = PROJECTS[i - 1], PROJECTS[(i + 1) % len(PROJECTS)]
        open(f"properties/{p['slug']}.html", "w").write(head(top, p) + main_html(p, prev, nxt) + bottom)
        print("wrote", p["slug"])


if __name__ == "__main__":
    build()
