FROM public.ecr.aws/docker/library/node@sha256:25b3eb23a00590b7499f2a2ce939322727fcce1b15fdd69754fcd09536a3ae2c
RUN apt-get -o Acquire::Retries=2 update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends git ca-certificates ripgrep curl python3 procps
WORKDIR /app
ARG CODEX_VERSION=0.179.0
ENV CODEX_HOME=/installed-agent/codex-home
RUN npm install --global --no-audit --no-fund "@openai/codex@${CODEX_VERSION}" \
    && mkdir -p "$CODEX_HOME" && npm cache clean --force
RUN chown node:node "$CODEX_HOME" /app
