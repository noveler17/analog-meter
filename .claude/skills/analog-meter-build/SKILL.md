---
name: analog-meter-build
description: AnalogMeter의 여러 영역을 함께 설계하거나 재구축할 때 사용한다. 단일 결함, 사용법 질문, 일반 빌드는 해당 파일에서 시작한다.
---

현재 변경분과 사용자가 겪는 동작을 확인한다. 아래에서 바뀌는 경계만 선택한다. 스킬은 이 디렉터리의 형제 폴더에 있는 SKILL.md다. 역할 파일은 실제로 작업을 나눌 때만 읽는다.

| 바뀌는 경계 | 담당 스킬 | 루트 prd.md | 역할 |
|---|---|---|---|
| 측광·기준·노출 조합·스폿 | exposure-engine | §2~4 중 해당 절 | engine-engineer |
| 조작·타이머·회전·접근성 | analog-ui | §3.3, §4, §6 | ui-engineer |
| 저장·공유 타입·Worker·토큰 | contracts-design | §5, §6 | architect |
| 상태 전환·회귀·검증 근거 | integration-verify | §7 | qa-inspector |
| 설치·캐시·Pages | pwa-scaffold | §6 | architect |

입력에서 계산, 화면, 저장으로 이어지는 경로 중 영향을 받는 부분만 추적한다. 예를 들어 ND 변경은 현재 조합과 측정 당시 로그 양쪽을 확인한다. 재실행 시 마지막 실패부터 확인하고, 완료 시 남은 미검증 범위를 밝힌다.
