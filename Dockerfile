# Imagem única do produto e dos testes. Node 22 LTS; só dependências de runtime.
FROM node:22-alpine AS base
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Usada só pelos gates (compose.gates.yaml): inclui os testes e os scripts.
FROM base AS teste
COPY src ./src
COPY db ./db
COPY test ./test
COPY scripts ./scripts
CMD ["npm", "test"]

# Imagem do produto (alvo padrão, por ser a última etapa).
FROM base AS app
COPY src ./src
COPY db ./db
EXPOSE 3000
# Migrações, seed e servidor, nesta ordem, dentro de src/servidor.js.
CMD ["node", "src/servidor.js"]
