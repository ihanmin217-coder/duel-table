import { useEffect, useState } from 'react';
import { api, ApiError, supabase, type Profile } from './client.js';
import { TERMS_VERSION } from '../legal/operator.js';
import { LegalDialog, type LegalDoc } from '../legal/Legal.js';

const REASONS = [
  { value: 'nickname', label: '부적절한 닉네임' },
  { value: 'manners', label: '비매너 (고의 지연·방치 등)' },
  { value: 'cheating', label: '부정행위 의심 (외부 도움·담합·다중 계정)' },
  { value: 'other', label: '기타' },
];

/** 대국·대기실의 상대 이름 옆 '신고·차단' 버튼 */
export function SafetyButton({ matchId, seat, name, host, label }: { matchId: string; seat: number; name: string; host?: boolean; label?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="link safety-btn" onClick={() => setOpen(true)} title={`${name} 님 신고·차단`}>{label ?? '신고·차단'}</button>
      {open && <SafetyDialog matchId={matchId} seat={seat} name={name} host={host} onClose={() => setOpen(false)} />}
    </>
  );
}

function SafetyDialog({ matchId, seat, name, host, onClose }: { matchId: string; seat: number; name: string; host?: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<'report' | 'block'>('report');
  const [reason, setReason] = useState('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState('');
  const [msg, setMsg] = useState('');

  const send = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    setMsg('');
    try {
      await api({ ...body, id: matchId, seat });
      setDone(ok);
    } catch (e) {
      setMsg(e instanceof ApiError ? e.message : '요청을 보내지 못했습니다.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cover" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dl safety" role="dialog" aria-modal="true" aria-label={`${name} 님 신고·차단`}>
        <h2>{name} 님</h2>
        {done ? (
          <>
            <p>{done}</p>
            <div className="acts"><button className="pri" onClick={onClose}>닫기</button></div>
          </>
        ) : (
          <>
            <div className="opt">
              <label className={tab === 'report' ? 'on' : ''}><input type="radio" checked={tab === 'report'} onChange={() => setTab('report')} />신고하기</label>
              <label className={tab === 'block' ? 'on' : ''}><input type="radio" checked={tab === 'block'} onChange={() => setTab('block')} />차단하기</label>
            </div>
            {tab === 'report' ? (
              <form className="form" onSubmit={(e) => { e.preventDefault(); if (reason) send({ action: 'report', reason, detail }, '신고를 접수했습니다. 운영자가 대국 기록과 함께 확인합니다. 상대에게는 신고 사실이 알려지지 않습니다.'); }}>
                <fieldset>
                  <legend>사유</legend>
                  <div className="opt col">
                    {REASONS.map((r) => (
                      <label key={r.value} className={reason === r.value ? 'on' : ''}>
                        <input type="radio" checked={reason === r.value} onChange={() => setReason(r.value)} />
                        {r.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <label>
                  자세한 내용 (선택)
                  <textarea maxLength={500} rows={3} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="무슨 일이 있었는지 적어 주시면 확인에 도움이 됩니다." />
                </label>
                <div className="acts">
                  <button type="button" onClick={onClose}>취소</button>
                  <button className="pri" disabled={!reason || busy}>신고 보내기</button>
                </div>
              </form>
            ) : (
              <>
                <p className="sub">차단하면 서로의 방에 들어갈 수 없고 랭크전에서도 만나지 않습니다. 상대에게는 알리지 않으며, 내 설정에서 언제든 풀 수 있습니다.{host ? ' 지금 대기실에서 차단하면 이 방에서도 내보냅니다.' : ''} 진행 중인 대국은 그대로 이어집니다.</p>
                <div className="acts">
                  <button onClick={onClose}>취소</button>
                  <button className="danger" disabled={busy} onClick={() => send({ action: 'block' }, `${name} 님을 차단했습니다.`)}>차단하기</button>
                </div>
              </>
            )}
            {msg && <p className="msg">{msg}</p>}
          </>
        )}
      </div>
    </div>
  );
}

interface Blocked { user_id: string; nickname: string | null; created_at: string }

/** 내 설정: 차단 목록과 회원 탈퇴 */
export function SafetySettings({ profile, onWithdrawn }: { profile: Profile; onWithdrawn: () => void }) {
  const [list, setList] = useState<Blocked[] | null>(null);
  const load = () => supabase.rpc('my_blocks').then(({ data }) => setList((data as Blocked[] | null) ?? []));
  useEffect(() => { load(); }, [profile.id]);

  return (
    <>
      <div className="set-card">
        <h2>차단 목록</h2>
        <p className="sub">차단한 사람과는 서로의 방에 들어갈 수 없고 랭크전에서도 만나지 않습니다. 대국 화면의 상대 이름 옆 '신고·차단'에서 차단할 수 있습니다.</p>
        {list === null ? <p className="sub">불러오는 중입니다…</p> : list.length === 0 ? <p className="sub">차단한 사람이 없습니다.</p> : (
          list.map((b) => (
            <div className="set-row" key={b.user_id}>
              <div>
                <strong>{b.nickname ?? '탈퇴한 회원'}</strong>
                <small>{new Date(b.created_at).toLocaleDateString('ko-KR')} 차단</small>
              </div>
              <button onClick={async () => { await supabase.from('blocks').delete().eq('blocker', profile.id).eq('blocked', b.user_id); load(); }}>차단 풀기</button>
            </div>
          ))
        )}
      </div>
      <Withdraw profile={profile} onDone={onWithdrawn} />
    </>
  );
}

function Withdraw({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  return (
    <div className="set-card">
      <h2>회원 탈퇴</h2>
      {!open ? (
        <div className="set-row">
          <div>
            <strong>계정 삭제</strong>
            <small>계정, 레이팅, 설정, 차단 목록이 바로 삭제되며 되돌릴 수 없습니다.</small>
          </div>
          <button className="danger" onClick={() => setOpen(true)}>탈퇴하기</button>
        </div>
      ) : (
        <form className="form" onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMsg('');
          try {
            await api({ action: 'withdraw', confirm });
            await supabase.auth.signOut();
            onDone();
          } catch (err) {
            setMsg(err instanceof ApiError ? err.message : '탈퇴하지 못했습니다. 잠시 후 다시 시도해 주세요.');
          } finally {
            setBusy(false);
          }
        }}>
          <p className="sub">진행 중인 대국은 기권 처리되고, 만든 대기실은 닫힙니다. 끝난 대국 기록은 상대의 전적을 위해 남지만 내 계정과의 연결은 끊어집니다. 같은 이메일로 다시 가입하면 새 계정이 됩니다.</p>
          <label>
            확인을 위해 닉네임 <strong>{profile.nickname}</strong>을 입력해 주세요
            <input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
          </label>
          <div className="acts">
            <button type="button" onClick={() => { setOpen(false); setConfirm(''); }}>취소</button>
            <button className="danger" disabled={busy || confirm.trim() !== profile.nickname}>탈퇴 확정</button>
          </div>
          {msg && <p className="msg">{msg}</p>}
        </form>
      )}
    </div>
  );
}

/** 약관이 새로 바뀌었거나 예전에 가입해 동의 기록이 없는 사람 */
export function TermsConsentPanel({ onDone }: { onDone: () => void }) {
  const [ok, setOk] = useState(false);
  const [msg, setMsg] = useState('');
  return (
    <section className="invite">
      <h1>약관 동의</h1>
      <p className="sub">룰-하우스 이용약관과 개인정보처리방침이 새로 생겼습니다. 계속 이용하시려면 동의해 주세요.</p>
      <form className="form" onSubmit={async (e) => {
        e.preventDefault();
        const { error } = await supabase.rpc('agree_terms', { version: TERMS_VERSION });
        if (error) return setMsg('저장하지 못했습니다. 잠시 후 다시 시도해 주세요.');
        onDone();
      }}>
        <TermsCheck checked={ok} onChange={setOk} />
        <div className="acts"><button className="pri" disabled={!ok}>동의하고 계속하기</button></div>
        {msg && <p className="msg">{msg}</p>}
      </form>
    </section>
  );
}

/** 가입 화면의 필수 동의 체크. 문서는 창으로 열어 쓰던 가입 양식이 지워지지 않게 합니다 */
export function TermsCheck({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  const [doc, setDoc] = useState<LegalDoc | null>(null);
  const open = (d: LegalDoc) => (e: React.MouseEvent) => { e.preventDefault(); setDoc(d); };
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span>
          (필수) <a href="?page=terms" onClick={open('terms')}>이용약관</a>과{' '}
          <a href="?page=privacy" onClick={open('privacy')}>개인정보 수집·이용 및 국외 이전</a>에 동의합니다
        </span>
      </label>
      {doc && <LegalDialog doc={doc} onSwitch={setDoc} onClose={() => setDoc(null)} />}
    </>
  );
}
