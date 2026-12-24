FROM node:20-bookworm-slim

WORKDIR /app

ENV NODE_ENV=production \
    CONTAINERIZED=1

COPY package.json package-lock.json ./
COPY scripts ./scripts

# npm's postinstall downloads and verifies the pinned BlazeFace model so the
# finished image can process avatars without internet access at runtime.
RUN npm ci --omit=dev \
    && npm cache clean --force

COPY . .

USER node

EXPOSE 3000

HEALTHCHECK --interval=10s --timeout=3s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((response) => { if (!response.ok) process.exit(1); }).catch(() => process.exit(1))"

CMD ["node", "server.js"]
