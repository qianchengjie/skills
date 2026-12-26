FROM skill-evals-workspace:verifier AS seed
COPY project/ /app/
RUN git init -q -b main && git config user.name "Evaluation" && git config user.email "eval@example.invalid" \
    && git add -A && GIT_AUTHOR_DATE=2026-01-01T00:00:00Z GIT_COMMITTER_DATE=2026-01-01T00:00:00Z git commit -qm "初始化订单项目" \
    && node --test

FROM skill-evals-workspace:agent AS agent
COPY --from=seed /app /app

FROM skill-evals-workspace:verifier AS verifier
COPY --from=seed /app /baseline
COPY verifier/ /tests/
