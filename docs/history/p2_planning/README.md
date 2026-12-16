# P2 기획·검토 기록 (이력 전용)

사용자 결정 V5-14(2026-12-16)에 따라 보존한다. **이 폴더의 문서는 기록이며 확정 규칙이 아니다.** 여기 있는 문서만 보고 구현하지 않는다. 승인 상태는 `docs/STATUS.md`와 `docs/DECISIONS.md`가 기준이다.

- **유효한 P2 명세는 `docs/P2_PLAN.md`다(2026-12-16 사용자 승인, V5-15).** 이 폴더의 `P2_PLAN_v1.0_PENDING.md`는 사용자가 승인할 때 본 판으로, 내용은 같고 상태 표기와 변경 표시만 다르다.
- 이 폴더의 판은 모두 지나간 판이다.

| 순서 | 파일 | 누가 | 내용 |
|---|---|---|---|
| 1 | `v0.5/00~15_*.md` | 사용자 + ChatGPT | P1 플레이 뒤의 기획 통합안 v0.5 (16개 문서, 2026-12-15) |
| 2 | `CLAUDE_REVIEW_Planning_v0.5.md` | Claude | v0.5 검토 의견서 |
| 3 | `GPT_Review_v0.5_R1.md` | ChatGPT | 위 의견서에 대한 회신. 결정 8건의 권고 |
| 3 | `GPT_P1_CONSULT_R1.md` | ChatGPT | P1 상의(조준선, 채취 후보 표시)에 대한 회신 |
| 4 | `P2_PLAN_DRAFT_v0.1.md` | Claude | P2 계획서 초안 |
| 5 | `GPT_P2_PLAN_REVIEW_R1.md` | ChatGPT | 초안 검토. 선택 6건의 권고와 보완 사항 |
| 6 | `P2_PLAN_v1.0_PENDING.md` | Claude | P2 계획서 v1.0 승인 대기판(2026-12-16 승인됨 → `docs/P2_PLAN.md`) |
| 6 | `P2_PLAN_v1.0_CHANGES.md` | Claude | v0.1 → v1.0 변경 요약 |
| 7 | `GPT_P2_PLAN_REVIEW_R2.md` | ChatGPT | v1.0 최종 검토. 승인 권고와 구현 때 확인할 4건(→ `TEST_PLAN.md` Q-A1~Q-D1) |
| 8 | `GPT_P2_A1_REVIEW_R1.md` | ChatGPT | p2-a1 실제 플레이 검토와 A2 조정 요청(회전 나선형, 타격감, 표시 단순화). 사용자가 2026-12-16 22:21 KST에 이 문서를 기준으로 p2-a2 제작을 승인(V5-18) |
| — | `calc/` | Claude | 계획서 수치 검산 스크립트와 출력 (게임 코드 아님) |

사용자 승인 기록: V5-01~V5-08(2026-12-16 00:14 KST), V5-09~V5-14(00:34 KST), V5-15 계획서 승인(05:59 KST), V5-16 R2 보완 수용(06:05 KST), V5-17 P2-A 착수(06:08 KST), V5-18 p2-a2 제작(22:21 KST). ChatGPT와 Claude의 문서는 의견이며 승인이 아니다.
