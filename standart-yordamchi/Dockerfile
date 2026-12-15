FROM python:3.13-slim

# Tesseract OCR: rus, o'zbek (lotin/kirill) va ingliz tillari
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
    tesseract-ocr tesseract-ocr-rus tesseract-ocr-uzb tesseract-ocr-uzb-cyrl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .

# Hujjatlar va indeks shu papkada saqlanadi (Railway'da unga volume ulanadi)
ENV STANDART_DATA=/data
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-8000}"]
