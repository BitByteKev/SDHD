"""Update the static site menus, or use --check to report out-of-date pages."""

import argparse
import re
from html import escape
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MENU = re.compile(r'(<nav class="nav-links" id="navLinks">).*?(\n      </nav>)', re.S)
SECTION_LINKS = {
    "how-it-works": ("How It Works", "Cómo Funciona"),
    "services": ("Services", "Servicios"),
}


def section_order(homepage):
    # Each language has its own homepage layout. Fail if a linked section is missing.
    ids = re.findall(r'<section\b[^>]*\sid="([^"]+)"', homepage.read_text(encoding="utf-8"))
    return sorted(SECTION_LINKS, key=ids.index)


def menu_links(route, has_contact, sections):
    spanish = route == "/es/"
    home = "" if route in ("/", "/es/") else "/"
    entries = [(home + "#" + section, *SECTION_LINKS[section], "") for section in sections]
    entries += [
        ("/demolition-services/", "General Demolition", "Demolición general", ""),
        ("/gallery/", "Our Work", "Nuestro trabajo", ""),
        ("/reviews/", "Reviews", "Reseñas", ""),
        ("/blog/", "Blog", "Blog", ""),
        ("tel:+16198414193", "(619) 841-4193", "(619) 841-4193", ' class="nav-phone"'),
        ("#contact" if has_contact else "/#contact", "Get Free Quote", "Cotización Gratis", ' class="nav-cta"'),
    ]
    links = []
    for href, english, translation, attrs in entries:
        if href == route:
            attrs += ' class="active" aria-current="page"'
        elif href == "/blog/" and route.startswith("/blog/"):
            attrs += ' class="active" aria-current="location"'
        label = translation if spanish else english
        links.append(f'<a href="{href}"{attrs}>{escape(label)}</a>')
    if spanish:
        links.append('<a href="/" class="nav-lang" hreflang="en" lang="en" aria-label="Switch to English">EN</a>')
    else:
        links.append('<a href="/es/" class="nav-lang" hreflang="es" lang="es" aria-label="Cambiar a Español">Español</a>')
    return "".join("\n        " + link for link in links)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    stale = []
    english_sections = section_order(ROOT / "index.html")
    spanish_sections = section_order(ROOT / "es/index.html")
    for path in sorted(ROOT.rglob("index.html")):
        relative = path.relative_to(ROOT)
        if any(part.startswith(".") for part in relative.parts):
            continue
        route = "/" + "".join(part + "/" for part in relative.parts[:-1])
        with path.open(encoding="utf-8", newline="") as source:
            original = source.read()
        sections = spanish_sections if route == "/es/" else english_sections
        links = menu_links(route, 'id="contact"' in original, sections)
        updated, count = MENU.subn(lambda m: m[1] + links + m[2], original)
        if count != 1:
            raise ValueError(f"Expected one main navigation in {relative}, found {count}")
        if updated != original:
            stale.append(str(relative))
            if not args.check:
                path.write_text(updated, encoding="utf-8")
    if stale and args.check:
        parser.exit(1, "Outdated navigation in " + ", ".join(stale) + "\n")


if __name__ == "__main__":
    main()
