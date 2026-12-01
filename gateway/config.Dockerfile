FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY contratos ./contratos
COPY gateway/generar-config.js ./gateway/
CMD ["node","gateway/generar-config.js"]
