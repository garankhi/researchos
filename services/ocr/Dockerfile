FROM node:24-bookworm-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        poppler-utils tesseract-ocr=5.3.0-* tesseract-ocr-vie tesseract-ocr-eng \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY server.mjs proxy.mjs ./
ENV OMP_THREAD_LIMIT=1
USER node
EXPOSE 8884
CMD ["node", "server.mjs"]
