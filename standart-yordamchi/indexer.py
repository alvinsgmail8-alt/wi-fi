"""Hujjatlarni o'qish, bo'laklarga ajratish va SQLite FTS5 qidiruv indeksiga yozish."""
from __future__ import annotations

import html as html_lib
import io
import os
import re
import shutil
import sqlite3
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable

from docx import Document
from PIL import Image, ImageFile
from pypdf import PdfReader

ImageFile.LOAD_TRUNCATED_IMAGES = True
# Har bir tesseract jarayoni bitta yadroda ishlasin: parallel jarayonlar o'z oqimlari bilan
# protsessorni talashib, OCR'ni yuzlab marta sekinlashtiradi.
os.environ.setdefault("OMP_THREAD_LIMIT", "1")
OCR_LANGS = os.environ.get("STANDART_OCR_LANGS", "rus+uzb+uzb_cyrl+eng")
# Konteynerlarda os.cpu_count() butun serverning yadrolarini ko'rsatadi: ko'p parallel tesseract
# xotirani to'ldirib, jarayonni o'ldiradi. Shuning uchun standart qiymat kichik.
OCR_WORKERS = max(1, int(os.environ.get("OCR_WORKERS", "2")))
OCR_PAGE_TIMEOUT = 180  # soniya; bitta "og'ir" sahifa butun hujjatni to'xtatib qo'ymasin
_OCR_POOL = ThreadPoolExecutor(OCR_WORKERS)  # barcha hujjatlar uchun umumiy navbat
ProgressFn = Callable[[int, int], None]

CHUNK_CHARS = 1200   # bitta bo'lak hajmi (belgi)
CHUNK_OVERLAP = 200  # bo'laklar orasidagi ustma-ust qism

_APOSTROPHES = str.maketrans({c: "'" for c in "‘’ʻʼ`´"})


def normalize(text: str) -> str:
    """O‘zbekcha apostrof variantlarini va bo'shliqlarni bir xil ko'rinishga keltiradi."""
    text = text.translate(_APOSTROPHES)
    text = re.sub("\u00ad\\s*", "", text)  # yumshoq tire (soft hyphen) bilan bo'lingan so'zlar
    text = re.sub(r"(\w)[-‐]\s*\n\s*(\w)", r"\1\2", text)  # "на-\nпряжение" -> "напряжение"
    text = re.sub(r"\S+", _fix_mixed_script, text)
    text = re.sub(r"[ \t\r\f\v]+", " ", text)
    return re.sub(r"\n\s*\n+", "\n", text).strip()


# OCR ruscha matnda kirill harfini lotincha o'xshashi bilan almashtirib yuboradi ("Ha" = "на")
_LAT2CYR = str.maketrans("ABCEHKMOPTXaceopxy", "АВСЕНКМОРТХасеорху")
_CYR = re.compile(r"[а-яёА-ЯЁ]")
_LAT = re.compile(r"[a-zA-Z]")
_LOOKALIKE_ONLY = re.compile(r"[ABCEHKMOPTXaceopxy]+")


def _fix_mixed_script(m: re.Match) -> str:
    word = m.group(0)
    if _CYR.search(word) and _LAT.search(word):
        letters = re.sub(r"[^\w]", "", word)
        if _LOOKALIKE_ONLY.fullmatch(re.sub(r"[а-яёА-ЯЁ\d_]", "", letters) or "x"):
            return word.translate(_LAT2CYR)  # aralash so'z: lotin "o'xshash"larni kirillga
    elif _LOOKALIKE_ONLY.fullmatch(word) and len(word) <= 3 and word not in ("A", "B", "C", "OK"):
        return word.translate(_LAT2CYR)  # "Ha", "He", "pe" kabi qisqa so'zlar
    return word


def connect(db_path: Path) -> sqlite3.Connection:
    con = sqlite3.connect(db_path, check_same_thread=False, timeout=30)
    con.execute("PRAGMA journal_mode = WAL")  # fonda indekslash paytida qidiruv bloklanmaydi
    con.executescript(
        """
        CREATE TABLE IF NOT EXISTS documents (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL UNIQUE,
            pages INTEGER NOT NULL,
            chars INTEGER NOT NULL,
            status TEXT NOT NULL DEFAULT 'ready',   -- indexing | ready | error
            progress TEXT NOT NULL DEFAULT '',
            ocr_pages INTEGER NOT NULL DEFAULT 0,
            added_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
        );
        -- trigram: so'z qo'shimchalari ko'p tillarda (o'zbek, rus) qism-so'z bo'yicha topadi
        CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
            text, doc_id UNINDEXED, page UNINDEXED, tokenize = 'trigram'
        );
        """
    )
    return con


SUPPORTED = (".pdf", ".docx", ".txt", ".md", ".mht", ".mhtml", ".html", ".htm",
             ".png", ".jpg", ".jpeg", ".gif", ".tif", ".tiff")


def ocr_available() -> bool:
    return shutil.which("tesseract") is not None


def ocr_image(img: Image.Image) -> str:
    import pytesseract

    img.info.pop("transparency", None)  # skaner GIF'larida shaffoflik matnni "yo'q" qilib yuboradi
    img = img.convert("L")
    img.info.clear()
    if img.width < 1200:  # kichik rasmlarni kattalashtirish OCR sifatini oshiradi
        k = 1600 / img.width
        img = img.resize((int(img.width * k), int(img.height * k)), Image.LANCZOS)
    try:
        return pytesseract.image_to_string(img, lang=OCR_LANGS, timeout=OCR_PAGE_TIMEOUT)
    except RuntimeError:  # vaqt chegarasi: sahifani o'tkazib yuboramiz
        return ""


def _ocr_many(loaders: list[Callable[[], Image.Image]], progress: ProgressFn | None) -> list[str]:
    """Rasmlarni parallel OCR qiladi (tesseract alohida jarayon, shuning uchun oqimlar yetarli)."""
    if not ocr_available():
        raise RuntimeError(
            "Hujjat skaner qilingan (rasm), uni o'qish uchun Tesseract OCR o'rnatilmagan. "
            "README'dagi o'rnatish bo'limiga qarang."
        )
    out: list[str] = [""] * len(loaders)
    done = 0
    futures = {_OCR_POOL.submit(lambda f=f: ocr_image(f())): i for i, f in enumerate(loaders)}
    for fut in futures:
        out[futures[fut]] = normalize(fut.result())
        done += 1
        if progress:
            progress(done, len(loaders))
    return out


class Extracted:
    def __init__(self, pages: list[str], ocr_pages: int = 0, first_page: int = 1):
        self.pages, self.ocr_pages, self.first_page = pages, ocr_pages, first_page


def extract(path: Path, progress: ProgressFn | None = None) -> Extracted:
    """Faylni sahifalar ro'yxatiga aylantiradi. Matni yo'q sahifalar OCR qilinadi."""
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return _extract_pdf(path, progress)
    if suffix in (".mht", ".mhtml"):
        return _extract_mht(path, progress)
    if suffix in (".html", ".htm"):
        return Extracted(_split_pseudo_pages(html_to_text(_decode(path.read_bytes()))))
    if suffix in (".png", ".jpg", ".jpeg", ".gif", ".tif", ".tiff"):
        return Extracted(_ocr_many([lambda: Image.open(path)], progress), ocr_pages=1)
    if suffix == ".docx":
        doc = Document(str(path))
        parts = [p.text for p in doc.paragraphs]
        for table in doc.tables:
            for row in table.rows:
                parts.append(" | ".join(cell.text for cell in row.cells))
        return Extracted(_split_pseudo_pages(normalize_lines(parts)))
    if suffix in (".txt", ".md"):
        return Extracted(_split_pseudo_pages(normalize_lines(_decode(path.read_bytes()).splitlines())))
    raise ValueError(f"Qo'llab-quvvatlanmaydigan format: {suffix}")


def _decode(raw: bytes) -> str:
    for enc in ("utf-8", "cp1251"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def html_to_text(h: str) -> str:
    h = re.sub(r"(?is)<(script|style|noscript|svg)\b.*?</\1>", " ", h)
    h = re.sub(r"(?i)<br\s*/?>|</(p|div|li|tr|h[1-6])>", "\n", h)
    h = re.sub(r"<[^>]+>", " ", h)
    return normalize(html_lib.unescape(h))


def _extract_pdf(path: Path, progress: ProgressFn | None) -> Extracted:
    reader = PdfReader(str(path))
    pages = [normalize(p.extract_text() or "") for p in reader.pages]
    empty = [i for i, t in enumerate(pages) if len(t) < 40]
    if empty and ocr_available():
        import pypdfium2 as pdfium

        pdf = pdfium.PdfDocument(str(path))

        lock = threading.Lock()  # pdfium bir vaqtda faqat bitta oqimda ishlaydi

        def loader(i: int) -> Callable[[], Image.Image]:
            def render() -> Image.Image:
                with lock:
                    return pdf[i].render(scale=200 / 72).to_pil()
            return render

        texts = _ocr_many([loader(i) for i in empty], progress)
        for i, t in zip(empty, texts):
            pages[i] = t
        return Extracted(pages, ocr_pages=len(empty))
    return Extracted(pages)


def _mht_parts(data: bytes) -> list[tuple[dict, bytes]]:
    """MHT'ni baytlar darajasida ajratadi (email moduli 'binary' qismlarni buzadi)."""
    m = re.search(rb'boundary="?([^"\r\n;]+)', data[:20000])
    if not m:
        raise ValueError("MHT fayl tuzilishi tanilmadi")
    parts = []
    for chunk in data.split(b"--" + m.group(1)):
        sep = chunk.find(b"\r\n\r\n")
        nl = 4
        if sep < 0:
            sep, nl = chunk.find(b"\n\n"), 2
        if sep < 0:
            continue
        headers = {}
        for line in chunk[:sep].decode("latin-1").splitlines():
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()
        body = chunk[sep + nl :]
        if body.endswith(b"\r\n"):
            body = body[:-2]
        enc = headers.get("content-transfer-encoding", "").lower()
        if enc == "base64":
            import base64

            body = base64.b64decode(body)
        elif enc == "quoted-printable":
            import quopri

            body = quopri.decodestring(body)
        parts.append((headers, body))
    return parts


def _extract_mht(path: Path, progress: ProgressFn | None) -> Extracted:
    parts = _mht_parts(path.read_bytes())
    texts = [html_to_text(_decode(b)) for h, b in parts if "text/html" in h.get("content-type", "")]
    intro = max(texts, key=len, default="")

    # Sahifa rasmlari: katta (A4 ga o'xshash) rasmlar, fayl nomidagi raqam bo'yicha tartiblanadi
    pages_img = []
    for order, (h, b) in enumerate(parts):
        if not h.get("content-type", "").startswith("image/"):
            continue
        try:
            w, hgt = Image.open(io.BytesIO(b)).size
        except Exception:  # noqa: BLE001
            continue
        if hgt >= 900 and hgt > w:
            name = h.get("content-location", "").rsplit("/", 1)[-1]
            num = re.match(r"(\d+)\.", name)
            pages_img.append((int(num.group(1)) if num else 10_000 + order, b))
    pages_img.sort(key=lambda x: x[0])

    if not pages_img:
        return Extracted(_split_pseudo_pages(intro))
    texts = _ocr_many([lambda b=b: Image.open(io.BytesIO(b)) for _, b in pages_img], progress)
    # 0-"sahifa" = veb-sahifadagi tavsif (nomi, kuchga kirish sanasi, qo'llanish sohasi)
    return Extracted([intro[:6000]] + texts, ocr_pages=len(texts), first_page=0)


def extract_pages(path: Path) -> list[str]:
    return extract(path).pages


def normalize_lines(lines: list[str]) -> str:
    return "\n".join(n for n in (normalize(line) for line in lines) if n)


def _split_pseudo_pages(text: str, size: int = 3000) -> list[str]:
    return [text[i : i + size] for i in range(0, len(text), size)] or [""]


def chunk_page(text: str) -> list[str]:
    if len(text) <= CHUNK_CHARS:
        return [text] if text.strip() else []
    chunks, start = [], 0
    while start < len(text):
        end = min(start + CHUNK_CHARS, len(text))
        if end < len(text):  # gap chegarasida kesishga harakat qilamiz
            cut = max(text.rfind(". ", start, end), text.rfind("\n", start, end))
            if cut > start + CHUNK_CHARS // 2:
                end = cut + 1
        chunks.append(text[start:end].strip())
        if end >= len(text):
            break
        start = end - CHUNK_OVERLAP
    return [c for c in chunks if c]


def register_document(con: sqlite3.Connection, name: str) -> int:
    """Hujjatni 'indexing' holatida ro'yxatga oladi (eski nusxasi bo'lsa o'chiriladi)."""
    with con:
        old = con.execute("SELECT id FROM documents WHERE name = ?", (name,)).fetchone()
        if old:
            delete_document(con, old[0])
        return con.execute(
            "INSERT INTO documents (name, pages, chars, status, progress) VALUES (?, 0, 0, 'indexing', 'navbatda')",
            (name,),
        ).lastrowid


def index_document(con: sqlite3.Connection, doc_id: int, path: Path) -> dict:
    def progress(done: int, total: int) -> None:
        with con:
            con.execute(
                "UPDATE documents SET progress = ? WHERE id = ?",
                (f"OCR: {done}/{total} sahifa", doc_id),
            )

    try:
        ex = extract(path, progress)
        total_chars = sum(len(p) for p in ex.pages)
        n = 0
        with con:
            for page_no, page_text in enumerate(ex.pages, start=ex.first_page):
                for chunk in chunk_page(page_text):
                    con.execute(
                        "INSERT INTO chunks (text, doc_id, page) VALUES (?, ?, ?)",
                        (chunk, doc_id, page_no),
                    )
                    n += 1
            status, note = "ready", ""
            if total_chars < 50 * max(len(ex.pages), 1):
                note = "Matn deyarli topilmadi: fayl rasm bo'lishi mumkin, OCR'ni tekshiring."
            con.execute(
                "UPDATE documents SET pages = ?, chars = ?, ocr_pages = ?, status = ?, progress = ? WHERE id = ?",
                (len(ex.pages), total_chars, ex.ocr_pages, status, note, doc_id),
            )
        return {"id": doc_id, "pages": len(ex.pages), "chars": total_chars, "chunks": n, "ocr_pages": ex.ocr_pages}
    except Exception as e:  # noqa: BLE001 - xatoni hujjat holatiga yozamiz
        with con:
            con.execute("DELETE FROM chunks WHERE doc_id = ?", (doc_id,))
            con.execute(
                "UPDATE documents SET status = 'error', progress = ? WHERE id = ?", (str(e)[:500], doc_id)
            )
        raise


def add_document(con: sqlite3.Connection, path: Path, name: str | None = None) -> dict:
    name = name or path.name
    doc_id = register_document(con, name)
    info = index_document(con, doc_id, path)
    return {"name": name, **info}


def delete_document(con: sqlite3.Connection, doc_id: int) -> None:
    con.execute("DELETE FROM chunks WHERE doc_id = ?", (doc_id,))
    con.execute("DELETE FROM documents WHERE id = ?", (doc_id,))


def list_documents(con: sqlite3.Connection) -> list[dict]:
    rows = con.execute(
        "SELECT id, name, pages, chars, status, progress, ocr_pages, added_at FROM documents ORDER BY name"
    ).fetchall()
    keys = ("id", "name", "pages", "chars", "status", "progress", "ocr_pages", "added_at")
    return [dict(zip(keys, r)) for r in rows]


def _fts_query(terms: list[str]) -> str | None:
    cleaned = []
    for t in terms:
        t = normalize(t).replace('"', " ").strip()
        if len(t) >= 3:  # trigram 3 belgidan qisqa so'zni qidira olmaydi
            cleaned.append(f'"{t}"')
    return " OR ".join(dict.fromkeys(cleaned)) or None


def search(con: sqlite3.Connection, terms: list[str], limit: int = 12) -> list[dict]:
    query = _fts_query(terms)
    if not query:
        return []
    rows = con.execute(
        """
        SELECT chunks.text, chunks.page, documents.name, bm25(chunks) AS score
        FROM chunks JOIN documents ON documents.id = chunks.doc_id
        WHERE chunks MATCH ? AND documents.status = 'ready'
        ORDER BY score
        LIMIT ?
        """,
        (query, limit),
    ).fetchall()
    return [{"text": r[0], "page": r[1], "document": r[2]} for r in rows]


# AI ulanmagan paytda ham o'zbekcha savol ruscha standartdan topilishi uchun atamalar lug'ati.
# Kalit — o'zbekcha so'z o'zagi, qiymati — ruscha so'z o'zaklari (trigram qidiruv uchun).
GLOSSARY = {
    "qochqin tok": ["ток утечк"], "qochqin": ["утечк"], "elektr mustahkam": ["электрическ прочност", "прочност изоляц"],
    "izolyats": ["изоляц"], "harorat": ["температур"], "qizish": ["нагрев", "превышение температур"],
    "chulg'am": ["обмот"], "kuchlanish": ["напряжен"], "tok": ["ток"], "quvvat": ["мощност"],
    "qarshilik": ["сопротивлен"], "yerga ulash": ["заземлен"], "yerga": ["заземлен"],
    "markirovka": ["маркировк"], "belgi": ["маркировк", "символ"], "yo'riqnoma": ["инструкц"],
    "sinov": ["испытан"], "sina": ["испытан"], "o'lcha": ["измерен"], "qiyosla": ["поверк"],
    "kalibrla": ["калибровк"], "xatolik": ["погрешност"], "aniqlik": ["точност"], "namlik": ["влаг", "влажност"],
    "suv": ["вод", "влаг"], "chang": ["пыл"], "yong'in": ["пожар", "огнестойк", "воспламен"],
    "issiqqa chidam": ["теплостойк"], "mexanik mustahkam": ["механическ прочност"], "shnur": ["шнур"],
    "kabel": ["кабел", "шнур питания"], "vilka": ["вилк"], "kalit": ["выключател"], "motor": ["двигател"],
    "dvigatel": ["двигател"], "batareya": ["батаре", "аккумулятор"], "akkumulyator": ["аккумулятор"],
    "radiatsiya": ["излучен"], "zaharl": ["токсичн"], "qisqa tutashuv": ["короткое замыкан"],
    "ortiqcha yuklan": ["перегрузк"], "anormal": ["ненормальн"], "barqaror": ["устойчивост"],
    "shikastlan": ["повреждени", "травм"], "bolalar": ["дет"], "qo'llanish soha": ["область применен"],
    "atama": ["термин", "определен"], "ta'rif": ["определен"], "klass": ["класс"], "sinf": ["класс"],
    "himoya": ["защит"], "korpus": ["корпус", "оболочк"], "qism": ["част"], "talab": ["требован"],
    "sertifikat": ["сертификат", "соответстви"], "muvofiqlik": ["соответстви"], "standart": ["стандарт"],
}


def simple_terms(question: str) -> list[str]:
    """AI ishlatilmaganda: savoldagi so'zlar + lug'atdan ruscha tarjimalar."""
    norm = normalize(question).lower()
    words = re.findall(r"[\w'.-]+", norm)
    stop = {"qaysi", "qanday", "nima", "uchun", "bilan", "bo'yicha", "kerak", "qancha", "qilinadi",
            "какой", "какая", "какие", "для", "что", "как"}
    terms = [w for w in words if len(w) >= 3 and w not in stop]
    for uz, ru in GLOSSARY.items():
        if uz in norm:
            terms += ru
    return terms
