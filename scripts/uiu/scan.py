"""Turns the ruled tables in a PDF or image into cells of text.

UIU publishes some notices as normal PDFs and others as scanned pictures.
Both are handled the same way: find the ruled lines on the rendered page, take
every box between them as a cell, then read each cell from the PDF's own text,
or with Tesseract when the page has none.
"""
import os
import re
import subprocess
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

import cv2
import pymupdf
import numpy as np

DPI = 300
_SHADED = ((1.3, 150), (1.5, 150), (1.5, 165))  # blur, ink threshold


@dataclass
class Cell:
    x0: int
    y0: int
    x1: int
    y1: int
    text: str = ""
    """Every OCR reading of the cell; a single entry when the text is exact."""
    readings: list[str] = field(default_factory=list)

    @property
    def cy(self):
        return (self.y0 + self.y1) / 2

    @property
    def cx(self):
        return (self.x0 + self.x1) / 2


@dataclass
class Page:
    cells: list[Cell]
    scanned: bool
    width: int
    height: int
    above: str  # text printed over the table, such as the title
    below: str  # and under it, such as the notes


def clean(text):
    return re.sub(r"\s+", " ", text).strip()


def _deskew(gray):
    """Straightens a scan by the median tilt of its long horizontal lines."""
    ink = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 31, 12)
    # Only long strokes: searching the dots of shaded cells takes minutes.
    ink = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, DPI // 5), np.uint8))
    ink = cv2.resize(ink, None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA)
    found = cv2.HoughLinesP((ink > 60).astype(np.uint8), 1, np.pi / 1800, 200, minLineLength=gray.shape[1] // 8, maxLineGap=10)
    if found is None:
        return gray
    angles = [np.degrees(np.arctan2(y1 - y0, x1 - x0)) for x0, y0, x1, y1 in np.asarray(found).reshape(-1, 4)]
    angles = [a for a in angles if abs(a) < 5]
    if not angles or abs(np.median(angles)) < 0.03:
        return gray
    h, w = gray.shape
    turn = cv2.getRotationMatrix2D((w / 2, h / 2), float(np.median(angles)), 1)
    return cv2.warpAffine(gray, turn, (w, h), flags=cv2.INTER_CUBIC, borderValue=255)


def _find_cells(gray):
    """Returns the boxes enclosed by ruled lines, and the mask of those lines."""
    ink = cv2.adaptiveThreshold(gray, 255, cv2.ADAPTIVE_THRESH_MEAN_C, cv2.THRESH_BINARY_INV, 41, 10)
    # Longer than any letter stroke, shorter than the smallest cell side.
    across = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, DPI // 4), np.uint8))
    down = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((DPI // 6, 1), np.uint8))
    # Thickened strokes also show hairlines that a scan left faint or slightly
    # bent, but turn halftone shading into false lines, so skip shaded places.
    grey = ((gray > 90) & (gray < 225)).astype(np.float32)
    plain = (cv2.blur(grey, (DPI // 6, DPI // 6)) < 0.2).astype(np.uint8) * 255
    thick = cv2.morphologyEx(cv2.dilate(ink, np.ones((1, 3), np.uint8)), cv2.MORPH_CLOSE, np.ones((9, 1), np.uint8))
    faint = cv2.morphologyEx(cv2.bitwise_and(thick, plain), cv2.MORPH_OPEN, np.ones((DPI // 3, 1), np.uint8))
    down = cv2.bitwise_or(down, faint)
    # Bridge small gaps that scanning leaves in a line.
    across = cv2.morphologyEx(across, cv2.MORPH_CLOSE, np.ones((3, DPI // 5), np.uint8))
    down = cv2.morphologyEx(down, cv2.MORPH_CLOSE, np.ones((DPI // 5, 3), np.uint8))
    lines = cv2.dilate(cv2.bitwise_or(across, down), np.ones((5, 5), np.uint8))

    count, _, stats, _ = cv2.connectedComponentsWithStats(cv2.bitwise_not(lines), connectivity=4)
    h, w = gray.shape
    cells = []
    for x, y, cw, ch, area in stats[1:count]:
        if cw < DPI // 12 or ch < DPI // 16 or area < 0.6 * cw * ch:
            continue
        if cw > 0.95 * w or ch > 0.8 * h:  # the page around the table
            continue
        cells.append(Cell(int(x), int(y), int(x + cw), int(y + ch)))
    return cells, lines


def _tesseract(image, psm):
    ok, png = cv2.imencode(".png", image)
    done = subprocess.run(
        ["tesseract", "stdin", "stdout", "-l", "eng", "--psm", str(psm), "--dpi", "300"],
        input=png.tobytes(),
        capture_output=True,
        env={**os.environ, "OMP_THREAD_LIMIT": "1"},
        timeout=120,
    )
    if done.returncode:
        raise RuntimeError("tesseract failed: " + done.stderr.decode(errors="replace")[:300])
    return clean(done.stdout.decode())


def _read_by_ocr(gray, lines, cell, single_line, looks_wanted=3):
    """Reads one cell up to three ways, so that callers can compare the results."""
    pad = 2
    crop = gray[cell.y0 + pad : cell.y1 - pad, cell.x0 + pad : cell.x1 - pad].copy()
    crop[lines[cell.y0 + pad : cell.y1 - pad, cell.x0 + pad : cell.x1 - pad] > 0] = 255
    if crop.size == 0 or (crop < 130).sum() < 12:
        return []
    psm = 7 if single_line else 6
    # Halftone shading breaks OCR, but unlike pen strokes it blurs away.
    shaded = ((crop > 90) & (crop < 225)).mean() > 0.2
    if shaded:
        looks = [np.where(cv2.GaussianBlur(crop, (0, 0), s) < t, 0, 255).astype(np.uint8) for s, t in _SHADED]
        looks = [(cv2.GaussianBlur(look, (0, 0), 1), 1.0) for look in looks if (look == 0).sum() > 40]
    else:
        looks = [(cv2.GaussianBlur(crop, (3, 3), 0), 1.0), (cv2.GaussianBlur(crop, (3, 3), 0), 1.5), (crop, 2.0)]
    readings = []
    for image, scale in looks[-looks_wanted:]:
        image = cv2.resize(image, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC)
        image = cv2.copyMakeBorder(image, 25, 25, 25, 25, cv2.BORDER_CONSTANT, value=255)
        readings.append(_tesseract(image, psm))
    return readings


def vote(values):
    """The most common value, earliest first on a tie, or None."""
    values = [v for v in values if v is not None]
    return Counter(values).most_common(1)[0][0] if values else None


def _characters(page):
    """Yields (character, left, top, bottom) as printed, upright."""
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line["spans"]:
                for ch in span["chars"]:
                    r = pymupdf.Rect(ch["bbox"]) * page.rotation_matrix
                    yield ch["c"], r.x0, r.x1, r.y0, r.y1


def _read_text(page, cells, scale):
    """Places the PDF's own characters into the cells that contain them.

    Character by character, because UIU's PDFs run neighbouring columns
    together into one word when the text is wider than its column.
    """
    edge = DPI / 60  # half of a ruled line, which belongs to neither cell
    boxes = np.array([(c.x0 - edge, c.y0 - edge, c.x1 + edge, c.y1 + edge) for c in cells]) / scale
    found = [[] for _ in cells]
    for ch, x0, x1, y0, y1 in _characters(page):
        # A clipped letter straddles the border, so go by where it starts.
        x, y = x0 + (x1 - x0) * 0.2, (y0 + y1) / 2
        hit = np.flatnonzero((boxes[:, 0] <= x) & (x <= boxes[:, 2]) & (boxes[:, 1] <= y) & (y <= boxes[:, 3]))
        if len(hit):
            found[hit[0]].append((y, y1 - y0, x0, x1, ch))
    for cell, chars in zip(cells, found):
        rows = []
        for y, height, x0, x1, ch in sorted(chars, key=lambda c: c[0]):
            if rows and y - rows[-1][0] < height * 0.5:
                rows[-1][1].append((x0, x1, height, ch))
            else:
                rows.append((y, [(x0, x1, height, ch)]))
        text = ""
        for _, row in rows:
            text += " "
            previous = None
            for x0, x1, height, ch in sorted(row):
                if previous is not None and x0 - previous > height * 0.15:
                    text += " "
                text += ch
                previous = x1
        cell.text = clean(text)
        cell.readings = [cell.text] if cell.text else []


def read_document(data, single_line=False, looks=None):
    """Reads every page of a PDF or image.

    `looks(cell, row)` may return how many times to OCR a cell, 0 to 3, given
    the other cells on its table row. Fewer is faster.
    """
    pages = []
    with pymupdf.open(stream=data) as doc:
        if not doc.is_pdf:
            doc = pymupdf.open("pdf", doc.convert_to_pdf())
        for page in doc:
            scale = DPI / 72
            # A phone picture can claim a huge page size; keep the render sane.
            scale = min(scale, 5000 / max(page.rect.width, page.rect.height))
            pix = page.get_pixmap(matrix=pymupdf.Matrix(scale, scale), colorspace=pymupdf.csGRAY)
            gray = np.frombuffer(pix.samples, np.uint8).reshape(pix.height, pix.stride)[:, : pix.width].copy()
            scanned = len(page.get_text("words")) < 20
            if scanned:
                gray = _deskew(gray)
            cells, lines = _find_cells(gray)
            if cells and scanned:
                jobs = [(c, looks(c, row) if looks else 3) for row in _group(cells) for c in row]
                jobs = [(c, n) for c, n in jobs if n]
                with ThreadPoolExecutor(os.cpu_count() or 2) as pool:
                    results = pool.map(lambda job: _read_by_ocr(gray, lines, job[0], single_line, job[1]), jobs)
                    for (cell, _), got in zip(jobs, results):
                        cell.readings = [r for r in got if r]
                        cell.text = vote(cell.readings) or ""
            elif cells:
                _read_text(page, cells, scale)
            top = min((c.y0 for c in cells), default=pix.height)
            bottom = max((c.y1 for c in cells), default=pix.height)
            if scanned:
                above, below = (_tesseract(part, 6) if part.shape[0] > 40 else "" for part in (gray[:top], gray[bottom:]))
            else:
                words = [(w[4], (pymupdf.Rect(w[:4]) * page.rotation_matrix).y1 * scale) for w in page.get_text("words")]
                above = " ".join(w for w, y in words if y < top)
                below = " ".join(w for w, y in words if y > bottom)
            pages.append(Page(cells, scanned, pix.width, pix.height, above, below))
    return pages


def rows_of(page):
    """Groups cells that sit on the same table row, top to bottom."""
    return _group(page.cells)


def _group(cells):
    rows = []
    for cell in sorted(cells, key=lambda c: (c.cy, c.x0)):
        if rows and abs(cell.cy - np.median([c.cy for c in rows[-1]])) < DPI / 20:
            rows[-1].append(cell)
        else:
            rows.append([cell])
    return [sorted(row, key=lambda c: c.x0) for row in rows]
