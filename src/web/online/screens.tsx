import { useEffect, useRef, useState } from 'react';
import { BOT_LABEL, BOT_OFFER_MS, DISCONNECT_MS, PLACEMENT_GAMES, PLACEMENT_BOTS, rankedTime, TIME_PRESETS, type MatchView, type TimeControl } from '../../server/service.js';
import { GAMES, type GameEntry } from '../registry.js';
import { api, ApiError, nicknameAvailable, supabase, type Profile } from './client.js';
import { useOnlineMatch } from './useOnlineMatch.js';
import { ReplayViewer } from '../Replay.js';
import { MemoLayer } from '../Memo.js';
import type { Seat } from '../../core/game.js';
import { disablePush, enablePush, pushEnabled, pushSupported } from './notify.js';
import { SafetyButton, TermsCheck } from './safety.js';
import { TERMS_VERSION } from '../legal/operator.js';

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
  const [terms, setTerms] = useState(false);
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
        if (!terms) return setMsg('이용약관과 개인정보 수집·이용에 동의해 주세요.');
        const { data, error } = await supabase.auth.signUp({
          email,
          password: pw,
          options: { data: { nickname: nickname.trim(), age_confirmed: true, terms_version: TERMS_VERSION }, emailRedirectTo: location.origin + location.pathname },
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
              (필수) 만 14세 이상입니다
            </label>
            <TermsCheck checked={terms} onChange={setTerms} />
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
  const [terms, setTerms] = useState(false);
  const [msg, setMsg] = useState('');

  const save = async () => {
    const { error } = await supabase.from('profiles').insert({ id: userId, nickname: nickname.trim(), age_confirmed_at: new Date().toISOString(), terms_version: TERMS_VERSION, terms_agreed_at: new Date().toISOString() });
    if (error) return setMsg(error.code === '23505' ? '이미 쓰고 있는 닉네임입니다.' : '저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    onDone();
  };

  return (
    <section className="login">
      <h1>처음 오셨네요</h1>
      <p className="sub">대국에서 상대에게 보일 닉네임을 정해 주세요.</p>
      <form className="form" onSubmit={(e) => { e.preventDefault(); if (nickOk && age && terms) save(); }}>
        <NicknameField value={nickname} onChange={setNickname} onStatus={setNickOk} />
        <label className="check">
          <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
          (필수) 만 14세 이상입니다
        </label>
        <TermsCheck checked={terms} onChange={setTerms} />
        <p className="msg" role="status">{msg}</p>
        <div className="acts">
          <button className="link" type="button" onClick={() => supabase.auth.signOut()}>로그아웃</button>
          <button className="pri" disabled={!nickOk || !age || !terms}>시작하기</button>
        </div>
      </form>
    </section>
  );
}

/** 화면 위치 표시: 메인 홀 › 게임 로비 › 대기실 */
export function Crumbs({ items }: { items: { label: string; onClick?: () => void }[] }) {
  return (
    <nav className="crumbs" aria-label="현재 위치">
      <ol>
        {items.map((it, i) => (
          <li key={i}>
            {it.onClick && i < items.length - 1 ? <button onClick={it.onClick}>{it.label}</button> : <span aria-current={i === items.length - 1 ? 'page' : undefined}>{it.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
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
export function OnlineRoom({ id, onHome, onLobby, userId }: { id: string; onHome: () => void; onLobby?: (game: GameEntry) => void; userId?: string }) {
  const { mv, match, error, resign, start, leave, busy, refresh } = useOnlineMatch(id);
  const [sure, setSure] = useState(false);
  const [frames, setFrames] = useState<unknown[] | null>(null);
  const [rpBusy, setRpBusy] = useState(false);

  if (!mv || !match) return <p className="sub">{error || '방을 불러오는 중입니다…'}</p>;
  const game = gameOf(mv.game);
  if (!game) return <p className="sub">이 게임은 아직 화면이 없습니다.</p>;

  if (mv.status === 'waiting') {
    const full = mv.names.every((x) => x !== null);
    const many = mv.names.length > 2;
    return (
      <section className="room-wait" data-game={game.id}>
        <Crumbs items={[{ label: '메인 홀', onClick: onHome }, ...(onLobby ? [{ label: `${game.name} 로비`, onClick: () => onLobby(game) }] : []), { label: '대기실' }]} />
        <div className="room-ticket">
          <div className="room-code">
            <p className="place">대기실 · {game.name}</p>
            <span>방 코드</span>
            <strong>{mv.inviteCode}</strong>
            <ul className="room-facts">
              <li>{mv.isPublic ? '공개 방' : '비공개 방'}</li>
              <li>{timeLabel(mv.timeControl, mv.game)}</li>
              <li>{mv.names.filter(Boolean).length} / {mv.names.length}명</li>
            </ul>
          </div>
          <div className="room-body">
        <p className="sub">{!mv.host ? '방장이 시작하면 대국이 시작됩니다.' : mv.isPublic ? '로비의 방 목록에 올라가 있습니다. 친구에게 방 코드를 알려 줘도 됩니다.' : '친구에게 방 코드를 알려 주세요. 친구가 메인 홀에서 코드를 입력하면 이 방에 들어옵니다.'}</p>
        <ul className="players">
          {mv.names.map((nm, p) => (
            <li key={p} className={`p${p} ${nm ? '' : 'empty'}`}>
              <span className="dot" />
              <span className="nm">{nm ?? '빈 자리 · 기다리는 중…'}</span>
              {nm && <small>{p === mv.seat ? '나' : many ? `${p + 1}번 자리` : '상대'}{p === 0 ? ' · 방장' : ''}</small>}
              {nm && p !== mv.seat && <SafetyButton matchId={mv.id} seat={p} name={nm} host={mv.host} />}
            </li>
          ))}
        </ul>
        <div className="acts">
          <button onClick={() => leave().then(onHome)}>{mv.host ? '방 닫기' : '나가기'}</button>
          {mv.host && (
            <button className="pri" disabled={!full || busy} onClick={start}>
              {full ? '대국 시작' : many ? `${mv.names.filter(Boolean).length} / ${mv.names.length}명 · 기다리는 중` : '상대를 기다리는 중'}
            </button>
          )}
        </div>
        {error && <p className="msg">{error}</p>}
          </div>
        </div>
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
  const many = mv.names.length > 2;
  const loser = (mv.result?.detail as { loser?: number } | undefined)?.loser;
  const others = mv.names.filter((_, p) => p !== mv.seat).join(', ');
  if (frames) return <ReplayViewer game={game} frames={frames} name={match.name} seat={mv.seat as Seat} onClose={() => setFrames(null)} />;
  const openReplay = async () => {
    setRpBusy(true);
    try {
      const r = await api<{ frames: unknown[] }>({ action: 'replay', id });
      setFrames(r.frames);
    } catch { /* 아래 오류 줄에 표시하지 않고 버튼만 되살립니다 */ } finally {
      setRpBusy(false);
    }
  };
  return (
    <>
      <div className="online-bar">
        <span>{mv.ranked ? <span className="badge">랭크전</span> : '온라인 대국'} · {many ? '함께' : '상대'} <strong>{many ? others : mv.names[opp]}</strong></span>
        {mv.ranked && mv.ratingChange && (
          <span className={`delta ${mv.ratingChange[mv.seat] >= 0 ? 'up' : 'down'}`}>
            레이팅 {mv.ratingChange[mv.seat] >= 0 ? '+' : ''}{mv.ratingChange[mv.seat]}
          </span>
        )}
        <small className="tc">{timeLabel(mv.timeControl, mv.game)}</small>
        {mv.names.map((nm, p) => (nm && p !== mv.seat ? <SafetyButton key={p} matchId={mv.id} seat={p} name={nm} label={many ? `${nm} 신고·차단` : undefined} /> : null))}
        <OppVacation mv={mv} />
        {many && (mv.result?.reason === 'resign' || mv.result?.reason === 'timeout' || mv.result?.reason === 'disconnect') && loser !== undefined && (
          <span className="status">{loser === mv.seat ? (mv.result.reason === 'resign' ? '기권했습니다' : mv.result.reason === 'disconnect' ? '연결이 끊겨 꼴찌가 되었습니다' : '시간이 다 되어 꼴찌가 되었습니다') : `${mv.names[loser]} 님이 ${mv.result.reason === 'resign' ? '기권해' : mv.result.reason === 'disconnect' ? '연결이 끊겨' : '시간을 넘겨'} 대국이 끝났습니다`}</span>
        )}
        {!many && mv.result?.reason === 'disconnect' && (
          <span className="status">{mv.result.winner === mv.seat ? `${mv.names[opp]} 님의 연결이 끊겨 내가 이겼습니다` : '연결이 끊겨 패배했습니다'}</span>
        )}
        {!many && mv.result?.reason === 'resign' && (
          <span className="status">{mv.result.winner === mv.seat ? `${mv.names[opp]} 님이 기권해 내가 이겼습니다` : '기권했습니다'}</span>
        )}
        {!many && mv.result?.reason === 'timeout' && (
          <span className="status">{mv.result.winner === mv.seat ? `${mv.names[opp]} 님의 시간이 다 되어 내가 이겼습니다` : mv.result.winner === null ? '두 사람 모두 시간이 다 되었습니다' : '시간이 다 되어 패배했습니다'}</span>
        )}
        {mv.status === 'over' && <button disabled={rpBusy} onClick={openReplay}>{rpBusy ? '불러오는 중…' : '다시보기'}</button>}
        {mv.status === 'playing' && (sure ? (
          <span className="acts">
            <button onClick={() => setSure(false)}>계속 두기</button>
            <button className="danger" onClick={() => { setSure(false); resign(); }}>기권 확정</button>
          </span>
        ) : (
          <button onClick={() => setSure(true)}>기권</button>
        ))}
      </div>
      {mv.status === 'playing' && <Clocks mv={mv} onExpire={refresh} />}
      {mv.status === 'playing' && mv.ranked && <AwayNote mv={mv} />}
      {userId && <PushHint mv={mv} userId={userId} />}
      {error && <p className="msg">{error}</p>}
      <MemoLayer storageKey={`match:${mv.id}`}>
        <game.Component m={match} />
      </MemoLayer>
    </>
  );
}

/** 랭크전: 연결이 끊긴 사람이 있으면 남은 시간을 알려 주고, 내 쪽에는 화면을 떠나지 말라고 알립니다 */
function AwayNote({ mv }: { mv: MatchView }) {
  const [now, setNow] = useState(Date.now());
  const got = useRef(Date.now());
  useEffect(() => { got.current = Date.now(); }, [mv]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const gone = (mv.away ?? []).flatMap((ms, p) => (ms !== null && p !== mv.seat ? [{ p, left: DISCONNECT_MS - ms - (now - got.current) }] : []));
  if (!gone.length) return <p className="away-note quiet">랭크전 중 화면을 떠나 {DISCONNECT_MS / 1000}초가 지나면 연결 끊김 패배가 됩니다.</p>;
  return (
    <p className="away-note" role="status">
      {gone.map(({ p, left }) => `${mv.names[p] ?? '상대'} 님의 연결이 끊겼습니다. ${Math.max(0, Math.ceil(left / 1000))}초 안에 돌아오지 않으면 패배합니다.`).join(' ')}
    </p>
  );
}

const STATUS_TEXT: Record<MatchView['status'], string> = { waiting: '대기실', playing: '진행 중', over: '끝남', cancelled: '취소됨' };

/** 홈: 진행 중인 내 온라인 대국 */
export function MyMatches({ profile, onOpen }: { profile: Profile; onOpen: (id: string) => void }) {
  type Row = SeatRow & { id: string; game: string; status: MatchView['status']; time_control: TimeControl; deadline0: string | null; deadline1: string | null; deadline2: string | null; deadline3: string | null };
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      supabase
        .from('matches')
        .select('id, game, status, seats, seat0, seat1, seat2, seat3, time_control, deadline0, deadline1, deadline2, deadline3')
        .in('status', ['waiting', 'playing'])
        .or(mineFilter(profile.id))
        .order('updated_at', { ascending: false })
        .limit(20)
        .then(({ data }) => live && setRows((data as Row[]) ?? []));
    load();
    const t = setInterval(load, 30000);
    return () => { live = false; clearInterval(t); };
  }, [profile.id]);
  // 내 차례인 대국(마감이 걸린 대국)을 마감이 급한 순서로 위에 둡니다
  const dls = (r: Row) => [r.deadline0, r.deadline1, r.deadline2, r.deadline3].slice(0, r.seats ?? 2);
  const mine = (r: Row) => dls(r)[mySeat(r, profile.id)] ?? null;
  const theirs = (r: Row) => dls(r).some((d, p) => d && p !== mySeat(r, profile.id));
  const sorted = [...(rows ?? [])].sort((a, b) => (mine(a) ? Date.parse(mine(a)!) : Infinity) - (mine(b) ? Date.parse(mine(b)!) : Infinity));
  const note = (r: Row) => {
    if (r.status !== 'playing') return STATUS_TEXT[r.status];
    const d = mine(r);
    if (d) return `내 차례 · ${fmtLeft(Date.parse(d) - Date.now())} 남음`;
    if (theirs(r)) return (r.seats ?? 2) > 2 ? '다른 사람 차례' : '상대 차례';
    return STATUS_TEXT[r.status];
  };
  if (!sorted.length) return null;
  return (
    <section className="mine">
      <h2>진행 중인 온라인 대국</h2>
      <ul>
        {sorted.map((r) => (
          <li key={r.id} className={mine(r) ? 'my-turn' : ''}>
            <span>{gameOf(r.game)?.name ?? r.game} · {r.time_control?.kind === 'async' ? '비동기 · ' : ''}{note(r)}</span>
            <button onClick={() => onOpen(r.id)}>이어서 하기</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface OpenRoom { id: string; code: string; host: string; config: Record<string, unknown>; time_control: TimeControl; seats: number; filled: number; created_at: string }

/** 내가 앉은 대국을 고르는 조건 (좌석 네 개 중 하나) */
export type SeatRow = { seats?: number; seat0: string | null; seat1: string | null; seat2?: string | null; seat3?: string | null };
export const mineFilter = (id: string) => `seat0.eq.${id},seat1.eq.${id},seat2.eq.${id},seat3.eq.${id}`;
export const mySeat = (r: SeatRow, id: string) => [r.seat0, r.seat1, r.seat2, r.seat3].indexOf(id);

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
                <small>{[r.seats > 2 ? `${r.filled} / ${r.seats}명` : '', timeLabel(r.time_control, game.id), summary(r.config), ago(r.created_at)].filter(Boolean).join(' · ')}</small>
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
interface BoardRow extends MyRating { nickname: string; game_count?: number }

/** 시즌 이름 '2027-1' → '2027년 1시즌 (1~3월)' */
export function seasonLabel(id: string): string {
  const [y, q] = id.split('-').map(Number);
  return `${y}년 ${q}시즌 (${q * 3 - 2}~${q * 3}월)`;
}
/** 지금 시즌 (한국 시간 분기) */
export function currentSeason(now = Date.now()): string {
  const d = new Date(now + 9 * 3_600_000);
  return `${d.getUTCFullYear()}-${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

/** 로비: 랜덤 매칭(랭크전)과 순위표 */
export function RankedPanel({ game, profile, onLogin, onJoined }: { game: GameEntry; profile: Profile | null; onLogin: () => void; onJoined: (id: string) => void }) {
  const [mine, setMine] = useState<MyRating | null>(null);
  const [board, setBoard] = useState<BoardRow[] | null>(null);
  const [tab, setTab] = useState<'game' | 'all' | 'past'>('game');
  const [past, setPast] = useState<string[]>([]);
  const [pastPick, setPastPick] = useState('');
  const [botBusy, setBotBusy] = useState(false);
  const [since, setSince] = useState<number | null>(null); // 매칭을 찾기 시작한 시각
  const [now, setNow] = useState(Date.now());
  const [msg, setMsg] = useState('');
  const rankedOpts = game.options.filter((o) => game.rankedOptions?.includes(o.key));
  const [opts, setOpts] = useState<Record<string, string>>(() => Object.fromEntries(rankedOpts.map((o) => [o.key, o.choices[0].value])));
  const optsKey = JSON.stringify(opts);
  const joined = useRef(onJoined);
  joined.current = onJoined;

  useEffect(() => {
    if (!profile) return;
    let live = true;
    (async () => {
      const r = await supabase.from('ratings').select('rating, season_games, wins, losses, draws, season').eq('user_id', profile.id).eq('game', game.id).maybeSingle();
      if (!live) return;
      const d = r.data as (Omit<MyRating, 'games'> & { season_games: number; season: string }) | null;
      // 시즌이 바뀌고 아직 넘기기 전이면 새 시즌 기준(절반 되돌린 점수, 배치 0판)으로 보여 줍니다
      setMine(!d ? { rating: 1500, games: 0, wins: 0, losses: 0, draws: 0 }
        : d.season !== currentSeason() ? { rating: Math.round((d.rating + 1500) / 2), games: 0, wins: 0, losses: 0, draws: 0 }
        : { rating: d.rating, games: d.season_games, wins: d.wins, losses: d.losses, draws: d.draws });
    })();
    supabase.rpc('past_seasons', { game_id: game.id }).then(({ data }) => {
      if (!live) return;
      const l = ((data as { season: string }[] | null) ?? []).map((x) => x.season);
      setPast(l);
      setPastPick((p) => p || l[0] || '');
    });
    return () => { live = false; };
  }, [game.id, profile]);

  // 순위표: 이 게임 / 전체 통합 / 지난 시즌
  useEffect(() => {
    if (!profile) return;
    let live = true;
    setBoard(null);
    const q = tab === 'game' ? supabase.rpc('leaderboard', { game_id: game.id })
      : tab === 'all' ? supabase.rpc('leaderboard_all')
      : pastPick ? supabase.rpc('season_board', { game_id: game.id, season_id: pastPick }) : null;
    if (!q) { setBoard([]); return; }
    q.then(({ data, error }) => { if (live && !error) setBoard(data as BoardRow[]); });
    return () => { live = false; };
  }, [game.id, profile, tab, pastPick]);

  // 찾는 동안 3초마다 서버에 물어봅니다. 서버는 이것으로 내가 아직 기다리는 중임을 압니다.
  useEffect(() => {
    if (since === null) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const r = await api<{ matched: string | null }>({ action: 'queue', game: game.id, options: JSON.parse(optsKey) });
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
  }, [since, game.id, optsKey]);

  const startQueue = () => {
    if (!profile) return onLogin();
    setMsg('');
    setNow(Date.now());
    setSince(Date.now());
  };
  const cancel = () => {
    setSince(null);
  };
  /** 사람을 오래 기다렸을 때: 내 레이팅 구간의 AI와 바로 랭크전 */
  const playBot = async () => {
    setBotBusy(true);
    try {
      const r = await api<{ matched: string | null }>({ action: 'queue', game: game.id, options: opts, bot: true });
      setSince(null);
      if (r.matched) joined.current(r.matched);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : 'AI 대국을 만들지 못했습니다.');
    } finally {
      setBotBusy(false);
    }
  };
  const placing = mine !== null && mine.games < PLACEMENT_GAMES;
  const tierOf = (r: number) => BOT_LABEL[r < 1400 ? 'easy' : r < 1600 ? 'normal' : 'hard'];

  const secs = since === null ? 0 : Math.max(0, Math.floor((now - since) / 1000));
  const record = (r: MyRating) => `${r.wins}승 ${r.losses}패${r.draws ? ` ${r.draws}무` : ''}`;

  return (
    <section className="ranked">
      <div className="queue-box">
        <h2>랜덤 매칭</h2>
        <p className="season">{seasonLabel(currentSeason())}</p>
        <p className="sub">{rankedOpts.length ? '비슷한 레이팅의 사람이 모이면 바로 대국합니다.' : '비슷한 레이팅의 사람과 바로 대국합니다.'} 직전 상대와는 바로 다시 붙지 않습니다. 선은 {game.id === 'one-two-three-poker' ? '레이팅이 높은 사람(같으면 무작위)' : '무작위'}{game.options.length > rankedOpts.length ? ', 설정은 기본값' : ''}이고 시간은 {timeLabel(TIME_PRESETS[rankedTime(game.id)], game.id)}입니다. 대국 중 화면을 떠나 {DISCONNECT_MS / 1000}초가 지나면 집니다.</p>
        {rankedOpts.map((o) => (
          <div key={o.key} className="opt" role="radiogroup" aria-label={o.label}>
            {o.choices.map((c) => (
              <label key={c.value} className={opts[o.key] === c.value ? 'on' : ''}>
                <input type="radio" disabled={since !== null} checked={opts[o.key] === c.value} onChange={() => setOpts({ ...opts, [o.key]: c.value })} />
                {c.label}
              </label>
            ))}
          </div>
        ))}
        {profile && mine && (
          <p className="my-rating">
            내 레이팅 <strong>{mine.rating}</strong>
            <small>{mine.games ? record(mine) : '이번 시즌 기록이 없습니다'}</small>
          </p>
        )}
        {profile && placing && (
          <p className="placement">
            배치 경기 {mine!.games} / {PLACEMENT_GAMES} · 다음 상대 AI({BOT_LABEL[PLACEMENT_BOTS[mine!.games]]}). 배치 중에는 점수가 크게 움직이고, {PLACEMENT_GAMES}판을 마치면 순위표에 오릅니다.
          </p>
        )}
        {since === null ? (
          <button className="pri big" onClick={startQueue}>{!profile ? '로그인하고 매칭하기' : placing ? '배치 경기 시작' : '매칭 시작'}</button>
        ) : (
          <div className="searching">
            <span className="dot" aria-hidden="true" />
            <span>{rankedOpts.length ? '사람을 모으는 중…' : '상대를 찾는 중…'} {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}</span>
            <button onClick={cancel}>취소</button>
          </div>
        )}
        {since !== null && mine && now - since >= BOT_OFFER_MS && (
          <div className="bot-offer">
            <span>사람이 없나요? 내 레이팅 구간의 AI({tierOf(mine.rating)})와 바로 랭크전을 둘 수 있습니다.</span>
            <button disabled={botBusy} onClick={playBot}>AI와 대국</button>
          </div>
        )}
        {msg && <p className="msg">{msg}</p>}
      </div>
      <div className="ladder">
        <h2>순위표</h2>
        <div className="ladder-tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'game'} className={tab === 'game' ? 'on' : ''} onClick={() => setTab('game')}>{game.name}</button>
          <button role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>전체 통합</button>
          {past.length > 0 && <button role="tab" aria-selected={tab === 'past'} className={tab === 'past' ? 'on' : ''} onClick={() => setTab('past')}>지난 시즌</button>}
        </div>
        {tab === 'past' && past.length > 1 && (
          <select className="season-pick" value={pastPick} onChange={(e) => setPastPick(e.target.value)} aria-label="시즌">
            {past.map((x) => <option key={x} value={x}>{seasonLabel(x)}</option>)}
          </select>
        )}
        <p className="ladder-note">{tab === 'all' ? '이번 시즌 배치를 마친 게임들의 레이팅을 판 수로 가중 평균합니다.' : tab === 'past' ? `${pastPick ? seasonLabel(pastPick) : ''} 최종 순위` : '이번 시즌, 배치를 마친 사람만'}</p>
        {!profile ? (
          <p className="sub">로그인하면 순위를 볼 수 있습니다.</p>
        ) : board === null ? (
          <p className="sub">불러오는 중입니다…</p>
        ) : board.length === 0 ? (
          <p className="sub">{tab === 'past' ? '이 시즌 기록이 없습니다.' : '아직 배치를 마친 사람이 없습니다. 첫 번째 주인공이 되어 보세요.'}</p>
        ) : (
          <ol>
            {board.slice(0, 10).map((r, i) => (
              <li key={r.nickname} className={r.nickname === profile.nickname ? 'me' : ''}>
                <span className="rank">{i + 1}</span>
                <span className="who">{r.nickname}</span>
                <span className="pts">{r.rating}</span>
                <small>{record(r)}{r.game_count ? ` · ${r.game_count}개 게임` : ''}</small>
              </li>
            ))}
          </ol>
        )}
      </div>
    </section>
  );
}

/** 시간 규칙을 사람이 읽는 말로 */
export function timeLabel(tc: TimeControl | null | undefined, game?: string): string {
  if (!tc || tc.kind === 'none') return '시간 제한 없음';
  if (tc.kind === 'move') return `${game === 'one-two-three-poker' ? '턴당' : '한 수'} ${tc.sec >= 180 && tc.sec % 60 === 0 ? `${tc.sec / 60}분` : `${tc.sec}초`}`;
  if (tc.kind === 'total') return `각자 ${tc.sec / 60}분`;
  return `비동기 · 한 수 ${tc.hours}시간`;
}

/** 남은 시간 표시: 1:05, 23시간 10분 */
export function fmtLeft(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}시간 ${Math.floor((s % 3600) / 60)}분`;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 대국 중 두 사람의 시계. 마감이 지나면 서버에 다시 물어 시간 초과를 확정합니다 */
function Clocks({ mv, onExpire }: { mv: MatchView; onExpire: () => void }) {
  const [now, setNow] = useState(Date.now());
  const skew = useRef(0);
  const fired = useRef('');
  useEffect(() => {
    if (mv.clock) skew.current = mv.clock.now - Date.now();
  }, [mv]);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, []);
  const c = mv.clock;
  const serverNowE = now + skew.current;
  const expiredE = !!c && c.deadline.some((d) => d !== null && d - serverNowE < -500);
  const key = `${mv.moveCount}:${c?.deadline.join(',')}`;
  useEffect(() => {
    if (expiredE && fired.current !== key) {
      fired.current = key;
      onExpire();
    }
  }, [expiredE, key, onExpire]);
  if (!c) return null;
  const serverNow = now + skew.current;
  const left = (p: number) => (c.deadline[p] !== null ? c.deadline[p]! - serverNow : c.bank[p]);
  const order = mv.names.map((_, i) => (mv.seat + i) % mv.names.length);
  const one = (p: number, who: string) => {
    const l = left(p);
    const run = c.deadline[p] !== null;
    const low = run && l !== null && l < (mv.timeControl.kind === 'async' ? 3_600_000 : 10_000);
    return (
      <span key={p} className={`clock p${p} ${run ? 'run' : ''} ${low ? 'low' : ''}`}>
        <small>{who}</small>
        <strong>{l === null ? '–' : fmtLeft(l)}</strong>
      </span>
    );
  };
  return (
    <div className="clocks" aria-label="남은 시간">
      {order.map((p) => one(p, p === mv.seat ? '나' : mv.names[p] ?? '상대'))}
    </div>
  );
}

interface Settings { notify_email: boolean; vacation_until: string | null; vacation_year: number | null; vacation_days_used: number }
const VACATION_BUDGET = 30;
const fmtDate = (t: string) => new Date(t).toLocaleString('ko-KR', { month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/** 내 설정: 알림, 휴가, 로그아웃 */
export function SettingsPanel({ profile, onLogout }: { profile: Profile; onLogout: () => void }) {
  const [s, setS] = useState<Settings | null>(null);
  const [push, setPush] = useState<boolean | null>(null);
  const [days, setDays] = useState('3');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const { data } = await supabase.from('user_settings').select('notify_email, vacation_until, vacation_year, vacation_days_used').eq('user_id', profile.id).maybeSingle();
    setS((data as Settings | null) ?? { notify_email: false, vacation_until: null, vacation_year: null, vacation_days_used: 0 });
  };
  useEffect(() => {
    load();
    pushEnabled().then(setPush);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);

  const run = async (f: () => Promise<string | null | void>) => {
    setBusy(true);
    setMsg('');
    try {
      const err = await f();
      if (err) setMsg(err);
    } finally {
      setBusy(false);
    }
  };

  if (!s) return <p className="sub">불러오는 중입니다…</p>;
  const year = Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date()));
  const used = s.vacation_year === year ? s.vacation_days_used : 0;
  const onVacation = !!s.vacation_until && Date.parse(s.vacation_until) > Date.now();
  const left = VACATION_BUDGET - used;

  return (
    <section className="settings">
      <h1>내 설정</h1>
      <p className="sub">{profile.nickname} 님의 계정입니다.</p>

      <div className="set-card">
        <h2>내 차례 알림</h2>
        <p className="sub">비동기 대국에서 내 차례가 오면, 그리고 마감 3시간 전에 한 번 더 알려 드립니다.</p>
        <div className="set-row">
          <div>
            <strong>이 기기에서 알림 받기</strong>
            <small>{!pushSupported() ? '이 브라우저는 웹 푸시를 지원하지 않습니다.' : push ? '켜져 있습니다. 기기마다 따로 켭니다.' : '꺼져 있습니다.'}</small>
          </div>
          {pushSupported() && (
            <button className={push ? '' : 'pri'} disabled={busy || push === null} onClick={() => run(async () => {
              if (push) { await disablePush(); setPush(false); return; }
              const err = await enablePush(profile.id);
              setPush(!err);
              return err;
            })}>{push ? '끄기' : '켜기'}</button>
          )}
        </div>
        <div className="set-row">
          <div>
            <strong>이메일로도 받기</strong>
            <small>가입한 이메일 주소로 보냅니다.</small>
          </div>
          <button className={s.notify_email ? '' : 'pri'} disabled={busy} onClick={() => run(async () => {
            const { error } = await supabase.rpc('set_notify_email', { on_off: !s.notify_email });
            if (error) return '설정을 바꾸지 못했습니다.';
            await load();
          })}>{s.notify_email ? '끄기' : '켜기'}</button>
        </div>
      </div>

      <div className="set-card">
        <h2>휴가 모드</h2>
        <p className="sub">휴가 중에는 내 차례인 비동기 대국의 마감이 휴가가 끝난 뒤까지 늘어납니다. 한 번에 최대 14일, 1년에 모두 {VACATION_BUDGET}일까지 쓸 수 있습니다. 실시간 대국에는 적용되지 않습니다.</p>
        {onVacation ? (
          <div className="set-row">
            <div>
              <strong>휴가 중입니다</strong>
              <small>{fmtDate(s.vacation_until!)}까지 · 일찍 끝내도 쓴 날은 돌아오지 않습니다</small>
            </div>
            <button disabled={busy} onClick={() => run(async () => {
              const { error } = await supabase.rpc('set_vacation', { days: 0 });
              if (error) return '휴가를 끝내지 못했습니다.';
              await load();
            })}>휴가 끝내기</button>
          </div>
        ) : (
          <div className="set-row">
            <div>
              <strong>올해 남은 휴가 {left}일</strong>
              <small>오늘부터 며칠 쉴지 고르세요.</small>
            </div>
            <span className="acts">
              <select value={days} onChange={(e) => setDays(e.target.value)} aria-label="휴가 일수">
                {Array.from({ length: Math.min(14, left) }, (_, i) => i + 1).map((d) => <option key={d} value={d}>{d}일</option>)}
              </select>
              <button className="pri" disabled={busy || left <= 0} onClick={() => run(async () => {
                const { error } = await supabase.rpc('set_vacation', { days: Number(days) });
                if (error) return error.message.includes('budget') ? '올해 쓸 수 있는 휴가를 넘었습니다.' : '휴가를 시작하지 못했습니다.';
                await load();
              })}>휴가 시작</button>
            </span>
          </div>
        )}
      </div>

      {msg && <p className="msg">{msg}</p>}
      <div className="acts"><button onClick={onLogout}>로그아웃</button></div>
    </section>
  );
}

/** 대국 중 상대가 휴가 중이면 알려 줍니다 (비동기 대국) */
function OppVacation({ mv }: { mv: MatchView }) {
  const [until, setUntil] = useState<string | null>(null);
  useEffect(() => {
    if (mv.timeControl.kind !== 'async') return;
    supabase.rpc('match_vacations', { match_id: mv.id }).then(({ data }) => {
      const row = (data as { seat: number; vacation_until: string }[] | null)?.find((r) => r.seat !== mv.seat);
      setUntil(row?.vacation_until ?? null);
    });
  }, [mv.id, mv.seat, mv.timeControl.kind, mv.moveCount]);
  if (!until) return null;
  return <small className="vac">상대 휴가 중 · {fmtDate(until)}까지</small>;
}

/** 비동기 대국에서 알림이 꺼져 있으면 켜자고 권합니다 */
function PushHint({ mv, userId }: { mv: MatchView; userId: string }) {
  const [on, setOn] = useState<boolean | null>(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { pushEnabled().then(setOn); }, []);
  if (mv.timeControl.kind !== 'async' || mv.status !== 'playing' || on !== false || !pushSupported()) return null;
  return (
    <div className="push-hint">
      <span>내 차례가 오면 알림을 받을까요?</span>
      <button className="pri" onClick={async () => { const e = await enablePush(userId); setOn(!e); setMsg(e ?? ''); }}>알림 켜기</button>
      {msg && <small>{msg}</small>}
    </div>
  );
}

/** 홈: 최근에 끝난 내 온라인 대국 (다시보기) */
export function RecentMatches({ profile, onOpen, onAll }: { profile: Profile; onOpen: (id: string) => void; onAll?: () => void }) {
  type Row = SeatRow & { id: string; game: string; result: { winner: number | null; reason: string; places?: number[] } | null; ranked: boolean; updated_at: string };
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    supabase
      .from('matches')
      .select('id, game, seats, seat0, seat1, seat2, seat3, result, ranked, updated_at')
      .eq('status', 'over')
      .or(mineFilter(profile.id))
      .order('updated_at', { ascending: false })
      .limit(10)
      .then(({ data }) => setRows((data as Row[]) ?? []));
  }, [profile.id]);
  if (!rows?.length) return null;
  const outcome = (r: Row) => {
    const me = mySeat(r, profile.id);
    if (r.result?.places) {
      const p = r.result.places[me];
      return p === 1 ? (r.result.places.filter((x) => x === 1).length > 1 ? '공동 1위' : '승') : `${p}위`;
    }
    if (!r.result || r.result.winner === null) return '무승부';
    return r.result.winner === me ? '승' : '패';
  };
  const shown = open ? rows : rows.slice(0, 3);
  return (
    <section className="mine recent">
      <h2>지난 대국</h2>
      <ul>
        {shown.map((r) => (
          <li key={r.id}>
            <span><b className={`res ${outcome(r) === '승' ? 'win' : outcome(r) === '패' ? 'loss' : ''}`}>{outcome(r)}</b> {gameOf(r.game)?.name ?? r.game}{r.ranked ? ' · 랭크전' : ''} · {ago(r.updated_at)}</span>
            <button onClick={() => onOpen(r.id)}>보기</button>
          </li>
        ))}
      </ul>
      <div className="more-row">
        {rows.length > 3 && <button className="more" onClick={() => setOpen(!open)}>{open ? '접기' : `${rows.length - 3}개 더 보기`}</button>}
        {onAll && <button className="more" onClick={onAll}>대국 보기에서 모두 보기 ›</button>}
      </div>
    </section>
  );
}
