FROM node:22-alpine

LABEL org.opencontainers.image.title="us-tax-2026" \
      org.opencontainers.image.description="Offline, zero-dependency 2026 U.S. tax calculator stdio MCP server (OBBBA Pub. L. 119-21, IRS Rev. Proc. 2025-32)" \
      org.opencontainers.image.source="https://github.com/oriancy/us-tax-2026" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production

WORKDIR /app

COPY package.json LICENSE ./
COPY bin/ ./bin/
COPY src/ ./src/

RUN chmod 0555 /app /app/bin /app/src /app/bin/cli.mjs \
 && chmod 0444 /app/package.json /app/LICENSE /app/src/*.mjs

USER node

ENTRYPOINT ["node", "/app/bin/cli.mjs", "--mcp"]
