"""Preview sitemap URLs for a change date, or submit them after deployment."""

import argparse
import json
from datetime import date
from pathlib import Path
from urllib.request import Request, urlopen
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
HOST = "sdhaulinganddemo.com"
BASE = f"https://{HOST}/"
NS = "{http://www.sitemaps.org/schemas/sitemap/0.9}"


def changed_urls(xml, change_date):
    return [
        entry.findtext(NS + "loc")
        for entry in ElementTree.fromstring(xml).findall(NS + "url")
        if entry.findtext(NS + "lastmod") == change_date
    ]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("date", type=date.fromisoformat, help="sitemap lastmod (YYYY-MM-DD)")
    parser.add_argument("--submit", action="store_true", help="verify the live sitemap and send the batch")
    args = parser.parse_args()
    change_date = args.date.isoformat()
    urls = changed_urls((ROOT / "sitemap.xml").read_bytes(), change_date)
    if not urls:
        parser.exit(1, f"No pages dated {change_date} in the local sitemap.\n")
    if not args.submit:
        print("\n".join(urls))
        return

    with urlopen(BASE + "sitemap.xml", timeout=20) as response:
        live_urls = changed_urls(response.read(), change_date)
    if not set(urls).issubset(live_urls):
        parser.exit(1, "The updated sitemap is not live for every URL in this batch.\n")

    key_file = ROOT / "bb5e4485812c226eceafb4f4b74f1286.txt"
    key = key_file.read_text().strip()
    key_url = BASE + key_file.name
    with urlopen(key_url, timeout=20) as response:
        if response.read().decode().strip() != key:
            parser.exit(1, "The published IndexNow key differs from the local key.\n")

    payload = {"host": HOST, "key": key, "keyLocation": key_url, "urlList": urls}
    request = Request("https://api.indexnow.org/indexnow", data=json.dumps(payload).encode(),
                      headers={"Content-Type": "application/json; charset=utf-8"})
    with urlopen(request, timeout=30) as response:
        print(f"IndexNow returned HTTP {response.status} for {len(urls)} URLs.")


if __name__ == "__main__":
    main()
