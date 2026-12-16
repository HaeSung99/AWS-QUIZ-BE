# 프로덕션 이미지.
# 위에서 아래로 읽는다.
# 1) build 스테이지: 의존성 설치 후 TypeScript 컴파일
# 2) 마지막 스테이지: 실행 이미지. GitHub Actions 는 target 없이 docker build 하므로 이 스테이지가 푸시된다.
#    devDependencies 와 소스는 포함하지 않는다.

# ---------- 1. 빌드 ----------
FROM node:24-alpine AS build

WORKDIR /app

# 1-1. 의존성 설치.
#      lock 파일만 먼저 복사해서, 소스가 바뀌어도 이 레이어는 캐시를 유지한다.
COPY package.json package-lock.json ./
RUN npm ci

# 1-2. 소스 복사 후 컴파일 (nest build -> dist).
COPY . .
RUN npm run build


# ---------- 2. 실행 ----------
FROM node:24-alpine

WORKDIR /app

# .env(env_file)에 같은 변수가 있으면 그 값이 아래 기본값을 덮어쓴다.
ENV NODE_ENV=production
ENV PORT=3001

# 2-1. WORKDIR 는 root 소유다. node 사용자가 패키지를 설치할 수 있게 넘긴다.
RUN chown node:node /app

# 2-2. 프로덕션 의존성만 설치한다.
#      소스 변경과 무관하게 package 파일이 같으면 캐시된다.
COPY --chown=node:node package.json package-lock.json ./
USER node
RUN npm ci --omit=dev && npm cache clean --force

# 2-3. 컴파일 결과만 가져온다.
COPY --chown=node:node --from=build /app/dist ./dist

EXPOSE 3001

# package.json 의 start:prod (node dist/main) 와 같다.
# npm 을 PID 1 로 두지 않아 종료 신호가 node 프로세스에 전달된다.
CMD ["node", "dist/main"]
