# AnalogMeter

- 기존 React PWA를 유지한다. 질문·국소 수정은 관련 소스부터 보고 필요할 때만 prd.md 해당 절을 읽는다. 여러 영역의 설계나 전체 재구축만 .claude/skills/analog-meter-build/SKILL.md에서 시작한다.
- 동선 변경은 기능 목적, 조작 순서, 화면 일관성, 실패 복구, 유지 비용으로 비교한다. 기존 조작으로 해결되면 버튼을 늘리지 않는다.
- 코드 변경은 문제를 재현하고 같은 조건으로 재검증한다. 계산은 pnpm test, 화면은 pnpm test:ui로 확인하고 pnpm lint와 pnpm build를 실행한다. 모의 영상과 실기기 결과를 구분한다.
- 반복 오류는 관련 검사나 담당 스킬 한 곳에 반영한다.
