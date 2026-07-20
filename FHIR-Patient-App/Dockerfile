# use the official Bun image
# see all versions at https://hub.docker.com/r/oven/bun/tags
FROM oven/bun:1
WORKDIR /usr/src/app
COPY bun.lock bun.lock
COPY package.json package.json
RUN bun install
COPY src src
COPY build.ts build.ts
RUN bun run build
ENV NODE_ENV=production
ENTRYPOINT [ "bun", "start" ]



docker build -t FHIR-PATIENT-APP .
docker run -p 8080:8080 --env-file .env FHIR-PATIENT-APP
