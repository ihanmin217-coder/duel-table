# 룰-하우스 (Rule-House)

저장소 이름은 duel-table입니다.

자작 2인 보드게임을 웹에서 플레이하는 플랫폼입니다. 첫 게임은 **스도쿠 듀얼**, 두 번째 게임은 **1·2·3 포커**입니다.

- 기획서: 스도쿠 듀얼 온라인 플랫폼 기획서 (Claude Docs)
- 규칙서: 스도쿠 듀얼 규칙서 v2, 1·2·3 포커 룰북 (Claude Docs)

## 구조

```
src/core/game.ts              모든 게임이 따르는 엔진 틀 (GameDef), 기보 재생(replay), 시드 난수
src/games/sudoku-duel/        스도쿠 듀얼 규칙 엔진과 봇
src/games/one-two-three-poker/ 1·2·3 포커 규칙 엔진과 봇 (숨겨진 정보는 view()로 걸러냄)
src/games/index.ts            서버·브라우저 공용 게임 목록 (엔진과 설정 만드는 법)
src/server/service.ts         온라인 대국 판정 (대국 만들기, 초대 참가, 수 두기, 기권). 저장소와 무관한 순수 로직
src/server/edge.ts            Supabase 서버 함수 입구. npm run build:functions로 supabase/functions/match/index.js를 만듦
src/web/                      웹 화면 (React). registry.ts에 게임 목록, match.ts에 대국 공통 약속(Match)
src/web/online/               로그인, 초대 링크, 온라인 대국 화면
supabase/migrations/          데이터베이스 스키마 (프로필, 대국, 수순)
test/                         엔진 테스트 (봇끼리 자동 대국 포함)
```

엔진은 화면·네트워크와 무관한 순수 함수입니다. 온라인 대국에서는 같은 엔진을 서버 함수에서 돌려 모든 수를 판정합니다.

### 온라인 대국

- Supabase 프로젝트 `duel-table` (서울). 로그인은 Supabase Auth (구글, 카카오, 이메일 인증코드).
- 브라우저는 `matches`(대국 줄)만 읽을 수 있고, 수순(`match_moves`)은 읽지도 쓰지도 못합니다. 수는 서버 함수 `match`만 저장합니다.
- 서버 함수는 수순을 엔진으로 다시 재생해 상태를 만들고, 요청한 사람 좌석의 `view()`만 돌려줍니다. 그래서 포커의 상대 카드는 브라우저로 오지 않습니다.
- 상대가 수를 두면 `matches` 줄이 바뀌고, 실시간 알림을 받은 화면이 다시 불러옵니다.
- 서버 함수를 고쳤다면 `npm run build:functions` 후 다시 배포합니다.

### 새 게임 추가하기

`GameDef`를 구현한 뒤 `src/games/index.ts`와 `src/web/registry.ts`에 한 줄씩 추가하면 됩니다.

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
