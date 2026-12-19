import { useState } from 'react';
import type { Seat } from '../../core/game.js';
import { digits, judge, nextRoundLead, ROUNDS, HAND_SIZE, topDigit, type TrickRecord, type TrickView, type TrickMove } from '../../games/number-trick/engine.js';
import type { Match } from '../match.js';

/** 카드 한 장: 두 숫자를 숫자별 색 펜으로 */
export function TrickCard({ c, dim, win, small }: { c: number; dim?: boolean; win?: boolean; small?: boolean }) {
  return (
    <span className={`tcard${dim ? ' dim' : ''}${win ? ' win' : ''}${small ? ' sm' : ''}`}>
      {digits(c).map((d, i) => <b key={i} className={`d${d}`}>{d}</b>)}
    </span>
  );
}

const placeText = (p: number) => `${p}위`;

export function NumberTrickGame({ m, onRematch }: { m: Match; onRematch?: () => void }) {
  const humans = m.humans;
  const [viewer, setViewer] = useState<Seat>(humans[0] ?? 0);
  // 이미 진행 중인 라운드에서 화면을 열면(튜토리얼 연습 문제, 새로고침) 지난 라운드 결과 창은 띄우지 않습니다
  const [seenRound, setSeenRound] = useState(() => (m.view(humans[0] ?? 0) as TrickView).round);
  const name = m.name;

  const target = m.humanToAct[0] ?? viewer;
  const v = m.view(viewer) as TrickView;
  const P = v.players;
  // 같은 기기 여럿: 차례가 바뀌면 손패를 가립니다
  const handoff = humans.length > 1 && !v.over && target !== viewer;
  const myTurn = m.humanToAct.includes(viewer);
  const legal = (myTurn ? m.legal(viewer) : []) as TrickMove[];
  const ok = new Set(legal.map((x) => x.card));
  const turn = v.toAct[0];
  const last: TrickRecord | undefined = v.log[v.log.length - 1];
  const tally = v.table.length ? judge(v.table).counts : null;
  const maxCount = tally ? Math.max(...tally) : 0;
  const newRound = !v.over && v.round > seenRound && !m.replay;
  const order = Array.from({ length: P }, (_, i) => ((viewer + i) % P) as Seat);

  let hint = '';
  if (myTurn) {
    const lead = v.table[0];
    const same = lead !== undefined && v.myHand!.some((c) => digits(c).some((d) => digits(lead).includes(d)));
    if (lead === undefined) hint = '선입니다. 원하는 카드를 내세요.';
    else if (!same) hint = '같은 숫자가 든 카드가 없어 아무 카드나 낼 수 있습니다.';
    else hint = `${[...new Set(digits(lead))].join(' 또는 ')}이(가) 든 카드를 내야 합니다.`;
  }

  return (
    <div className="game trick">
      <section className="table">
        <div className="score">
          <span>{Math.min(v.round, ROUNDS)} / {ROUNDS} 라운드</span>
          <span>트릭 {Math.min(HAND_SIZE, HAND_SIZE - Math.max(...v.handCounts) + 1)} / {HAND_SIZE}</span>
          {v.round === ROUNDS && <span className="x2">점수 2배</span>}
        </div>

        <div className={`tseats n${P}`}>
          {order.map((p) => (
            <div key={p} className={`seat p${p} ${!v.over && turn === p ? 'on' : ''}`}>
              <span className="nm">{name(p)}{v.lead === p && v.table.length < P && !v.over ? ' · 선' : ''}</span>
              <span className="pts">{v.scores[p]}점</span>
              <span className="cnt">손패 {v.handCounts[p]}장</span>
            </div>
          ))}
        </div>

        <div className="felt" aria-label="이번 트릭">
          {v.table.length === 0 ? (
            <p className="sub">{v.over ? '게임이 끝났습니다' : `${name(v.lead)}부터 냅니다`}</p>
          ) : (
            <ol className="played">
              {v.table.map((c, i) => {
                const p = ((v.lead + i) % P) as Seat;
                return (
                  <li key={i} className={`p${p}`}>
                    <TrickCard c={c} />
                    <small>{i === 0 ? '선 · ' : ''}{name(p)}</small>
                  </li>
                );
              })}
            </ol>
          )}
          {tally && (
            <ul className="tally" aria-label="나온 숫자 개수">
              {tally.slice(0, topDigit(P) + 1).map((x, d) => (
                <li key={d} className={x && x === maxCount ? 'top' : ''}><b className={`d${d}`}>{d}</b>{x}개</li>
              ))}
            </ul>
          )}
        </div>

        {last && <LastTrick r={last} P={P} name={name} />}

        {v.over ? (
          <Final v={v} name={name} onRematch={onRematch} />
        ) : handoff ? null : (
          <div className="hand-area">
            <p className="status">{myTurn ? '내 차례입니다' : m.busy ? m.waiting : `${name(turn)} 차례입니다`}</p>
            {hint && <p className="sub">{hint}</p>}
            <div className="hand">
              {v.myHand?.map((c) => (
                <button key={c} className="tbtn" disabled={!ok.has(c)} onClick={() => m.act(viewer, { card: c })} aria-label={`카드 ${digits(c).join('')}`}>
                  <TrickCard c={c} dim={myTurn && !ok.has(c)} />
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <aside className="side">
        <h2>점수표</h2>
        <ScoreSheet v={v} name={name} />
        <h2>지난 트릭</h2>
        <TrickLog v={v} name={name} />
      </aside>

      {handoff && (
        <div className="cover">
          <div className="dl">
            <h2>{name(target)} 차례입니다</h2>
            <p>화면을 {name(target)}에게 넘겨주세요. 다른 사람의 손패가 보이지 않도록 가려 두었습니다.</p>
            <div className="acts"><button className="pri" onClick={() => setViewer(target)}>{name(target)}입니다, 보기</button></div>
          </div>
        </div>
      )}
      {newRound && !handoff && (
        <RoundCover v={v} name={name} onOk={() => setSeenRound(v.round)} />
      )}
    </div>
  );
}

function LastTrick({ r, P, name }: { r: TrickRecord; P: number; name: (s: Seat) => string }) {
  const c = digits(r.cards[r.winner]).join('');
  return (
    <div className="last-trick">
      <p>
        <strong>{r.round}-{r.trick} 트릭: {name(r.winner)} 승리</strong> ({c} 카드, +{r.points[r.winner]}점)
        <br />
        <small>{r.tie ? `${r.top.join('·')}이(가) ${r.count}개씩 동률이라 가장 작은 카드가 이겼습니다.` : `가장 많은 숫자는 ${r.top[0]} (${r.count}개). 이 숫자를 낸 나머지 사람은 +${r.round === ROUNDS ? 2 : 1}점입니다.`}</small>
      </p>
      <ol className="played sm">
        {Array.from({ length: P }, (_, i) => ((r.lead + i) % P) as Seat).map((p) => (
          <li key={p} className={`p${p}`}>
            <TrickCard c={r.cards[p]} small win={p === r.winner} dim={!r.points[p]} />
            <small>{name(p)} +{r.points[p]}</small>
          </li>
        ))}
      </ol>
    </div>
  );
}

function RoundCover({ v, name, onOk }: { v: TrickView; name: (s: Seat) => string; onOk: () => void }) {
  const prev = v.round - 1;
  const totals = v.scores;
  // 이번 라운드 첫 선을 정한 기준(총점이 가장 낮은 사람)
  const prevLead = v.log.find((r) => r.round === prev && r.trick === 1)?.lead ?? 0;
  const low = nextRoundLead(totals, prevLead).lowest;
  return (
    <div className="cover">
      <div className="dl">
        <h2>{prev}라운드 종료</h2>
        <table className="sheet">
          <thead><tr><th></th>{totals.map((_, p) => <th key={p}>{name(p)}</th>)}</tr></thead>
          <tbody>
            <tr><th>{prev}라운드</th>{v.roundScores[prev - 1].map((x, p) => <td key={p}>{x}</td>)}</tr>
            <tr><th>총점</th>{totals.map((x, p) => <td key={p}><strong>{x}</strong></td>)}</tr>
          </tbody>
        </table>
        <p>카드를 모두 모아 새로 8장씩 나눴습니다. 다음 선은 {name(v.roundLead)}입니다. 총점이 가장 낮은 사람({name(low)})이 첫 트릭에서 맨 나중에 냅니다.</p>
        {v.round === ROUNDS && <p><strong>마지막 라운드는 모든 점수가 2배입니다.</strong></p>}
        <div className="acts"><button className="pri" onClick={onOk}>{v.round}라운드 시작</button></div>
      </div>
    </div>
  );
}

function Final({ v, name, onRematch }: { v: TrickView; name: (s: Seat) => string; onRematch?: () => void }) {
  const o = v.over!;
  const places = o.places ?? [];
  const firsts = places.map((x, p) => (x === 1 ? p : -1)).filter((p) => p >= 0);
  const why = o.reason === 'resign' ? ' (기권)' : o.reason === 'timeout' ? ' (시간 초과)' : o.reason === 'disconnect' ? ' (연결 끊김)' : '';
  return (
    <div className="banner">
      <p className="status">{firsts.length > 1 ? `공동 승리: ${firsts.map(name).join(', ')}` : `${name(firsts[0] ?? 0)} 승리`}{why}</p>
      <ol className="ranks">
        {v.scores.map((_, p) => p).sort((a, b) => places[a] - places[b]).map((p) => (
          <li key={p} className={`p${p}`}><span>{placeText(places[p])}</span> <span className="nm">{name(p)}</span> {v.scores[p]}점</li>
        ))}
      </ol>
      {onRematch && <div className="acts"><button className="pri" onClick={onRematch}>다시 하기</button></div>}
    </div>
  );
}

function ScoreSheet({ v, name }: { v: TrickView; name: (s: Seat) => string }) {
  return (
    <table className="sheet">
      <thead><tr><th></th>{v.scores.map((_, p) => <th key={p} className={`p${p}`}><span className="nm">{name(p)}</span></th>)}</tr></thead>
      <tbody>
        {v.roundScores.map((r, i) => (
          <tr key={i}><th>{i + 1}R{i + 1 === ROUNDS ? ' ×2' : ''}</th>{r.map((x, p) => <td key={p}>{x}</td>)}</tr>
        ))}
        <tr><th>합계</th>{v.scores.map((x, p) => <td key={p}><strong>{x}</strong></td>)}</tr>
      </tbody>
    </table>
  );
}

function TrickLog({ v, name }: { v: TrickView; name: (s: Seat) => string }) {
  if (!v.log.length) return <p className="sub">첫 트릭이 끝나면 여기에 기록됩니다.</p>;
  return (
    <div className="scroll tlog">
      <table className="sheet">
        <thead><tr><th>트릭</th>{v.scores.map((_, p) => <th key={p} className={`p${p}`}><span className="nm">{name(p)}</span></th>)}</tr></thead>
        <tbody>
          {[...v.log].reverse().map((r) => (
            <tr key={`${r.round}-${r.trick}`}>
              <th>{r.round}-{r.trick}{r.tie ? <small> 동률</small> : null}</th>
              {r.cards.map((c, p) => (
                <td key={p}><TrickCard c={c} small win={p === r.winner} dim={!r.points[p]} /><small>{p === r.lead ? '선 ' : ''}+{r.points[p]}</small></td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
