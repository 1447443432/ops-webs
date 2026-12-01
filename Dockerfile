FROM node:22-bookworm-slim

WORKDIR /app
RUN install -d -o node -g node /data
COPY dev-server.cjs ./
COPY frontend/ ./frontend/
COPY functions/ ./functions/
COPY scripts/serve-plugin-auth.cjs ./scripts/serve-plugin-auth.cjs
COPY archive/platform/ ./archive/platform/

ENV NODE_ENV=production \
    OPS_TOOLKIT_BIND=0.0.0.0 \
    OPS_TOOLKIT_DB=/data/ops-toolkit.sqlite
USER node
EXPOSE 8787 8788
CMD ["node", "dev-server.cjs"]
