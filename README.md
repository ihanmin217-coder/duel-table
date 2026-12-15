# duel-table

자작 2인 보드게임을 웹에서 플레이하는 플랫폼입니다. 첫 게임은 **스도쿠 듀얼**, 두 번째 게임은 **1·2·3 포커**입니다.

- 기획서: 스도쿠 듀얼 온라인 플랫폼 기획서 (Claude Docs)
- 규칙서: 스도쿠 듀얼 규칙서 v2, 1·2·3 포커 룰북 (Claude Docs)

## 구조

```
src/core/game.ts              모든 게임이 따르는 엔진 틀 (GameDef), 기보 재생(replay), 시드 난수
src/games/sudoku-duel/        스도쿠 듀얼 규칙 엔진과 봇
src/games/one-two-three-poker/ 1·2·3 포커 규칙 엔진과 봇 (숨겨진 정보는 view()로 걸러냄)
src/web/                      웹 화면 (React). registry.ts에 게임 목록, match.ts에 한 기기 대국 진행
test/                         엔진 테스트 (봇끼리 자동 대국 포함)
public/sounds/                효과음·배경음 (출처는 credit.txt)
```

엔진은 화면·네트워크와 무관한 순수 함수입니다. 정식 사이트에서는 같은 엔진을 서버에서 돌려 모든 수를 판정합니다.

### 새 게임 추가하기

`GameDef`를 구현하면 됩니다.

| 함수 | 하는 일 |
| --- | --- |
| `init(config, rng)` | 첫 상태 |
| `toAct(state)` | 지금 행동할 좌석들 (동시 행동 게임은 여러 명) |
| `legalMoves(state, seat)` | 둘 수 있는 모든 수 |
| `play(state, seat, move)` | 수를 적용한 새 상태, 반칙이면 이유만 |
| `result(state)` | 끝났으면 승자와 이유 |
| `view(state, seat)` | 그 좌석이 볼 수 있는 정보만 (숨겨진 정보 게임용) |
| `bot(state, seat, level, rng)` | 봇의 수 (선택) |

## 개발

```bash
npm install
npm run dev     # 개발 서버 (http://localhost:5173)
npm run build   # 배포용 빌드 (dist/)
npm run check   # 타입 검사 + 테스트
```
