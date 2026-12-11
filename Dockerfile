FROM node:24-slim

WORKDIR /mousewatch

# Copy src files
COPY package.json ./
COPY pnpm-lock.yaml ./
COPY eslint.config.mjs ./

# Build
RUN corepack enable && pnpm install

# Copy environment for production
COPY .env.prod ./.env

COPY src ./src

# run
CMD [ "pnpm", "prod" ]
