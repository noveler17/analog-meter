---
name: analog-meter-build
description: AnalogMeter 전체 재구축 또는 여러 영역에 걸친 설계 변경과 후속 통합을 조율한다. 단일 수정과 빌드 명령은 직접 처리한다.
---

1. 현재 변경분과 실패 지점부터 확인한다. _workspace는 과거 자료다.
2. 필요한 행과 스킬만 고른다. 기본은 직접 처리하고 독립적인 작업의 위임이 허용될 때만 역할 파일을 읽는다.

| 변경 | 스킬 | 위임 시 역할 |
|---|---|---|
| 공유 타입·토큰 | contracts-design | architect |
| 설치·배포 | pwa-scaffold | architect |
| 카메라·노출 계산 | exposure-engine | engine-engineer |
| 조작·표시 | analog-ui | ui-engineer |
| 모듈 간 회귀 | integration-verify | qa-inspector |

3. 계약 변경은 생산자와 소비자에 함께 반영한다. 결과와 미검증 범위를 요약한다.

4. 통합 검토는 AGENTS.md의 다섯 관점에서 영향이 있는 경계를 찾는다. 첫 검토에서 찾은 실패 조건을 보존하고 두 번째 검토에서 수정 결과와 인접 동작을 대조한다. 역할 간에는 값의 단위, 상태의 소유자, 실패 시 해제할 값을 먼저 합의한다.
