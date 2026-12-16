import { useEffect, useState } from 'react';
import type { MatchView } from '../../server/service.js';
import { GAMES, type GameEntry } from '../registry.js';
import { api, ApiError, supabase, type Profile } from './client.js';
import { useOnlineMatch } from './useOnlineMatch.js';

const gameOf = (id: string): GameEntry | undefined => GAMES.find((g) => g.id === id);

/** 구글·카카오 로그인은 키를 설정한 뒤 true로 켭니다 (지금은 이메일 인증코드만) */
const SOCIAL_LOGIN = false;

/** 이메일 인증코드 로그인 (+ 나중에 구글·카카오) */
export function LoginPanel({ note }: { note?: string }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const oauth = async (provider: 'google' | 'kakao') => {
    setMsg('');
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.href } });
    if (error) setMsg(provider === 'google' ? '구글 로그인을 아직 쓸 수 없습니다.' : '카카오 로그인을 아직 쓸 수 없습니다.');
  };

  const sendCode = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email)) return setMsg('이메일 주소를 확인해 주세요.');
    setBusy(true);
    setMsg('');
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    setBusy(false);
    if (error) return setMsg(error.status === 429 ? '잠시 후 다시 시도해 주세요. (메일 보내기 횟수 제한)' : '인증코드를 보내지 못했습니다.');
    setSent(true);
    setMsg(`${email}로 인증코드를 보냈습니다. 메일이 안 보이면 스팸함도 확인해 주세요.`);
  };

  const verify = async () => {
    setBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email, token: code.trim(), type: 'email' });
    setBusy(false);
    if (error) setMsg('인증코드가 맞지 않거나 시간이 지났습니다.');
  };

  return (
    <section className="login">
      <h1>로그인</h1>
      {note && <p className="sub">{note}</p>}
      {SOCIAL_LOGIN && (
        <>
          <div className="acts col">
            <button className="google" onClick={() => oauth('google')}>구글로 계속하기</button>
            <button className="kakao" onClick={() => oauth('kakao')}>카카오로 계속하기</button>
          </div>
          <p className="or">또는 이메일 인증코드</p>
        </>
      )}
      <p className="sub">이메일로 받은 인증코드를 입력하면 로그인됩니다. 처음이면 자동으로 가입됩니다.</p>
      {!sent ? (
        <form className="field" onSubmit={(e) => { e.preventDefault(); sendCode(); }}>
          <input type="email" autoComplete="email" placeholder="이메일 주소" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="이메일 주소" />
          <button className="pri" disabled={busy}>인증코드 받기</button>
        </form>
      ) : (
        <form className="field" onSubmit={(e) => { e.preventDefault(); verify(); }}>
          <input inputMode="numeric" autoComplete="one-time-code" placeholder="인증코드" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="인증코드" />
          <button className="pri" disabled={busy || code.length < 6}>확인</button>
        </form>
      )}
      {sent && <button className="link" onClick={() => { setSent(false); setCode(''); setMsg(''); }}>다른 이메일로 받기</button>}
      <p className="msg" role="status">{msg}</p>
    </section>
  );
}

/** 처음 로그인한 사람: 닉네임과 만 14세 이상 확인 */
export function ProfileSetup({ userId, onDone }: { userId: string; onDone: () => void }) {
  const [nickname, setNickname] = useState('');
  const [age, setAge] = useState(false);
  const [msg, setMsg] = useState('');
  const ok = nickname.trim().length >= 2 && nickname.trim().length <= 16 && age;

  const save = async () => {
    const { error } = await supabase.from('profiles').insert({ id: userId, nickname: nickname.trim(), age_confirmed_at: new Date().toISOString() });
    if (error) return setMsg('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
    onDone();
  };

  return (
    <section className="login">
      <h1>처음 오셨네요</h1>
      <p className="sub">대국에서 상대에게 보일 닉네임을 정해 주세요.</p>
      <form onSubmit={(e) => { e.preventDefault(); if (ok) save(); }}>
        <div className="field">
          <input placeholder="닉네임 (2~16자)" maxLength={16} value={nickname} onChange={(e) => setNickname(e.target.value)} aria-label="닉네임" />
        </div>
        <label className="check">
          <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
          만 14세 이상입니다
        </label>
        <p className="sub small">만 14세 미만은 가입할 수 없습니다.</p>
        <div className="acts">
          <button className="link" type="button" onClick={() => supabase.auth.signOut()}>로그아웃</button>
          <button className="pri" disabled={!ok}>시작하기</button>
        </div>
      </form>
      <p className="msg" role="status">{msg}</p>
    </section>
  );
}

/** 초대 코드로 들어가기 */
export function JoinScreen({ code, onJoined, onHome }: { code: string; onJoined: (id: string) => void; onHome: () => void }) {
  const [msg, setMsg] = useState('');
  useEffect(() => {
    let live = true;
    api({ action: 'join', code })
      .then((v) => live && onJoined(v.id))
      .catch((e) => live && setMsg(e instanceof ApiError ? e.message : '대국에 들어가지 못했습니다.'));
    return () => { live = false; };
  }, [code, onJoined]);
  return (
    <section className="login">
      <h1>초대받은 대국</h1>
      <p className="sub">{msg || '대국에 들어가는 중입니다…'}</p>
      {msg && <div className="acts"><button onClick={onHome}>게임 목록</button></div>}
    </section>
  );
}

/** 온라인 대국 방: 상대를 기다리는 동안 초대 링크를 보여 주고, 시작하면 게임 화면을 띄웁니다 */
export function OnlineRoom({ id, onHome }: { id: string; onHome: () => void }) {
  const { mv, match, error, resign } = useOnlineMatch(id);
  const [sure, setSure] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!mv || !match) return <p className="sub">{error || '대국을 불러오는 중입니다…'}</p>;
  const game = gameOf(mv.game);
  if (!game) return <p className="sub">이 게임은 아직 화면이 없습니다.</p>;

  if (mv.status === 'waiting') {
    const link = `${location.origin}${location.pathname}?join=${mv.inviteCode}`;
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(link);
        setCopied(true);
      } catch {
        setCopied(false);
      }
    };
    return (
      <section className="invite">
        <h1>{game.name} · 친구 초대</h1>
        <p className="sub">아래 링크를 친구에게 보내 주세요. 친구가 들어오면 바로 대국이 시작됩니다.</p>
        <div className="invite-box">
          <input readOnly value={link} aria-label="초대 링크" onFocus={(e) => e.target.select()} />
          <button className="pri" onClick={copy}>{copied ? '복사했습니다' : '링크 복사'}</button>
        </div>
        <p className="sub">초대 코드 <strong className="code">{mv.inviteCode}</strong></p>
        <p className="sub wait">상대를 기다리는 중입니다…</p>
        <div className="acts"><button onClick={() => resign().then(onHome)}>초대 취소</button></div>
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
        <span>온라인 대국 · 상대 <strong>{mv.names[opp]}</strong></span>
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

const STATUS_TEXT: Record<MatchView['status'], string> = { waiting: '상대 기다리는 중', playing: '진행 중', over: '끝남', cancelled: '취소됨' };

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
