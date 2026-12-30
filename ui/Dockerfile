FROM node:24-alpine AS build

WORKDIR /app

RUN npm install -g pnpm@10

# Dependencies first (for better layer caching)
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .
RUN pnpm build:ssg

FROM nginx:alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist/brick-scanr-ui/browser /usr/share/nginx/html

EXPOSE 80
