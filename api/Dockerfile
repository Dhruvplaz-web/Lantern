FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    libpq-dev \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY api/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

COPY api/ ./api
COPY db/ ./db
COPY scripts/fetch_places_db.py ./scripts/fetch_places_db.py

ENV PYTHONPATH=/app
# Behind a hosting load balancer (Render, Hugging Face, etc.) the socket peer is the proxy, so every
# user would share ONE per-IP rate-limit bucket. Trust X-Forwarded-For from the platform proxy.
# Only safe when the container is reachable solely through that proxy; narrow to the proxy's IPs if known.
ENV FORWARDED_ALLOW_IPS="*"

EXPOSE 8000

CMD ["sh", "-c", "uvicorn api.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
