"""AI provayderlari: Gemini (bepul tarif) va Claude. Ilova qaysi kalit berilganiga qarab tanlaydi.

AI_PROVIDER=gemini|claude bilan aniq tanlash mumkin. Kalit bo'lmasa, ilova faqat qidiruv rejimida ishlaydi.
"""
from __future__ import annotations

import json
import os
from typing import Iterator


class LLMError(Exception):
    """Foydalanuvchiga ko'rsatiladigan tushunarli xato."""


def _env(*names: str) -> str:
    for n in names:
        if os.environ.get(n):
            return os.environ[n]
    return ""


# ---------------------------------------------------------------- Gemini
class Gemini:
    name = "gemini"

    def __init__(self) -> None:
        from google import genai

        self.client = genai.Client(api_key=_env("GEMINI_API_KEY", "GOOGLE_API_KEY"))
        # Birinchisining kunlik bepul limiti tugasa (429), keyingisiga o'tiladi
        self.models = [m.strip() for m in os.environ.get(
            "GEMINI_MODELS", "gemini-flash-latest,gemini-flash-lite-latest").split(",") if m.strip()]

    @property
    def model(self) -> str:
        return self.models[0]

    def keywords(self, prompt: str, schema: dict) -> list[str]:
        from google.genai import types

        # Kalit so'zlar oddiy ish: bepul limitni tejash uchun eng yengil modeldan boshlaymiz
        for model in reversed(self.models):
            try:
                resp = self.client.models.generate_content(
                    model=model,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_json_schema=schema,
                        temperature=0.2,
                    ),
                )
                return json.loads(resp.text or "{}").get("terms", [])
            except Exception as e:  # noqa: BLE001
                if getattr(e, "code", None) in (404, 429):
                    continue
                raise
        return []

    def stream(self, system: str, user: str) -> Iterator[str]:
        from google.genai import errors, types

        config = types.GenerateContentConfig(system_instruction=system, temperature=0.2,
                                             max_output_tokens=8192)
        last_error: Exception | None = None
        for model in self.models:
            started = False
            try:
                for chunk in self.client.models.generate_content_stream(
                    model=model, contents=user, config=config
                ):
                    text = chunk.text or ""
                    if text:
                        started = True
                        yield text
                    reason = chunk.candidates[0].finish_reason if chunk.candidates else None
                    if reason and reason.name == "MAX_TOKENS":
                        yield "\n\n…(javob uzunligi chegarasiga yetdi)"
                    elif reason and reason.name in ("SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST"):
                        raise LLMError("Gemini bu savolga javob berishdan bosh tortdi.")
                return
            except errors.ClientError as e:
                # Javob boshlanmagan bo'lsa, limit/model xatosida keyingi modelga o'tamiz
                if not started and e.code in (404, 429):
                    last_error = e
                    continue
                raise _gemini_error(e) from e
            except errors.ServerError as e:
                raise LLMError("Gemini serverida vaqtinchalik nosozlik, birozdan keyin urinib ko'ring.") from e
        raise _gemini_error(last_error)


def _gemini_error(e: Exception | None) -> LLMError:
    code = getattr(e, "code", None)
    msg = str(e) if e else ""
    if code == 429:
        return LLMError("Gemini bepul limiti tugadi (daqiqalik yoki kunlik). Birozdan keyin yoki ertaga urinib ko'ring.")
    if code in (400, 401, 403) and ("API key" in msg or "API_KEY" in msg or code in (401, 403)):
        return LLMError("Gemini API kaliti noto'g'ri yoki ruxsat yo'q (GEMINI_API_KEY).")
    if code == 404:
        return LLMError("Gemini modeli topilmadi: GEMINI_MODELS sozlamasini tekshiring.")
    return LLMError(f"Gemini xatosi: {msg[:300]}")


# ---------------------------------------------------------------- Claude
class Claude:
    name = "claude"

    def __init__(self) -> None:
        import anthropic

        self.anthropic = anthropic
        self.client = anthropic.Anthropic()
        self.model = os.environ.get("STANDART_MODEL", "claude-opus-5-5")

    def keywords(self, prompt: str, schema: dict) -> list[str]:
        resp = self.client.messages.create(
            model=self.model,
            max_tokens=2000,
            output_config={"effort": "low", "format": {"type": "json_schema", "schema": schema}},
            messages=[{"role": "user", "content": prompt}],
        )
        if resp.stop_reason == "refusal":
            return []
        text = next((b.text for b in resp.content if b.type == "text"), "{}")
        return json.loads(text).get("terms", [])

    def stream(self, system: str, user: str) -> Iterator[str]:
        a = self.anthropic
        try:
            with self.client.beta.messages.stream(
                model=self.model,
                max_tokens=16000,
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                output_config={"effort": "medium"},
                system=system,
                messages=[{"role": "user", "content": user}],
            ) as stream:
                yield from stream.text_stream
                final = stream.get_final_message()
            if final.stop_reason == "refusal":
                raise LLMError("AI bu savolga javob berishdan bosh tortdi.")
            if final.stop_reason == "max_tokens":
                yield "\n\n…(javob uzunligi chegarasiga yetdi)"
        except a.AuthenticationError as e:
            raise LLMError("Claude API kaliti noto'g'ri (ANTHROPIC_API_KEY).") from e
        except a.RateLimitError as e:
            raise LLMError("So'rovlar limiti oshdi, birozdan keyin qayta urinib ko'ring.") from e
        except a.APIConnectionError as e:
            raise LLMError("Internetga ulanib bo'lmadi.") from e
        except a.APIStatusError as e:
            raise LLMError(f"API xatosi ({e.status_code}): {e.message}") from e


# ---------------------------------------------------------------- tanlash
_provider: Gemini | Claude | None = None
_chosen = False


def provider() -> Gemini | Claude | None:
    global _provider, _chosen
    if _chosen:
        return _provider
    _chosen = True
    want = os.environ.get("AI_PROVIDER", "").lower()
    has_gemini = bool(_env("GEMINI_API_KEY", "GOOGLE_API_KEY"))
    has_claude = bool(_env("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"))
    if want == "claude" or (not want and not has_gemini and has_claude):
        _provider = Claude() if has_claude else None
    elif has_gemini:
        _provider = Gemini()
    return _provider
