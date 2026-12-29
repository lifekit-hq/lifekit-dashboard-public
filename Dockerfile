# syntax=docker/dockerfile:1.7

# ---------- Stage 1: build frontend ----------
FROM node:22-alpine AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json* frontend/.npmrc ./
# @lifekit-hq/* come from GitHub Packages; the token is a build secret, never a layer.
RUN --mount=type=secret,id=npm_token \
    NODE_AUTH_TOKEN="$(cat /run/secrets/npm_token)" npm ci
COPY frontend/ ./
# prebuild reads the release-please changelog (../CHANGELOG.md) for What's new.
COPY CHANGELOG.md /src/CHANGELOG.md
# `ng build` flattens the browser bundle into dist/ (angular.json outputPath.browser = "").
RUN npm run build

# ---------- Stage 2: build backend ----------
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend-build
WORKDIR /src/backend
COPY backend/*.csproj ./
RUN dotnet restore
COPY backend/ ./
# The frontend bundle goes into wwwroot before publish so the build can
# precompress it (gzip + brotli) and emit the static-asset manifest.
COPY --from=frontend-build /src/frontend/dist ./wwwroot
RUN dotnet publish LifekitDashboard.csproj -c Release -o /app/publish --no-restore

# ---------- Stage 3: runtime ----------
FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
COPY --from=backend-build /app/publish ./
ENV ASPNETCORE_URLS=http://+:8080
EXPOSE 8080
# The proposal box shells out to ssh (no shell) to reach the kit-relay forced command.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssh-client \
    && rm -rf /var/lib/apt/lists/*
# The push subscription store's mount point, owned by the app user so a
# fresh named volume inherits a writable directory.
RUN mkdir -p /var/lib/lifekit-dashboard && chown "$APP_UID" /var/lib/lifekit-dashboard
# Run as the image's built-in non-root user (uid 1654).
USER $APP_UID
ENTRYPOINT ["dotnet", "LifekitDashboard.dll"]
