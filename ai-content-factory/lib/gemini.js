// Google Gemini API (bepul tarif) bilan ishlash — qo'shimcha kutubxonasiz, REST orqali.
// Kalit: https://aistudio.google.com/apikey
const { buildPrompt, RESPONSE_SCHEMA } = require('./prompt');
const { demoResult } = require('./demo');

const API = 'https://generativelanguage.googleapis.com/v1beta/models';

class GeminiError extends Error {
  constructor(message, status, retryable = false) {
    super(message);
    this.status = status;
    this.retryable = retryable;
  }
}

async function callModel(model, body, timeoutMs = 60000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${API}/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const msg = data.error?.message || `HTTP ${res.status}`;
      throw new GeminiError(msg, res.status, [429, 500, 503, 504].includes(res.status));
    }
    const cand = data.candidates?.[0];
    if (!cand) {
      const reason = data.promptFeedback?.blockReason;
      throw new GeminiError(reason ? `So'rov bloklandi: ${reason}` : 'Bo\'sh javob', 422);
    }
    const text = (cand.content?.parts || []).map(p => p.text || '').join('');
    try {
      return JSON.parse(text);
    } catch {
      throw new GeminiError('Model JSON qaytarmadi', 502, true);
    }
  } catch (e) {
    if (e.name === 'AbortError') throw new GeminiError('Gemini javob bermadi (timeout)', 504, true);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function buildBody(model, input, image) {
  const generationConfig = {
    temperature: 0.8,
    responseMimeType: 'application/json',
    responseSchema: RESPONSE_SCHEMA
  };
  // 2.5 modellarida "fikrlash"ni o'chirib, tezlik va bepul limitni tejaymiz
  if (/2\.5/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };
  return {
    contents: [{
      role: 'user',
      parts: [
        { inline_data: { mime_type: image.mimeType, data: image.base64 } },
        { text: buildPrompt(input) }
      ]
    }],
    generationConfig
  };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function generateContent(input, image) {
  if (process.env.DEMO_MODE === '1' || !process.env.GEMINI_API_KEY) {
    if (process.env.DEMO_MODE !== '1') {
      throw new GeminiError('GEMINI_API_KEY sozlanmagan (.env faylini tekshiring)', 500);
    }
    await sleep(800);
    return { ...demoResult(input), _model: 'demo' };
  }

  const models = [process.env.GEMINI_MODEL || 'gemini-2.5-flash'];
  const fallback = process.env.GEMINI_FALLBACK_MODEL ?? 'gemini-2.5-flash-lite';
  if (fallback && !models.includes(fallback)) models.push(fallback);

  let lastErr;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const result = await callModel(model, buildBody(model, input, image));
        return { ...result, _model: model };
      } catch (e) {
        lastErr = e;
        console.warn(`[gemini] ${model} #${attempt + 1}: ${e.message}`);
        if (!e.retryable) throw e;
        if (attempt === 0) await sleep(1500);
      }
    }
  }
  throw lastErr;
}

module.exports = { generateContent, GeminiError };
