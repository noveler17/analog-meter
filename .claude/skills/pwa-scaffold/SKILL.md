---
name: pwa-scaffold
description: PWA 초기 구성, 캐시 또는 배포 경로 변경에 사용한다.
---

- 현재 package.json과 pnpm-lock.yaml을 유지한다. 초기화 요청이 있어도 기존 앱 위에 생성기를 덮어쓰지 않는다.
- 설치 경로는 vite.config.ts의 base, manifest 시작 경로와 scope, index.html, public 아이콘을 대조한다.
- 배포 변경 시에만 .github/workflows/deploy.yml을 확인한다. pnpm build 후 dist의 manifest, 서비스 워커와 실제 하위 경로에서 재접속을 검증한다.
