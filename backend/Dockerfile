FROM node:22-bookworm-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --ignore-scripts
COPY server.mjs pairing-core.mjs ./
USER node
ENV NODE_ENV=production
CMD ["node","server.mjs"]
