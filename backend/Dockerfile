# API + frontend (the backend serves the static frontend on the same origin)
FROM node:22-alpine
WORKDIR /app/backend
ENV NODE_ENV=production

COPY backend/package*.json ./
RUN npm ci --omit=dev

COPY backend/ ./
COPY frontend/ /app/frontend/

EXPOSE 5000
HEALTHCHECK --interval=15s --timeout=5s --retries=5 CMD wget -qO- http://localhost:5000/api/status || exit 1
CMD ["node", "src/server.js"]
