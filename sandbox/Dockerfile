FROM node:22.23.4-alpine3.24@sha256:fe4f6d74e20370acb04ad889077d14d0f64a9c8ea6a42bc60cddf1e844699914

RUN apk add --no-cache python3

WORKDIR /srv/sandbox
COPY server.mjs /srv/sandbox/server.mjs

USER node
EXPOSE 3010

HEALTHCHECK --interval=15s --timeout=3s --start-period=5s --retries=3 \
    CMD ["wget", "-q", "-T", "2", "-O", "/dev/null", "http://127.0.0.1:3010/sandbox/health"]

CMD ["node", "/srv/sandbox/server.mjs"]
