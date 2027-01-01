FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium xvfb x11vnc novnc websockify tini fonts-liberation ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/ ./
RUN npm install --omit=dev && mkdir -p /data && chown -R node:node /data /app
USER node
ENV HOME=/data DISPLAY=:99 PORT=8080
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","app.mjs"]
