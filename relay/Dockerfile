# Baut aus dem Repo-Wurzelverzeichnis: docker build -f relay/Dockerfile .
FROM python:3.12-slim
RUN pip install --no-cache-dir "fastapi>=0.115" "uvicorn>=0.30" "httpx>=0.27" "cryptography>=42"
WORKDIR /app
COPY camspire/fcm.py /app/fcm.py
COPY relay/relay.py /app/relay.py
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s CMD python -c "import urllib.request;urllib.request.urlopen('http://127.0.0.1:8080/health')" || exit 1
CMD ["python", "relay.py"]
