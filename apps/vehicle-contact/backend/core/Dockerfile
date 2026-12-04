# p6vc-core (VC-ADR-046). Build context: apps/vehicle-contact (same as the legacy image).
# Needs the shared HTTP handler (backend/cloudrun), the shared rules (backend/core/src/lib since N4: DTO, flows, store rules; copied with src)
# and its own dependencies (@google-cloud/firestore, pdfkit), installed from the lock file.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY schema/database.schema.json schema/database.schema.json
COPY contracts contracts
COPY backend/cloudrun backend/cloudrun
# the Thai font of the activity report PDF (UC-ADMIN-13 PR 2, VC-ADR-090): the app's own Pridi (OFL), one copy in the repo
COPY frontend/public/fonts frontend/public/fonts
COPY backend/core/package.json backend/core/package-lock.json backend/core/
RUN cd backend/core && npm ci --omit=dev --no-audit --no-fund
COPY backend/core/src backend/core/src
USER node
EXPOSE 8080
CMD ["node", "backend/core/src/main.mjs"]
