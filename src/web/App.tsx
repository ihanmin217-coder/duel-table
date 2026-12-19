import { useCallback, useEffect, useRef, useState } from 'react';
import type { BotLevel, Seat } from '../core/game.js';
import { GAMES, type GameEntry } from './registry.js';
import { RulesDialog } from './rules/RulesDialog.js';
import { SEAT_COLORS, useLocalMatch, type MatchSetup, type SeatKind } from './match.js';
import { api, ApiError, supabase, useAuth, type Profile } from './online/client.js';
import { ReplayViewer } from './Replay.js';
import { MatchHistory } from './online/History.js';
import { MemoLayer } from './Memo.js';
import { Tutorial } from './tutorial/Tutorial.js';
import { LegalPage, type LegalDoc } from './legal/Legal.js';
import { TERMS_VERSION } from './legal/operator.js';
import { SafetySettings, TermsConsentPanel } from './online/safety.js';
import { ASYNC_GAMES, ASYNC_TIME_OPTIONS, LIVE_TIME_OPTIONS, TIME_PRESETS } from '../server/service.js';
import { CodeEntry, Crumbs, LoginPanel, MyMatches, NewPasswordPanel, OnlineRoom, OpenRooms, ProfileSetup, RankedPanel, RecentMatches, SettingsPanel, timeLabel } from './online/screens.js';

type Screen =
  | { kind: 'home' }
  | { kind: 'setup'; game: GameEntry }
  | { kind: 'play'; game: GameEntry; setup: MatchSetup<unknown>; key: number }
  | { kind: 'login'; then: Screen }
  | { kind: 'room'; id: string }
  | { kind: 'settings' }
  | { kind: 'history' }
  | { kind: 'tutorial'; game: GameEntry }
  | { kind: 'legal'; doc: LegalDoc };

export interface OnlineStart {
  game: GameEntry;
  first: 'me' | 'opp' | 'random';
  options: Record<string, string>;
  public: boolean;
  time: string;
}

/** 주소창: ?m=방, ?g=게임 로비, ?v=history, ?page=terms|privacy. 새로고침해도 같은 화면으로 돌아옵니다 */
function fromUrl(): Screen {
  const q = new URLSearchParams(location.search);
  const m = q.get('m');
  if (m) return { kind: 'room', id: m };
  const page = q.get('page');
  if (page === 'terms' || page === 'privacy') return { kind: 'legal', doc: page };
  const g = GAMES.find((x) => x.id === q.get('g'));
  if (g) return { kind: 'setup', game: g };
  return q.get('v') === 'history' ? { kind: 'history' } : { kind: 'home' };
}

function urlOf(s: Screen): string {
  const q = s.kind === 'room' ? `?m=${s.id}` : s.kind === 'setup' || s.kind === 'tutorial' ? `?g=${s.game.id}` : s.kind === 'history' ? '?v=history' : s.kind === 'legal' ? `?page=${s.doc}` : '';
  return `${location.pathname}${q}${location.hash}`;
}

/** 같은 화면 안에서 바뀐 것(다시 하기, 로그인 뒤 원래 화면)은 새 기록을 쌓지 않습니다 */
function sameSpot(a: Screen, b: Screen): boolean {
  if (a.kind !== b.kind) return a.kind === 'login'; // 로그인 화면은 마치면 기록에서 빠집니다
  if (a.kind === 'room' && b.kind === 'room') return a.id === b.id;
  if ((a.kind === 'setup' && b.kind === 'setup') || (a.kind === 'tutorial' && b.kind === 'tutorial')) return a.game.id === b.game.id;
  return true;
}

/**
 * 브라우저의 뒤로·앞으로 가기로 사이트 안의 이전 화면에 갑니다 (사용자 요청 2026-12-19).
 * 화면은 메모리에 차례로 쌓고, 브라우저 기록에는 그 번호만 둡니다. 새로고침 뒤에는 주소로 화면을 되살립니다.
 */
function useScreenHistory(initial: () => Screen) {
  const [screen, setScreen] = useState<Screen>(initial);
  const stack = useRef<Screen[]>([]);
  const at = useRef(0);
  const prev = useRef<Screen | null>(null);
  const popped = useRef(false);

  useEffect(() => {
    const url = urlOf(screen);
    if (popped.current) {
      popped.current = false;
    } else if (prev.current === null) {
      stack.current = [screen];
      at.current = 0;
      history.replaceState({ rh: 0 }, '', url);
    } else if (sameSpot(prev.current, screen)) {
      stack.current[at.current] = screen;
      history.replaceState({ rh: at.current }, '', url);
    } else {
      at.current += 1;
      stack.current = [...stack.current.slice(0, at.current), screen];
      history.pushState({ rh: at.current }, '', url);
    }
    prev.current = screen;
  }, [screen]);

  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      const i = (e.state as { rh?: number } | null)?.rh;
      const s = typeof i === 'number' ? stack.current[i] : undefined;
      if (s) {
        at.current = i!;
        if (s !== prev.current) popped.current = true;
        setScreen(s);
      } else {
        // 새로고침 전에 쌓인 기록: 주소로 되살리고 새 기록의 시작으로 삼습니다
        const f = fromUrl();
        stack.current = [f];
        at.current = 0;
        history.replaceState({ rh: 0 }, '', urlOf(f));
        popped.current = true;
        setScreen(f);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  return [screen, setScreen] as const;
}

export function App() {
  const [screen, setScreen] = useScreenHistory(fromUrl);
  const [rules, setRules] = useState<{ game: GameEntry; tab: 'cards' | 'summary' | 'full' } | null>(null);
  const auth = useAuth();
  const home = () => setScreen({ kind: 'home' });
  const openRoom = useCallback((id: string) => setScreen({ kind: 'room', id }), []);

  // 로그인을 마치면 원래 가려던 화면으로
  useEffect(() => {
    if (screen.kind === 'login' && auth.session && auth.profile) setScreen(screen.then);
  }, [screen, auth.session, auth.profile]);

  const startOnline = async ({ game, first, options, public: isPublic, time }: OnlineStart): Promise<string | null> => {
    try {
      const v = await api({ action: 'create', game: game.id, first, options, public: isPublic, time });
      openRoom(v.id);
      return null;
    } catch (e) {
      return e instanceof ApiError ? e.message : '방을 만들지 못했습니다.';
    }
  };

  const needsLogin = screen.kind === 'room' || screen.kind === 'history';
  const openHistory = () => setScreen(auth.session ? { kind: 'history' } : { kind: 'login', then: { kind: 'history' } });
  const playing = screen.kind === 'play' ? screen.game : null;

  let body: React.ReactNode;
  if (!auth.ready && needsLogin) body = <p className="sub">불러오는 중입니다…</p>;
  else if (auth.recovery && auth.session) body = <NewPasswordPanel onDone={() => { auth.endRecovery(); home(); }} />;
  else if (screen.kind === 'legal') body = <LegalPage doc={screen.doc} onSwitch={(doc) => setScreen({ kind: 'legal', doc })} />;
  else if (auth.session && !auth.profile && auth.ready) body = <ProfileSetup userId={auth.session.user.id} onDone={auth.reloadProfile} />;
  else if (auth.profile && auth.profile.terms_version !== TERMS_VERSION) body = <TermsConsentPanel onDone={auth.reloadProfile} />;
  else if (needsLogin && !auth.session) body = <LoginPanel note={screen.kind === 'history' ? '지난 대국을 보려면 로그인해 주세요.' : '이 방에 들어가려면 로그인해 주세요.'} />;
  else if (screen.kind === 'login') body = <LoginPanel note={screen.then.kind === 'history' ? '지난 대국을 보려면 로그인해 주세요.' : '온라인 대국은 로그인한 뒤에 할 수 있습니다.'} />;
  else if (screen.kind === 'home')
    body = <Home profile={auth.profile} onLogin={() => setScreen({ kind: 'login', then: { kind: 'home' } })} onOpen={openRoom} onHistory={openHistory} onPick={(game) => setScreen({ kind: 'setup', game })} />;
  else if (screen.kind === 'history')
    body = auth.profile ? <MatchHistory profile={auth.profile} onHome={home} onOpen={openRoom} /> : <p className="sub">불러오는 중입니다…</p>;
  else if (screen.kind === 'setup')
    body = (
      <GameLobby
        game={screen.game}
        loggedIn={!!auth.profile}
        profile={auth.profile}
        onRules={(tab) => setRules({ game: screen.game, tab })}
        onTutorial={() => setScreen({ kind: 'tutorial', game: screen.game })}
        onJoined={openRoom}
        onLogin={() => setScreen({ kind: 'login', then: screen })}
        onCancel={home}
        onStart={(setup) => setScreen({ kind: 'play', game: screen.game, setup, key: Date.now() })}
        onStartOnline={startOnline}
      />
    );
  else if (screen.kind === 'play')
    body = <LocalTable key={screen.key} game={screen.game} setup={screen.setup} onRematch={() => setScreen({ ...screen, setup: { ...screen.setup, seed: Date.now() }, key: Date.now() })} />;
  else if (screen.kind === 'tutorial') {
    const g = screen.game;
    body = (
      <Tutorial
        game={g}
        onClose={() => setScreen({ kind: 'setup', game: g })}
        onBot={() => {
          const o = Object.fromEntries(g.options.map((x) => [x.key, x.choices[0].value]));
          const n = g.seatsFor(o);
          const seats: SeatKind[] = [{ kind: 'human' }, ...Array.from({ length: n - 1 }, () => ({ kind: 'bot', level: 'easy' }) as SeatKind)];
          setScreen({ kind: 'play', game: g, key: Date.now(), setup: { config: g.makeConfig(Math.floor(Math.random() * n), o), seats, seed: Date.now() } });
        }}
      />
    );
  } else if (screen.kind === 'settings')
    body = auth.profile ? (
      <>
        <SettingsPanel profile={auth.profile} onLogout={() => { supabase.auth.signOut(); home(); }} />
        <section className="settings"><SafetySettings profile={auth.profile} onWithdrawn={home} /></section>
      </>
    ) : <p className="sub">로그인이 필요합니다.</p>;
  else body = <OnlineRoom key={screen.id} id={screen.id} onHome={home} onLobby={(game) => setScreen({ kind: 'setup', game })} userId={auth.session?.user.id} />;

  return (
    <>
      <header className="top">
        <div className="bar">
          <button className="brand" onClick={home}>
            룰-하우스
          </button>
          <nav>
            {playing && (
              <>
                <button onClick={() => setRules({ game: playing, tab: 'summary' })}>규칙 요약</button>
                <button onClick={() => setRules({ game: playing, tab: 'full' })}>전체 규칙</button>
                <button onClick={() => setScreen({ kind: 'setup', game: playing })}>새 게임</button>
              </>
            )}
            {screen.kind !== 'home' && <button onClick={home}>게임 목록</button>}
            <button className={screen.kind === 'history' ? 'on' : ''} aria-current={screen.kind === 'history' ? 'page' : undefined} onClick={openHistory}>대국 보기</button>
            {auth.ready && (auth.session ? (
              <button className="acct" onClick={() => setScreen({ kind: 'settings' })} title="내 설정">
                {auth.profile?.nickname ?? '내 계정'} · 설정
              </button>
            ) : (
              screen.kind !== 'login' && !needsLogin && <button onClick={() => setScreen({ kind: 'login', then: screen })}>로그인</button>
            ))}
          </nav>
        </div>
      </header>
      <main>{body}</main>
      <footer className="site-foot">
        <span>룰-하우스</span>
        <a href="?page=terms" onClick={(e) => { e.preventDefault(); setScreen({ kind: 'legal', doc: 'terms' }); }}>이용약관</a>
        <a href="?page=privacy" onClick={(e) => { e.preventDefault(); setScreen({ kind: 'legal', doc: 'privacy' }); }}><strong>개인정보처리방침</strong></a>
      </footer>
      {rules && <RulesDialog name={rules.game.name} book={rules.game.rules} initial={rules.tab} onClose={() => setRules(null)} />}
    </>
  );
}

function LocalTable({ game, setup, onRematch }: { game: GameEntry; setup: MatchSetup<unknown>; onRematch: () => void }) {
  const m = useLocalMatch(game.def, setup);
  const [frames, setFrames] = useState<unknown[] | null>(null);
  if (frames) return <ReplayViewer game={game} frames={frames} name={m.name} seat={(m.humans[0] ?? 0) as Seat} onClose={() => setFrames(null)} />;
  return (
    <>
      {m.over && (
        <div className="online-bar">
          <span>대국이 끝났습니다</span>
          <button onClick={() => setFrames(m.frames())}>다시보기</button>
        </div>
      )}
      <MemoLayer>
        <game.Component m={m} onRematch={onRematch} />
      </MemoLayer>
    </>
  );
}

function Home({
  profile, onLogin, onOpen, onHistory, onPick,
}: { profile: Profile | null; onLogin: () => void; onOpen: (id: string) => void; onHistory: () => void; onPick: (g: GameEntry) => void }) {
  return (
    <section className="home">
      <header className="home-hero">
        <div className="hero-text">
          <p className="place">메인 홀</p>
          <h1>어떤 게임을 할까요?</h1>
          <p className="lead">게임을 고르면 그 게임의 로비로 갑니다. 친구에게 받은 방 코드가 있으면 바로 대기실로 들어가세요.</p>
        </div>
        <CodeEntry loggedIn={!!profile} onLogin={onLogin} onJoined={onOpen} />
      </header>
      {profile && <MyMatches profile={profile} onOpen={onOpen} />}
      {profile && <RecentMatches profile={profile} onOpen={onOpen} onAll={onHistory} />}
      <h2 className="sec">게임 목록</h2>
      <div className="cards">
        {GAMES.map((g) => (
          <article key={g.id} className="game-card" data-game={g.id}>
            <p className="meta">
              {g.players} · {g.length}
            </p>
            <h2>{g.name}</h2>
            <Tags tags={g.tags} />
            <p>{g.tagline}</p>
            <div className="acts">
              <button className="pri" onClick={() => onPick(g)}>
                로비로 가기
              </button>
            </div>
            <div className="art">
              <g.Art />
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

/** 게임별 로비: 규칙 보기, 새 게임(봇·같은 기기·온라인 방), 공개 방 목록 */
function GameLobby({
  game, loggedIn, profile, onRules, onTutorial, onJoined, onLogin, onStart, onStartOnline, onCancel,
}: {
  game: GameEntry;
  loggedIn: boolean;
  profile: Profile | null;
  onRules: (tab: 'cards' | 'summary' | 'full') => void;
  onTutorial: () => void;
  onJoined: (id: string) => void;
  onLogin: () => void;
  onStart: (s: MatchSetup<unknown>) => void;
  onStartOnline: (o: OnlineStart) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<'hot' | 'bot' | 'online'>('online');
  const [open, setOpen] = useState<'public' | 'private'>('public');
  const [pace, setPace] = useState<'live' | 'async'>('live');
  const [liveTime, setLiveTime] = useState('none');
  const [asyncTime, setAsyncTime] = useState('a24');
  const canAsync = ASYNC_GAMES.includes(game.id);
  const [level, setLevel] = useState<BotLevel>('normal');
  const [first, setFirst] = useState<'0' | '1' | 'R'>('R');
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(game.options.map((o) => [o.key, o.choices[0].value])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const start = async () => {
    if (mode === 'online') {
      if (!loggedIn) return onLogin();
      setBusy(true);
      const err = await onStartOnline({ game, first: first === '0' ? 'me' : first === '1' ? 'opp' : 'random', options: extra, public: open === 'public', time: pace === 'async' && canAsync ? asyncTime : liveTime });
      setBusy(false);
      if (err) setMsg(err);
      return;
    }
    const seats: SeatKind[] = Array.from({ length: n }, (_, i) => (mode === 'hot' || i === 0 ? { kind: 'human' } : { kind: 'bot', level }));
    const seed = Date.now();
    const firstSeat: Seat = first === 'R' ? Math.floor(Math.random() * n) : (Number(first) as Seat);
    onStart({ config: game.makeConfig(firstSeat, extra), seats, seed });
  };

  const n = game.seatsFor(extra);
  const who = mode === 'bot' ? (n === 2 ? ['나 (파랑)', '봇 (빨강)'] : ['나']) : mode === 'online' ? (n === 2 ? ['나', '친구'] : ['나 (방장)']) : SEAT_COLORS.slice(0, n === 2 ? 2 : 1);
  const firstChoices = [...who.map((label, i) => ({ value: String(i), label })), { value: 'R', label: '무작위' }];

  return (
    <section className="lobby-page" data-game={game.id}>
      <Crumbs items={[{ label: '메인 홀', onClick: onCancel }, { label: `${game.name} 로비` }]} />
      <header className="lobby-head">
        <p className="place">게임 로비 · {game.players} · {game.length}</p>
        <h1>{game.name}</h1>
        <Tags tags={game.tags} />
        <p className="sub">{game.tagline}</p>
        <div className="art" aria-hidden="true">
          <game.Art />
        </div>
        <div className="rules-row">
          <button className="pri" onClick={onTutorial}>튜토리얼</button>
          <button onClick={() => onRules('cards')}>규칙 카드</button>
          <button onClick={() => onRules('summary')}>규칙 요약</button>
          <button onClick={() => onRules('full')}>전체 규칙</button>
        </div>
      </header>
      <RankedPanel game={game} profile={profile} onLogin={onLogin} onJoined={onJoined} />
      <div className="lobby-cols">
      <div className="setup">
      <h2>새 게임</h2>
      <Choice
        label="대전 방식"
        value={mode}
        onChange={(v) => setMode(v as 'hot' | 'bot' | 'online')}
        choices={[{ value: 'online', label: '온라인' }, { value: 'bot', label: n === 2 ? '봇과 대전' : `봇 ${n - 1}명과 대전` }, { value: 'hot', label: `같은 기기 ${n}인` }]}
      />
      {mode === 'online' && (
        <Choice
          label="방 공개"
          value={open}
          onChange={(v) => setOpen(v as 'public' | 'private')}
          choices={[{ value: 'public', label: '공개' }, { value: 'private', label: '비공개' }]}
        />
      )}
      {mode === 'online' && canAsync && (
        <Choice
          label="대국 속도"
          value={pace}
          onChange={(v) => setPace(v as 'live' | 'async')}
          choices={[{ value: 'live', label: '실시간' }, { value: 'async', label: '비동기 (친선)' }]}
        />
      )}
      {mode === 'online' && (pace === 'live' || !canAsync) && (
        <Choice
          label="시간 제한"
          grid
          value={liveTime}
          onChange={setLiveTime}
          choices={(LIVE_TIME_OPTIONS[game.id] ?? ['none']).map((k) => ({ value: k, label: k === 'none' ? '없음' : timeLabel(TIME_PRESETS[k], game.id) }))}
        />
      )}
      {mode === 'online' && (pace === 'live' || !canAsync) && TIME_PRESETS[liveTime]?.kind !== 'none' && (
        <p className="sub tc-note">
          {TIME_PRESETS[liveTime]?.kind === 'total'
            ? `각자 시간: 체스 시계처럼 내 차례일 때만 내 시간이 줄어듭니다. 다 쓰면 ${n > 2 ? '꼴찌가 됩니다' : '집니다'}.`
            : `한 수 시간: 차례마다 시간이 새로 주어집니다. 넘기면 ${n > 2 ? '꼴찌가 됩니다' : '집니다'}.`}
        </p>
      )}
      {mode === 'online' && pace === 'async' && canAsync && (
        <Choice
          label="한 수 시간"
          value={asyncTime}
          onChange={setAsyncTime}
          choices={ASYNC_TIME_OPTIONS.map((k) => ({ value: k, label: `${(TIME_PRESETS[k] as { hours: number }).hours}시간` }))}
        />
      )}
      {mode === 'bot' && (
        <Choice label="봇 난이도" value={level} onChange={(v) => setLevel(v as BotLevel)} choices={[{ value: 'easy', label: '쉬움' }, { value: 'normal', label: '보통' }, { value: 'hard', label: '어려움' }]} />
      )}
      <Choice
        label={game.firstLabel}
        value={first}
        onChange={(v) => setFirst(v as '0' | '1' | 'R')}
        choices={firstChoices}
      />
      {game.options.map((o) => (
        <Choice key={o.key} label={o.label} value={extra[o.key]} onChange={(v) => setExtra({ ...extra, [o.key]: v })} choices={o.choices} />
      ))}
      {mode === 'online' && <p className="sub">{!loggedIn ? '온라인 대국은 로그인한 뒤에 할 수 있습니다.' : pace === 'async' && canAsync ? '비동기 대국은 상대가 들어오는 즉시 시작합니다. 접속해 있지 않아도 되고, 정한 시간 안에 한 수씩 두면 됩니다. 시간을 넘기면 집니다.' : open === 'public' ? '방을 만들면 이 로비의 방 목록에 올라가고, 방 코드도 생깁니다.' : '방을 만들면 대기실과 방 코드가 생깁니다. 친구가 메인 홀에서 코드를 입력하면 들어옵니다.'}</p>}
      <div className="acts">
        <button onClick={onCancel}>게임 목록</button>
        <button className="pri" disabled={busy} onClick={start}>
          {mode !== 'online' ? '시작' : loggedIn ? '방 만들기' : '로그인하기'}
        </button>
      </div>
      {msg && <p className="msg">{msg}</p>}
      </div>
      <OpenRooms game={game} loggedIn={loggedIn} onLogin={onLogin} onJoined={onJoined} />
      </div>
    </section>
  );
}

function Choice({ label, value, onChange, choices, grid }: { label: string; value: string; onChange: (v: string) => void; choices: { value: string; label: string }[]; grid?: boolean }) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className={grid ? 'opt grid3' : 'opt'}>
        {choices.map((c) => (
          <label key={c.value} className={value === c.value ? 'on' : ''}>
            <input type="radio" checked={value === c.value} onChange={() => onChange(c.value)} />
            {c.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Tags({ tags }: { tags: string[] }) {
  return (
    <ul className="tags" aria-label="게임 분류">
      {tags.map((t) => <li key={t}>{t}</li>)}
    </ul>
  );
}
