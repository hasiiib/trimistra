"""Finds the notices and files on UIU's websites."""
import hashlib
import html
import json
import re
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from functools import total_ordering

CSE = "https://cse.uiu.ac.bd"
DS = "https://datascience.uiu.ac.bd"
MAIN = "https://www.uiu.ac.bd"
SEASONS = ("Spring", "Summer", "Fall")
FILE = re.compile(r"\.(?:pdf|png|jpe?g|webp|xlsx?|docx?|csv)$", re.I)
_TERM = re.compile(r"(Spring|Summer|Fall)[\s_,\-–]*(?:trimester[\s_,\-–]*)?(20\d{2}|\d{2})(?!\d)", re.I)


@total_ordering
@dataclass(frozen=True)
class Term:
    year: int
    season: int

    @classmethod
    def find(cls, text):
        """The trimester named in a title or file name, or None."""
        m = _TERM.search(html.unescape(text or "").replace("%20", " "))
        if not m:
            return None
        year = int(m[2]) if len(m[2]) == 4 else 2000 + int(m[2])
        return cls(year, [s.lower() for s in SEASONS].index(m[1].lower()))

    def __str__(self):
        return f"{SEASONS[self.season]} {self.year}"

    def __lt__(self, other):
        return (self.year, self.season) < (other.year, other.season)


@dataclass
class Notice:
    title: str
    url: str
    published: str
    term: Term
    files: list[str] = field(default_factory=list)
    body: str = ""


def fetch(url, attempts=3):
    host = urllib.parse.urlsplit(url).hostname or ""
    if not (host == "uiu.ac.bd" or host.endswith(".uiu.ac.bd")):
        raise ValueError(f"not a UIU address: {url}")
    url = urllib.parse.quote(url, safe=":/?&=%,+~@!$'()*;#[]")
    request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (compatible; notice-reader)"})
    for attempt in range(attempts):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                data = response.read(40_000_001)
            if len(data) > 40_000_000:
                raise ValueError(f"{url} is too large")
            return data
        except urllib.error.HTTPError as error:
            if error.code < 500 or attempt == attempts - 1:
                raise
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            if attempt == attempts - 1:
                raise
        time.sleep(5 * (attempt + 1))


def _api(site, kind, **query):
    return json.loads(fetch(f"{site}/wp-json/wp/v2/{kind}?{urllib.parse.urlencode(query)}"))


def fingerprint(*parts):
    return hashlib.sha256(b"\0".join(p if isinstance(p, bytes) else p.encode() for p in parts)).hexdigest()[:16]


def notices(site):
    """The latest notices that name a trimester, newest first."""
    found = []
    for item in _api(site, "notice", per_page=100, _fields="date,link,title,content"):
        title = html.unescape(item["title"]["rendered"])
        body = item["content"]["rendered"]
        links = [html.unescape(u) for u in re.findall(r"(?:href|src)=[\"']([^\"']+)", body)]
        files = [u for u in links if FILE.search(urllib.parse.urlsplit(u).path) and "uiu.ac.bd" in u]
        term = Term.find(title) or next(filter(None, map(Term.find, files)), None)
        if term:
            found.append(Notice(title, item["link"], item["date"], term, list(dict.fromkeys(files)), body))
    return sorted(found, key=lambda n: n.published, reverse=True)


def uploads(site, word):
    """Uploaded files whose name contains a word. Some are never put in a notice."""
    found = []
    for item in _api(site, "media", search=word, per_page=30, _fields="date,source_url"):
        url = item["source_url"]
        name = urllib.parse.unquote(url.rsplit("/", 1)[-1])
        term = Term.find(name)
        if term and re.search(r"\.(?:pdf|xlsx?|docx?|csv)$", name, re.I):
            found.append(Notice(name, url, item["date"], term, [url]))
    return found
