---
name: pwa-scaffold
description: PWA 설치 경로, 오프라인 캐시 또는 GitHub Pages 배포를 변경하거나 검증할 때 사용한다.
---

- vite.config.ts의 base, 매니페스트 시작 경로와 scope, index.html, 아이콘 경로를 대조한다.
- 배포는 .github/workflows/deploy.yml에서 대상 커밋의 검증과 배포 결과를 확인한다. 공개 경로에서 새 번들 로드와 서비스 워커 활성화 후 오프라인 재접속을 확인한다.
- 빌드 직후 pnpm test:offline을 실행한다. 배포 후 같은 빌드를 둔 채 METER_URL에 끝 슬래시를 포함한 공개 주소를 지정해 다시 검사한다. 이미 설치된 Chrome은 CHROME_CHANNEL=chrome으로 선택할 수 있다.
