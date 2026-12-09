# The scheduled tick on Railway (tools/railway/tick.mjs). Built from the repo root (railway.json).
# Playwright's own image: Node + Chromium + every system library the headless engine needs. The tag MUST equal the
# playwright version in nicks_code/diagnostics/package-lock.json, or the browsers it ships are not the ones npm installs.
FROM mcr.microsoft.com/playwright:v1.62.1-noble

WORKDIR /app

# the packages first (cached while the lockfile is unchanged). They are all devDependencies — --include=dev keeps them.
COPY nicks_code/diagnostics/package.json nicks_code/diagnostics/package-lock.json nicks_code/diagnostics/
RUN cd nicks_code/diagnostics && npm ci --include=dev --no-audit --no-fund

# the code. .dockerignore keeps every *.env, node_modules, reports and local data out of the image — the keys arrive
# at run time as Railway service variables and are written to disk by tick.mjs, never baked in.
COPY . .

CMD ["node", "tools/railway/tick.mjs"]
