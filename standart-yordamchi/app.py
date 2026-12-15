"""Standartlar bo'yicha AI-yordamchi: veb-server."""
from __future__ import annotations

import base64
import json
import os
import secrets
import shutil
import tempfile
import threading
from contextlib import asynccontextmanager
from pathlib import Path

import anthropic
from fastapi import FastAPI, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, Response, StreamingResponse
from pydantic import BaseModel

import indexer

BASE = Path(__file__).parent
DATA = Path(os.environ.get("STANDART_DATA", BASE / "data"))
DATA.mkdir(parents=True, exist_ok=True)
FILES = DATA / "files"
FILES.mkdir(exist_ok=True)

MODEL = os.environ.get("STANDART_MODEL", "claude-opus-5-5")
con = indexer.connect(DATA / "index.db")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    _resume_unfinished()
    yield


app = FastAPI(title="Standartlar bo'yicha AI-yordamchi", lifespan=lifespan)


# Parol himoyasi: APP_PASSWORD o'rnatilsa, saytga kirishda login/parol so'raladi.
APP_USER = os.environ.get("APP_USER", "admin")
APP_PASSWORD = os.environ.get("APP_PASSWORD", "")


@app.middleware("http")
async def basic_auth(request: Request, call_next):
    if not APP_PASSWORD or request.url.path == "/healthz":
        return await call_next(request)
    header = request.headers.get("authorization", "")
    if header.lower().startswith("basic "):
        try:
            user, _, pwd = base64.b64decode(header[6:]).decode("utf-8").partition(":")
        except (ValueError, UnicodeDecodeError):
            user, pwd = "", ""
        if secrets.compare_digest(user.encode(), APP_USER.encode()) and secrets.compare_digest(
            pwd.encode(), APP_PASSWORD.encode()
        ):
            return await call_next(request)
    return Response(
        "Kirish uchun login va parol kerak", status_code=401,
        headers={"WWW-Authenticate": 'Basic realm="Standartlar yordamchisi", charset="UTF-8"'},
    )


@app.get("/healthz")
def healthz():
    return {"ok": True}


def _resume_unfinished() -> None:
    """Server to'xtab qolganda chala qolgan indekslashni qayta boshlaydi."""
    for doc in indexer.list_documents(con):
        if doc["status"] == "indexing" and (FILES / doc["name"]).exists():
            with con:
                con.execute("DELETE FROM chunks WHERE doc_id = ?", (doc["id"],))
            threading.Thread(
                target=_index_in_background, args=(doc["id"], FILES / doc["name"]), daemon=True
            ).start()

_client: anthropic.Anthropic | None = None


def client() -> anthropic.Anthropic | None:
    """API kaliti sozlanmagan bo'lsa None qaytaradi (ilova faqat qidiruv rejimida ishlaydi)."""
    global _client
    if _client is None:
        try:
            c = anthropic.Anthropic()
        except TypeError:
            return None
        if not (c.api_key or c.auth_token or getattr(c, "credentials", None)):
            return None  # kalit ham, `ant auth login` profili ham yo'q
        _client = c
    return _client


SYSTEM_PROMPT = """Sen metrologiya, standartlashtirish va sertifikatlash bo'yicha mutaxassis yordamchisan.
Foydalanuvchi laboratoriya yoki korxona xodimi. Savollarga FAQAT berilgan manbalar (standartlar,
yo'riqnomalar, ichki hujjatlar parchalari) asosida javob ber.

Qoidalar:
- Har bir da'vodan keyin manba raqamini kvadrat qavsda yoz, masalan: [2]. Kerak bo'lsa, hujjatdagi
  band raqamini ham ko'rsat (masalan, "5.3-band").
- Agar manbalarda javob bo'lmasa yoki to'liq bo'lmasa, buni ochiq ayt va qaysi hujjatni yuklash
  kerakligini taklif qil. O'zingdan standart raqami, band yoki son o'ylab topma.
- Raqamlar, chegaraviy qiymatlar, xatoliklar, muddatlar va birliklarni manbadagidek aniq keltir.
- Foydalanuvchi qaysi tilda yozsa (o'zbek lotin/kirill yoki rus), o'sha tilda javob ber.
- Ba'zi manbalar skaner qilingan sahifalardan OCR orqali olingan, ularda harf xatolari bo'lishi
  mumkin. Ma'noni kontekstdan tikla, lekin raqamni aniq o'qib bo'lmasa, buni aytib, sahifani
  asl hujjatdan tekshirishni tavsiya qil.
- Javob qisqa va amaliy bo'lsin: avval to'g'ridan-to'g'ri javob, keyin kerakli tafsilotlar."""

KEYWORDS_SCHEMA = {
    "type": "object",
    "properties": {
        "terms": {
            "type": "array",
            "items": {"type": "string"},
            "description": "Qidiruv uchun 5-15 ta qisqa kalit so'z yoki ibora",
        }
    },
    "required": ["terms"],
    "additionalProperties": False,
}


def expand_terms(question: str) -> list[str]:
    """Savoldan qidiruv so'zlarini AI bilan tuzadi (o'zbek, rus, ingliz atamalari)."""
    terms = indexer.simple_terms(question)
    if client() is None:
        return terms
    try:
        resp = client().messages.create(
            model=MODEL,
            max_tokens=2000,
            output_config={
                "effort": "low",
                "format": {"type": "json_schema", "schema": KEYWORDS_SCHEMA},
            },
            messages=[{
                "role": "user",
                "content": (
                    "Quyidagi savol bo'yicha standartlar matnidan qidirish uchun kalit so'zlar ber. "
                    "O'zbekcha (lotin va kirill), ruscha va inglizcha atamalarni, sinonimlarni, "
                    "o'lchash asbobi turlarini va standart raqamlarini (agar aytilgan bo'lsa) qo'sh. "
                    "So'zlarni so'z o'zagi ko'rinishida yoz (masalan, 'поверк', 'qiyosla', 'манометр').\n\n"
                    f"Savol: {question}"
                ),
            }],
        )
        if resp.stop_reason != "refusal":
            text = next((b.text for b in resp.content if b.type == "text"), "")
            terms += json.loads(text).get("terms", [])
    except Exception:  # noqa: BLE001 - AI ishlamasa ham oddiy qidiruv davom etadi
        pass
    return terms


def page_label(page: int) -> str:
    return "tavsif (veb-sahifa)" if page == 0 else f"{page}-sahifa"


class Question(BaseModel):
    question: str


@app.get("/")
def index():
    return FileResponse(BASE / "static" / "index.html")


@app.get("/api/documents")
def documents():
    return indexer.list_documents(con)


def _index_in_background(doc_id: int, path: Path) -> None:
    worker_con = indexer.connect(DATA / "index.db")  # har bir oqimga alohida ulanish
    try:
        indexer.index_document(worker_con, doc_id, path)
    except Exception:  # noqa: BLE001 - xato hujjat holatiga yozilgan
        pass
    finally:
        worker_con.close()


@app.post("/api/documents")
async def upload(files: list[UploadFile]):
    results = []
    for f in files:
        name = Path(f.filename or "hujjat").name
        if Path(name).suffix.lower() not in indexer.SUPPORTED:
            results.append({"name": name, "error": "Format qo'llab-quvvatlanmaydi"})
            continue
        target = FILES / name
        with tempfile.NamedTemporaryFile(delete=False, suffix=target.suffix, dir=FILES) as tmp:
            shutil.copyfileobj(f.file, tmp)
        Path(tmp.name).replace(target)
        doc_id = indexer.register_document(con, name)
        # Katta skaner hujjatlar OCR'i bir necha daqiqa oladi, shuning uchun fonda bajariladi
        threading.Thread(target=_index_in_background, args=(doc_id, target), daemon=True).start()
        results.append({"id": doc_id, "name": name, "status": "indexing"})
    return results


@app.get("/api/status")
def status():
    return {
        "ai": client() is not None,
        "ocr": indexer.ocr_available(),
        "model": MODEL,
    }


@app.delete("/api/documents/{doc_id}")
def remove(doc_id: int):
    row = con.execute("SELECT name FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Hujjat topilmadi")
    with con:
        indexer.delete_document(con, doc_id)
    (FILES / row[0]).unlink(missing_ok=True)
    return {"ok": True}


@app.get("/api/files/{name}")
def get_file(name: str):
    path = FILES / Path(name).name
    if not path.exists():
        raise HTTPException(404)
    return FileResponse(path)


@app.post("/api/search")
def search_only(q: Question):
    """AI'siz, faqat matnli qidiruv (API kaliti bo'lmasa ham ishlaydi)."""
    return indexer.search(con, indexer.simple_terms(q.question), limit=20)


@app.post("/api/ask")
def ask(q: Question):
    question = q.question.strip()
    if not question:
        raise HTTPException(400, "Savol bo'sh")

    def events():
        def emit(obj):
            return json.dumps(obj, ensure_ascii=False) + "\n"

        sources = indexer.search(con, expand_terms(question), limit=12)
        yield emit({"type": "sources", "sources": sources})
        if not sources:
            yield emit({"type": "text", "text": (
                "Yuklangan hujjatlarda bu savolga mos parcha topilmadi. "
                "Savolni boshqacha so'zlar bilan yozib ko'ring yoki kerakli standartni yuklang."
            )})
            return

        if client() is None:
            yield emit({"type": "error", "error": (
                "AI ulanmagan (ANTHROPIC_API_KEY o'rnatilmagan). Quyida savolga mos parchalar keltirildi."
            )})
            return

        context = "\n\n".join(
            f"[{i}] Hujjat: {s['document']}, {page_label(s['page'])}\n{s['text']}"
            for i, s in enumerate(sources, start=1)
        )
        try:
            with client().beta.messages.stream(
                model=MODEL,
                max_tokens=16000,
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                output_config={"effort": "medium"},
                system=SYSTEM_PROMPT,
                messages=[{
                    "role": "user",
                    "content": f"<manbalar>\n{context}\n</manbalar>\n\nSavol: {question}",
                }],
            ) as stream:
                for text in stream.text_stream:
                    yield emit({"type": "text", "text": text})
                final = stream.get_final_message()
            if final.stop_reason == "refusal":
                yield emit({"type": "error", "error": "AI bu savolga javob berishdan bosh tortdi."})
            elif final.stop_reason == "max_tokens":
                yield emit({"type": "text", "text": "\n\n…(javob uzunligi chegarasiga yetdi)"})
        except anthropic.AuthenticationError:
            yield emit({"type": "error", "error": "API kaliti noto'g'ri yoki o'rnatilmagan (ANTHROPIC_API_KEY)."})
        except anthropic.RateLimitError:
            yield emit({"type": "error", "error": "So'rovlar limiti oshdi, birozdan keyin qayta urinib ko'ring."})
        except anthropic.APIConnectionError:
            yield emit({"type": "error", "error": "Internetga ulanib bo'lmadi."})
        except anthropic.APIStatusError as e:
            yield emit({"type": "error", "error": f"API xatosi ({e.status_code}): {e.message}"})

    return StreamingResponse(events(), media_type="application/x-ndjson")
