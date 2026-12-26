---
name: pwa-scaffold
description: PWA 설치 경로, 오프라인 캐시 또는 GitHub Pages 배포를 변경하거나 검증할 때 사용한다.
---

- vite.config.ts의 base, 매니페스트 시작 경로와 scope, index.html, 아이콘 경로를 대조한다.
- 배포는 .github/workflows/deploy.yml에서 대상 커밋의 검증과 배포 결과를 확인한다. 공개 경로에서 새 번들 로드와 서비스 워커 활성화 후 오프라인 재접속을 확인한다.
