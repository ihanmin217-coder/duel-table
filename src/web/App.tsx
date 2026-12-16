import { useCallback, useEffect, useState } from 'react';
import type { BotLevel, Seat } from '../core/game.js';
import { GAMES, type GameEntry } from './registry.js';
import { RulesDialog } from './rules/RulesDialog.js';
import { useLocalMatch, type MatchSetup, type SeatKind } from './match.js';
import { api, ApiError, supabase, useAuth, type Profile } from './online/client.js';
import { JoinScreen, LoginPanel, MyMatches, OnlineRoom, ProfileSetup } from './online/screens.js';

type Screen =
  | { kind: 'home' }
  | { kind: 'setup'; game: GameEntry }
  | { kind: 'play'; game: GameEntry; setup: MatchSetup<unknown>; key: number }
  | { kind: 'login'; then: Screen }
  | { kind: 'join'; code: string }
  | { kind: 'room'; id: string };

export interface OnlineStart {
  game: GameEntry;
  first: 'me' | 'opp' | 'random';
  options: Record<string, string>;
}

/** 주소창: ?m=대국 또는 ?join=초대코드. 새로고침해도 같은 대국으로 돌아옵니다 */
function fromUrl(): Screen {
  const q = new URLSearchParams(location.search);
  const m = q.get('m');
  const join = q.get('join');
  if (m) return { kind: 'room', id: m };
  if (join) return { kind: 'join', code: join };
  return { kind: 'home' };
}

function toUrl(s: Screen) {
  const q = s.kind === 'room' ? `?m=${s.id}` : s.kind === 'join' ? `?join=${s.code}` : '';
  if (location.search !== q) history.replaceState(null, '', `${location.pathname}${q}${location.hash}`);
}

export function App() {
  const [screen, setScreen] = useState<Screen>(fromUrl);
  const [rules, setRules] = useState<{ game: GameEntry; tab: 'cards' | 'summary' | 'full' } | null>(null);
  const auth = useAuth();
  const home = () => setScreen({ kind: 'home' });
  const openRoom = useCallback((id: string) => setScreen({ kind: 'room', id }), []);

  useEffect(() => toUrl(screen), [screen]);
  // 로그인을 마치면 원래 가려던 화면으로
  useEffect(() => {
    if (screen.kind === 'login' && auth.session && auth.profile) setScreen(screen.then);
  }, [screen, auth.session, auth.profile]);

  const startOnline = async ({ game, first, options }: OnlineStart): Promise<string | null> => {
    try {
      const v = await api({ action: 'create', game: game.id, first, options });
      openRoom(v.id);
      return null;
    } catch (e) {
      return e instanceof ApiError ? e.message : '대국을 만들지 못했습니다.';
    }
  };

  const needsLogin = screen.kind === 'room' || screen.kind === 'join';
  const playing = screen.kind === 'play' ? screen.game : null;

  let body: React.ReactNode;
  if (!auth.ready && needsLogin) body = <p className="sub">불러오는 중입니다…</p>;
  else if (auth.session && !auth.profile && auth.ready) body = <ProfileSetup userId={auth.session.user.id} onDone={auth.reloadProfile} />;
  else if (needsLogin && !auth.session) body = <LoginPanel note={screen.kind === 'join' ? '초대받은 대국에 들어가려면 로그인해 주세요.' : '이 대국을 보려면 로그인해 주세요.'} />;
  else if (screen.kind === 'login') body = <LoginPanel note="온라인 대국은 로그인한 뒤에 할 수 있습니다." />;
  else if (screen.kind === 'home')
    body = <Home profile={auth.profile} onOpen={openRoom} onPick={(game) => setScreen({ kind: 'setup', game })} onRules={(game) => setRules({ game, tab: 'cards' })} />;
  else if (screen.kind === 'setup')
    body = (
      <Setup
        game={screen.game}
        loggedIn={!!auth.profile}
        onLogin={() => setScreen({ kind: 'login', then: screen })}
        onCancel={home}
        onStart={(setup) => setScreen({ kind: 'play', game: screen.game, setup, key: Date.now() })}
        onStartOnline={startOnline}
      />
    );
  else if (screen.kind === 'play')
    body = <LocalTable key={screen.key} game={screen.game} setup={screen.setup} onRematch={() => setScreen({ ...screen, setup: { ...screen.setup, seed: Date.now() }, key: Date.now() })} />;
  else if (screen.kind === 'join') body = <JoinScreen code={screen.code} onJoined={openRoom} onHome={home} />;
  else body = <OnlineRoom key={screen.id} id={screen.id} onHome={home} />;

  return (
    <>
      <header className="top">
        <div className="bar">
          <button className="brand" onClick={home}>
            duel-table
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
            {auth.ready && (auth.session ? (
              <button className="acct" onClick={() => { supabase.auth.signOut(); home(); }} title="로그아웃">
                {auth.profile?.nickname ?? '내 계정'} · 로그아웃
              </button>
            ) : (
              screen.kind !== 'login' && !needsLogin && <button onClick={() => setScreen({ kind: 'login', then: screen })}>로그인</button>
            ))}
          </nav>
        </div>
      </header>
      <main>{body}</main>
      {rules && <RulesDialog name={rules.game.name} book={rules.game.rules} initial={rules.tab} onClose={() => setRules(null)} />}
    </>
  );
}

function LocalTable({ game, setup, onRematch }: { game: GameEntry; setup: MatchSetup<unknown>; onRematch: () => void }) {
  const m = useLocalMatch(game.def, setup);
  return <game.Component m={m} onRematch={onRematch} />;
}

function Home({ profile, onOpen, onPick, onRules }: { profile: Profile | null; onOpen: (id: string) => void; onPick: (g: GameEntry) => void; onRules: (g: GameEntry) => void }) {
  return (
    <section className="home">
      {profile && <MyMatches profile={profile} onOpen={onOpen} />}
      <h1>어떤 게임을 할까요?</h1>
      <div className="cards">
        {GAMES.map((g) => (
          <article key={g.id} className="game-card">
            <h2>{g.name}</h2>
            <p className="meta">
              {g.players} · {g.length}
            </p>
            <p>{g.tagline}</p>
            <div className="acts">
              <button onClick={() => onRules(g)}>규칙 보기</button>
              <button className="pri" onClick={() => onPick(g)}>
                플레이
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

function Setup({
  game, loggedIn, onLogin, onStart, onStartOnline, onCancel,
}: {
  game: GameEntry;
  loggedIn: boolean;
  onLogin: () => void;
  onStart: (s: MatchSetup<unknown>) => void;
  onStartOnline: (o: OnlineStart) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [mode, setMode] = useState<'hot' | 'bot' | 'online'>('bot');
  const [level, setLevel] = useState<BotLevel>('normal');
  const [first, setFirst] = useState<'0' | '1' | 'R'>('R');
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(game.options.map((o) => [o.key, o.choices[0].value])));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const start = async () => {
    if (mode === 'online') {
      if (!loggedIn) return onLogin();
      setBusy(true);
      const err = await onStartOnline({ game, first: first === '0' ? 'me' : first === '1' ? 'opp' : 'random', options: extra });
      setBusy(false);
      if (err) setMsg(err);
      return;
    }
    const seats: SeatKind[] = mode === 'hot' ? [{ kind: 'human' }, { kind: 'human' }] : [{ kind: 'human' }, { kind: 'bot', level }];
    const seed = Date.now();
    const firstSeat: Seat = first === 'R' ? (Math.random() < 0.5 ? 0 : 1) : (Number(first) as Seat);
    onStart({ config: game.makeConfig(firstSeat, extra), seats, seed });
  };

  const who = mode === 'bot' ? ['나 (파랑)', '봇 (빨강)'] : mode === 'online' ? ['나', '친구'] : ['파랑', '빨강'];

  return (
    <section className="setup">
      <h1>{game.name} · 새 게임</h1>
      <Choice
        label="대전 방식"
        value={mode}
        onChange={(v) => setMode(v as 'hot' | 'bot' | 'online')}
        choices={[{ value: 'bot', label: '봇과 대전' }, { value: 'hot', label: '같은 기기 2인' }, { value: 'online', label: '친구와 온라인 (초대 링크)' }]}
      />
      {mode === 'bot' && (
        <Choice label="봇 난이도" value={level} onChange={(v) => setLevel(v as BotLevel)} choices={[{ value: 'easy', label: '쉬움' }, { value: 'normal', label: '보통' }, { value: 'hard', label: '어려움' }]} />
      )}
      <Choice
        label={game.firstLabel}
        value={first}
        onChange={(v) => setFirst(v as '0' | '1' | 'R')}
        choices={[{ value: '0', label: who[0] }, { value: '1', label: who[1] }, { value: 'R', label: '무작위' }]}
      />
      {game.options.map((o) => (
        <Choice key={o.key} label={o.label} value={extra[o.key]} onChange={(v) => setExtra({ ...extra, [o.key]: v })} choices={o.choices} />
      ))}
      {mode === 'online' && <p className="sub">{loggedIn ? '시작하면 친구에게 보낼 초대 링크가 만들어집니다.' : '온라인 대국은 로그인한 뒤에 할 수 있습니다.'}</p>}
      <div className="acts">
        <button onClick={onCancel}>취소</button>
        <button className="pri" disabled={busy} onClick={start}>
          {mode !== 'online' ? '시작' : loggedIn ? '초대 링크 만들기' : '로그인하기'}
        </button>
      </div>
      {msg && <p className="msg">{msg}</p>}
    </section>
  );
}

function Choice({ label, value, onChange, choices }: { label: string; value: string; onChange: (v: string) => void; choices: { value: string; label: string }[] }) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="opt">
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
