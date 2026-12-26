---
name: pwa-scaffold
description: PWA 설치 경로, 오프라인 캐시, GitHub Actions 또는 Pages 배포를 변경하거나 검증할 때 사용한다.
---

- 설치 경로 변경은 vite.config.ts의 base, 매니페스트 시작 경로와 scope, index.html, 아이콘 경로를 함께 확인한다.
- 배포 요청은 .github/workflows/deploy.yml의 트리거를 확인한다. PR 검증과 main 배포를 구분하고 사용자가 요청한 단계까지만 진행한다.
- 배포 완료는 대상 커밋의 배포 작업과 공개 경로의 새 번들로 확인한다. 오프라인 검증은 온라인으로 서비스 워커가 페이지를 제어한 뒤 네트워크를 끄고 새로고침해 실제 조작까지 확인한다.
