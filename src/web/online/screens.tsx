import { useEffect, useRef, useState } from 'react';
import type { MatchView } from '../../server/service.js';
import { GAMES, type GameEntry } from '../registry.js';
import { api, ApiError, nicknameAvailable, supabase, type Profile } from './client.js';
import { useOnlineMatch } from './useOnlineMatch.js';

const gameOf = (id: string): GameEntry | undefined => GAMES.find((g) => g.id === id);

/** 구글·카카오 로그인은 키를 설정한 뒤 true로 켭니다 (지금은 이메일 + 비밀번호만) */
const SOCIAL_LOGIN = false;
const MIN_PW = 8;
const EMAIL_RE = /^\S+@\S+\.\S+$/;

function authMessage(e: { message?: string; code?: string; status?: number }): string {
  const m = `${e.code ?? ''} ${e.message ?? ''}`.toLowerCase();
  if (m.includes('invalid login') || m.includes('invalid_credentials')) return '이메일 또는 비밀번호가 맞지 않습니다.';
  if (m.includes('email not confirmed') || m.includes('email_not_confirmed')) return '가입 확인 메일의 링크를 먼저 눌러 주세요.';
  if (m.includes('already registered') || m.includes('user_already_exists')) return '이미 가입된 이메일입니다. 로그인해 주세요.';
  if (m.includes('database error')) return '이미 쓰고 있는 닉네임입니다. 다른 닉네임을 골라 주세요.';
  if (m.includes('weak') || m.includes('password should')) return `비밀번호는 ${MIN_PW}자 이상으로 정해 주세요.`;
  if (e.status === 429 || m.includes('rate limit')) return '잠시 후 다시 시도해 주세요.';
  return '처리하지 못했습니다. 잠시 후 다시 시도해 주세요.';
}

/** 닉네임 입력칸: 입력을 멈추면 중복을 바로 확인합니다 */
function NicknameField({ value, onChange, onStatus }: { value: string; onChange: (v: string) => void; onStatus: (ok: boolean) => void }) {
  const [state, setState] = useState<'idle' | 'checking' | 'ok' | 'taken' | 'short'>('idle');
  useEffect(() => {
    const v = value.trim();
    onStatus(false);
    if (!v) return setState('idle');
    if (v.length < 2 || v.length > 16) return setState('short');
    setState('checking');
    let live = true;
    const t = setTimeout(async () => {
      try {
        const ok = await nicknameAvailable(v);
        if (!live) return;
        setState(ok ? 'ok' : 'taken');
        onStatus(ok);
      } catch {
        if (live) setState('idle');
      }
    }, 350);
    return () => { live = false; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  const note = { idle: '', checking: '확인하는 중…', ok: '쓸 수 있는 닉네임입니다.', taken: '이미 쓰고 있는 닉네임입니다.', short: '2~16자로 정해 주세요.' }[state];
  return (
    <label className="fld">
      <span>닉네임</span>
      <input placeholder="2~16자" maxLength={16} value={value} onChange={(e) => onChange(e.target.value)} autoComplete="nickname" />
      <small className={state === 'ok' ? 'good' : state === 'taken' || state === 'short' ? 'bad' : ''}>{note}</small>
    </label>
  );
}

/** 이메일 + 비밀번호 로그인, 회원가입, 비밀번호 찾기 */
export function LoginPanel({ note }: { note?: string }) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [nickname, setNickname] = useState('');
  const [nickOk, setNickOk] = useState(false);
  const [age, setAge] = useState(false);
  const [msg, setMsg] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);

  const go = (m: typeof mode) => { setMode(m); setMsg(''); setDone(''); };

  const oauth = async (provider: 'google' | 'kakao') => {
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.href } });
    if (error) setMsg('이 로그인 방식은 아직 쓸 수 없습니다.');
  };

  const submit = async () => {
    setMsg('');
    if (!EMAIL_RE.test(email)) return setMsg('이메일 주소를 확인해 주세요.');
    setBusy(true);
    try {
      if (mode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pw });
        if (error) setMsg(authMessage(error));
      } else if (mode === 'signup') {
        if (pw.length < MIN_PW) return setMsg(`비밀번호는 ${MIN_PW}자 이상으로 정해 주세요.`);
        if (pw !== pw2) return setMsg('비밀번호 확인이 맞지 않습니다.');
        if (!nickOk) return setMsg('닉네임을 확인해 주세요.');
        if (!age) return setMsg('만 14세 이상만 가입할 수 있습니다.');
        const { data, error } = await supabase.auth.signUp({
          email,
          password: pw,
          options: { data: { nickname: nickname.trim(), age_confirmed: true }, emailRedirectTo: location.origin + location.pathname },
        });
        if (error) return setMsg(authMessage(error));
        // 이미 가입된 이메일이면 Supabase는 신원 정보가 빈 사용자를 돌려줍니다
        if (data.user && data.user.identities?.length === 0) return setMsg('이미 가입된 이메일입니다. 로그인하거나 비밀번호 찾기를 해 주세요.');
        if (!data.session) setDone(`${email}로 가입 확인 메일을 보냈습니다. 메일의 링크를 누르면 가입이 끝나고 바로 로그인됩니다. 메일이 안 보이면 스팸함도 확인해 주세요.`);
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
        if (error) return setMsg(authMessage(error));
        setDone(`${email}로 비밀번호를 다시 정하는 링크를 보냈습니다.`);
      }
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <section className="login">
        <h1>메일을 확인해 주세요</h1>
        <p className="sub">{done}</p>
        <div className="acts"><button onClick={() => go('login')}>로그인 화면으로</button></div>
      </section>
    );
  }

  return (
    <section className="login">
      <h1>{mode === 'login' ? '로그인' : mode === 'signup' ? '회원가입' : '비밀번호 찾기'}</h1>
      {note && mode === 'login' && <p className="sub">{note}</p>}
      {SOCIAL_LOGIN && mode === 'login' && (
        <>
          <div className="acts col">
            <button className="google" onClick={() => oauth('google')}>구글로 계속하기</button>
            <button className="kakao" onClick={() => oauth('kakao')}>카카오로 계속하기</button>
          </div>
          <p className="or">또는 이메일</p>
        </>
      )}
      <form className="form" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <label className="fld">
          <span>이메일</span>
          <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'forgot' && (
          <label className="fld">
            <span>비밀번호</span>
            <input type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} placeholder={mode === 'signup' ? `${MIN_PW}자 이상` : ''} value={pw} onChange={(e) => setPw(e.target.value)} />
          </label>
        )}
        {mode === 'signup' && (
          <>
            <label className="fld">
              <span>비밀번호 확인</span>
              <input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} />
            </label>
            <NicknameField value={nickname} onChange={setNickname} onStatus={setNickOk} />
            <label className="check">
              <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
              만 14세 이상입니다
            </label>
          </>
        )}
        <p className="msg" role="status">{msg}</p>
        <button className="pri wide" disabled={busy}>
          {mode === 'login' ? '로그인' : mode === 'signup' ? '가입하기' : '재설정 링크 받기'}
        </button>
      </form>
      <div className="links">
        {mode === 'login' ? (
          <>
            <button className="link" onClick={() => go('signup')}>회원가입</button>
            <button className="link" onClick={() => go('forgot')}>비밀번호를 잊으셨나요?</button>
          </>
        ) : (
          <button className="link" onClick={() => go('login')}>로그인으로 돌아가기</button>
        )}
      </div>
    </section>
  );
}

/** 비밀번호 찾기 링크로 들어온 사람: 새 비밀번호 정하기 */
export function NewPasswordPanel({ onDone }: { onDone: () => void }) {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState('');
  const save = async () => {
    if (pw.length < MIN_PW) return setMsg(`비밀번호는 ${MIN_PW}자 이상으로 정해 주세요.`);
    if (pw !== pw2) return setMsg('비밀번호 확인이 맞지 않습니다.');
    const { error } = await supabase.auth.updateUser({ password: pw });
    if (error) return setMsg(authMessage(error));
    onDone();
  };
  return (
    <section className="login">
      <h1>새 비밀번호 정하기</h1>
      <form className="form" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <label className="fld"><span>새 비밀번호</span><input type="password" autoComplete="new-password" placeholder={`${MIN_PW}자 이상`} value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <label className="fld"><span>새 비밀번호 확인</span><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
        <p className="msg" role="status">{msg}</p>
        <button className="pri wide">저장</button>
      </form>
    </section>
  );
}

/** 프로필이 없는 사람(예전 방식으로 가입): 닉네임과 만 14세 이상 확인 */
export function ProfileSetup({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [nickname, setNickname] = useState('');
  const [nickOk, setNickOk] = useState(false);
  const [age, setAge] = useState(false);
  const [msg, setMsg] = useState('');

  const save = async () => {
    const { error } = await supabase.from('profiles').insert({ id: userId, nickname: nickname.trim(), age_confirmed_at: new Date().toISOString() });
    if (error) return setMsg(error.code === '23505' ? '이미 쓰고 있는 닉네임입니다.' : '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    onDone();
  };

  return (
    <section className="login">
      <h1>처음 오셨네요</h1>
      <p className="sub">대국에서 상대에게 보일 닉네임을 정해 주세요.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (nickOk && age) save(); }}>
        <NicknameField value={nickname} onChange={setNickname} onStatus={setNickOk} />
        <label className="check">
          <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
          만 14세 이상입니다
        </label>
        <p className="msg" role="status">{msg}</p>
        <div className="acts">
          <button className="link" type="button" onClick={() => supabase.auth.signOut()}>로그아웃</button>
          <button className="pri" disabled={!nickOk || !age}>시작하기</button>
        </div>
      </form>
    </section>
  );
}

/** 메인 홀: 방 코드를 입력해 대기실로 들어갑니다 */
export function CodeEntry({ loggedIn, onLogin, onJoined }: { loggedIn: boolean; onLogin: () => void; onJoined: (id: string) => void }) {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const join = async () => {
    if (!loggedIn) return onLogin();
    if (code.length < 6) return setMsg('방 코드 6자리를 입력해 주세요.');
    setBusy(true);
    setMsg('');
    try {
      const v = await api({ action: 'join', code });
      onJoined(v.id);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '방에 들어가지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="hall">
      <h2>방 코드로 입장</h2>
      <form className="field" onSubmit={(e) => { e.preventDefault(); join(); }}>
        <input
          className="code-in"
          placeholder="ABC123"
          maxLength={6}
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
          aria-label="방 코드"
          autoCapitalize="characters"
          spellCheck={false}
        />
        <button className="pri" disabled={busy}>{loggedIn ? '입장' : '로그인하고 입장'}</button>
      </form>
      <p className="msg" role="status">{msg}</p>
    </section>
  );
}

/** 온라인 대국 방: 시작 전에는 대기실(방 코드, 참가자, 방장의 시작 버튼), 시작하면 게임 화면 */
export function OnlineRoom({ id, onHome }: { id: string; onHome: () => void }) {
  const { mv, match, error, resign, start, leave, busy } = useOnlineMatch(id);
  const [sure, setSure] = useState(false);

  if (!mv || !match) return <p className="sub">{error || '방을 불러오는 중입니다…'}</p>;
  const game = gameOf(mv.game);
  if (!game) return <p className="sub">이 게임은 아직 화면이 없습니다.</p>;

  if (mv.status === 'waiting') {
    const full = mv.names[0] !== null && mv.names[1] !== null;
    return (
      <section className="lobby">
        <p className="eyebrow">대기실 · {game.name} · {mv.isPublic ? '공개 방' : '비공개 방'}</p>
        <div className="room-code">
          <span>방 코드</span>
          <strong>{mv.inviteCode}</strong>
        </div>
        <p className="sub">{!mv.host ? '방장이 시작하면 대국이 시작됩니다.' : mv.isPublic ? '로비의 방 목록에 올라가 있습니다. 친구에게 방 코드를 알려 줘도 됩니다.' : '친구에게 방 코드를 알려 주세요. 친구가 메인 홀에서 코드를 입력하면 이 방에 들어옵니다.'}</p>
        <ul className="players">
          {[0, 1].map((p) => (
            <li key={p} className={`p${p} ${mv.names[p] ? '' : 'empty'}`}>
              <span className="dot" />
              <span className="nm">{mv.names[p] ?? '빈 자리 · 기다리는 중…'}</span>
              {mv.names[p] && <small>{p === mv.seat ? '나' : '상대'}{p === 0 ? ' · 방장' : ''}</small>}
            </li>
          ))}
        </ul>
        <div className="acts">
          <button onClick={() => leave().then(onHome)}>{mv.host ? '방 닫기' : '나가기'}</button>
          {mv.host && (
            <button className="pri" disabled={!full || busy} onClick={start}>
              {full ? '대국 시작' : '상대를 기다리는 중'}
            </button>
          )}
        </div>
        {error && <p className="msg">{error}</p>}
      </section>
    );
  }

  if (mv.status === 'cancelled') {
    return (
      <section className="invite">
        <h1>취소된 대국입니다</h1>
        <div className="acts"><button onClick={onHome}>게임 목록</button></div>
      </section>
    );
  }

  const opp = mv.seat === 0 ? 1 : 0;
  return (
    <>
      <div className="online-bar">
        <span>{mv.ranked ? <span className="badge">랭크전</span> : '온라인 대국'} · 상대 <strong>{mv.names[opp]}</strong></span>
        {mv.ranked && mv.ratingChange && (
          <span className={`delta ${mv.ratingChange[mv.seat] >= 0 ? 'up' : 'down'}`}>
            레이팅 {mv.ratingChange[mv.seat] >= 0 ? '+' : ''}{mv.ratingChange[mv.seat]}
          </span>
        )}
        {mv.result?.reason === 'resign' && (
          <span className="status">{mv.result.winner === mv.seat ? `${mv.names[opp]} 님이 기권해 내가 이겼습니다` : '기권했습니다'}</span>
        )}
        {mv.status === 'playing' && (sure ? (
          <span className="acts">
            <button onClick={() => setSure(false)}>계속 두기</button>
            <button className="danger" onClick={() => { setSure(false); resign(); }}>기권 확정</button>
          </span>
        ) : (
          <button onClick={() => setSure(true)}>기권</button>
        ))}
      </div>
      {error && <p className="msg">{error}</p>}
      <game.Component m={match} />
    </>
  );
}

const STATUS_TEXT: Record<MatchView['status'], string> = { waiting: '대기실', playing: '진행 중', over: '끝남', cancelled: '취소됨' };

/** 홈: 진행 중인 내 온라인 대국 */
export function MyMatches({ profile, onOpen }: { profile: Profile; onOpen: (id: string) => void }) {
  const [rows, setRows] = useState<{ id: string; game: string; status: MatchView['status']; seat0: string | null; seat1: string | null }[] | null>(null);
  useEffect(() => {
    supabase
      .from('matches')
      .select('id, game, status, seat0, seat1')
      .in('status', ['waiting', 'playing'])
      .order('updated_at', { ascending: false })
      .limit(10)
      .then(({ data }) => setRows(data ?? []));
  }, [profile.id]);
  if (!rows?.length) return null;
  return (
    <section className="mine">
      <h2>진행 중인 온라인 대국</h2>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <span>{gameOf(r.game)?.name ?? r.game} · {STATUS_TEXT[r.status]}</span>
            <button onClick={() => onOpen(r.id)}>이어서 하기</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface OpenRoom { id: string; code: string; host: string; config: Record<string, unknown>; created_at: string }

const ago = (t: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000));
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : `${Math.floor(m / 60)}시간 전`;
};

/** 게임 로비: 상대를 기다리는 공개 방 목록 (몇 초마다 새로 고침) */
export function OpenRooms({ game, loggedIn, onLogin, onJoined }: { game: GameEntry; loggedIn: boolean; onLogin: () => void; onJoined: (id: string) => void }) {
  const [rooms, setRooms] = useState<OpenRoom[] | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState('');

  useEffect(() => {
    if (!loggedIn) return;
    let live = true;
    const load = async () => {
      const { data, error } = await supabase.rpc('list_open_rooms', { game_id: game.id });
      if (live && !error) setRooms(data as OpenRoom[]);
    };
    load();
    const t = setInterval(load, 5000);
    const onVisible = () => document.visibilityState === 'visible' && load();
    document.addEventListener('visibilitychange', onVisible);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); };
  }, [game.id, loggedIn]);

  // 방 설정을 사람이 읽는 말로 (예: 3판 2선승)
  const summary = (cfg: Record<string, unknown>) =>
    game.options
      .map((o) => o.choices.find((c) => c.value === String(cfg[o.key]))?.label)
      .filter(Boolean)
      .join(' · ');

  const join = async (r: OpenRoom) => {
    setBusy(r.id);
    setMsg('');
    try {
      const v = await api({ action: 'join', code: r.code });
      onJoined(v.id);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '방에 들어가지 못했습니다.');
      setRooms((rs) => rs?.filter((x) => x.id !== r.id) ?? null);
    } finally {
      setBusy('');
    }
  };

  return (
    <section className="rooms">
      <h2>공개 방</h2>
      {!loggedIn ? (
        <div className="empty-box">
          <p>로그인하면 상대를 기다리는 방을 보고 바로 들어갈 수 있습니다.</p>
          <button className="pri" onClick={onLogin}>로그인</button>
        </div>
      ) : rooms === null ? (
        <p className="sub">불러오는 중입니다…</p>
      ) : rooms.length === 0 ? (
        <div className="empty-box"><p>지금 열린 방이 없습니다. 왼쪽에서 공개 방을 만들어 보세요.</p></div>
      ) : (
        <ul>
          {rooms.map((r) => (
            <li key={r.id}>
              <div>
                <span><strong>{r.host}</strong> 님의 방</span>
                <small>{[summary(r.config), ago(r.created_at)].filter(Boolean).join(' · ')}</small>
              </div>
              <button className="pri" disabled={!!busy} onClick={() => join(r)}>{busy === r.id ? '들어가는 중…' : '입장'}</button>
            </li>
          ))}
        </ul>
      )}
      {msg && <p className="msg">{msg}</p>}
    </section>
  );
}

interface MyRating { rating: number; games: number; wins: number; losses: number; draws: number }
interface BoardRow extends MyRating { nickname: string }

/** 로비: 랜덤 매칭(랭크전)과 순위표 */
export function RankedPanel({ game, profile, onLogin, onJoined }: { game: GameEntry; profile: Profile | null; onLogin: () => void; onJoined: (id: string) => void }) {
  const [mine, setMine] = useState<MyRating | null>(null);
  const [board, setBoard] = useState<BoardRow[] | null>(null);
  const [since, setSince] = useState<number | null>(null); // 매칭을 찾기 시작한 시각
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState('');
  const joined = useRef(onJoined);
  joined.current = onJoined;

  useEffect(() => {
    if (!profile) return;
    let live = true;
    (async () => {
      const [r, b] = await Promise.all([
        supabase.from('ratings').select('rating, games, wins, losses, draws').eq('user_id', profile.id).eq('game', game.id).maybeSingle(),
        supabase.rpc('leaderboard', { game_id: game.id }),
      ]);
      if (!live) return;
      setMine((r.data as MyRating | null) ?? { rating: 1500, games: 0, wins: 0, losses: 0, draws: 0 });
      if (!b.error) setBoard(b.data as BoardRow[]);
    })();
    return () => { live = false; };
  }, [game.id, profile]);

  // 찾는 동안 3초마다 서버에 물어봅니다. 서버는 이것으로 내가 아직 기다리는 중임을 압니다.
  useEffect(() => {
    if (since === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await api<{ matched: string | null }>({ action: 'queue', game: game.id });
        if (!live) return;
        if (r.matched) {
          setSince(null);
          joined.current(r.matched);
          return;
        }
      } catch (e) {
        if (!live) return;
        setMsg(e instanceof ApiError ? e.message : '매칭 서버에 연결하지 못했습니다.');
        setSince(null);
        return;
      }
      timer = setTimeout(tick, 3000);
    };
    tick();
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const bye = () => { api({ action: 'unqueue' }).catch(() => {}); };
    window.addEventListener('pagehide', bye);
    return () => {
      live = false;
      clearTimeout(timer);
      clearInterval(clock);
      window.removeEventListener('pagehide', bye);
      bye(); // 취소하거나 화면을 떠나면 대기열에서 빠집니다
    };
  }, [since, game.id]);

  const startQueue = () => {
    if (!profile) return onLogin();
    setMsg('');
    setNow(Date.now());
    setSince(Date.now());
  };
  const cancel = () => {
    setSince(null);
  };

  const secs = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
  const record = (r: MyRating) => `${r.wins}승 ${r.losses}패${r.draws ? ` ${r.draws}무` : ''}`;

  return (
    <section className="ranked">
      <div className="queue-box">
        <h2>랜덤 매칭</h2>
        <p className="sub">같은 게임을 기다리는 사람과 바로 대국합니다. 결과는 레이팅에 반영됩니다. 선은 무작위{game.options.length ? ', 설정은 기본값' : ''}으로 정합니다.</p>
        {profile && mine && (
          <p className="my-rating">
            내 레이팅 <strong>{mine.rating}</strong>
            <small>{mine.games ? record(mine) : '아직 랭크전 기록이 없습니다'}</small>
          </p>
        )}
        {since === null ? (
          <button className="pri big" onClick={startQueue}>{profile ? '매칭 시작' : '로그인하고 매칭하기'}</button>
        ) : (
          <div className="searching">
            <span className="dot" aria-hidden="true" />
            <span>상대를 찾는 중… {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
            <button onClick={cancel}>취소</button>
          </div>
        )}
        {msg && <p className="msg">{msg}</p>}
      </div>
      <div className="ladder">
        <h2>순위표</h2>
        {!profile ? (
          <p className="sub">로그인하면 순위를 볼 수 있습니다.</p>
        ) : board === null ? (
          <p className="sub">불러오는 중입니다…</p>
        ) : board.length === 0 ? (
          <p className="sub">아직 랭크전 기록이 없습니다. 첫 번째 주인공이 되어 보세요.</p>
        ) : (
          <ol>
            {board.slice(0, 10).map((r, i) => (
              <li key={r.nickname} className={r.nickname === profile.nickname ? 'me' : ''}>
                <span className="rank">{i + 1}</span>
                <span className="who">{r.nickname}</span>
                <span className="pts">{r.rating}</span>
                <small>{record(r)}</small>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}
