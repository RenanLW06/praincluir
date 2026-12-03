# API (Django + gunicorn). Veja deploy/README.md.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DJANGO_MEDIA_ROOT=/dados/media

WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
RUN useradd --system --uid 1000 vincular \
    && mkdir -p /dados/media \
    && chown -R vincular /dados \
    && chmod +x entrypoint.sh
USER vincular

EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/saude/', timeout=4)"
ENTRYPOINT ["./entrypoint.sh"]
