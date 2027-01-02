FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends chromium chromium-sandbox xvfb xdotool x11vnc novnc websockify tini fonts-liberation ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY server/ ./
RUN npm install --omit=dev --no-audit --no-fund && npm run build:adapters && mkdir -p /data && chown -R node:node /data /app
RUN mkdir -p /tmp/.X11-unix && chown root:root /tmp/.X11-unix && chmod 1777 /tmp/.X11-unix
USER node
ENV HOME=/data DISPLAY=:99 PORT=8080
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","app.mjs"]
