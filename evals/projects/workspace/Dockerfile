# Node 22.21.1 bookworm-slim，固定多架构镜像索引。
FROM public.ecr.aws/docker/library/node@sha256:25b3eb23a00590b7499f2a2ce939322727fcce1b15fdd69754fcd09536a3ae2c AS verifier
RUN apt-get -o Acquire::Retries=2 update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends git ca-certificates ripgrep curl python3 procps
WORKDIR /app

FROM verifier AS agent
ARG CODEX_VERSION
ENV CODEX_HOME=/installed-agent/codex-home
RUN npm install --global --no-audit --no-fund "@openai/codex@${CODEX_VERSION}" \
    && mkdir -p "$CODEX_HOME" && npm cache clean --force
