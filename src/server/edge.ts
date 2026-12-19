/**
 * Supabase 서버 함수 'match'의 입구 (Deno). scripts/build-functions.mjs가 엔진과 함께 하나로 묶어
 * supabase/functions/match/index.js를 만듭니다.
 *
 * 요청: POST { action: 'create' | 'join' | 'start' | 'leave' | 'state' | 'play' | 'resign' | 'queue' | 'unqueue' | 'block' | 'report' | 'withdraw', ... }
 * 로그인한 사용자의 토큰(Authorization: Bearer)이 있어야 합니다.
 */
// @ts-expect-error Deno에서 npm: 주소로 가져옵니다
import { createClient } from 'npm:@supabase/supabase-js@2';
import type { RecordedMove } from '../core/game.js';
import { closeMatchesFor, matchOpponent, REPORT_REASONS, createMatch, getMatchView, joinMatch, leaveMatch, playMove, queueMatch, replayMatch, resign, startMatch, unqueueMatch, ServiceError, SEAT_COLS, type MatchRow, type Store } from './service.js';

declare const Deno: { env: { get(k: string): string | undefined }; serve(h: (r: Request) => Promise<Response>): void };

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function supabaseStore(sb: any): Store {
  const one = async (q: Promise<{ data: unknown; error: unknown }>) => {
    const { data, error } = await q;
    if (error) throw error;
    return data;
  };
  return {
    getMatch: async (id) => (await one(sb.from('matches').select('*').eq('id', id).maybeSingle())) as MatchRow | null,
    getMatchByCode: async (code) => (await one(sb.from('matches').select('*').eq('invite_code', code).maybeSingle())) as MatchRow | null,
    insertMatch: async (row) => (await one(sb.from('matches').insert(row).select('*').single())) as MatchRow,
    takeSeat: async (id, seat, user) => {
      const col = SEAT_COLS[seat];
      const rows = (await one(sb.from('matches').update({ [col]: user }).eq('id', id).is(col, null).select('id'))) as unknown[];
      return rows.length === 1;
    },
    updateMatch: async (id, patch) => {
      await one(sb.from('matches').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id));
    },
    listMoves: async (id) => {
      const rows = (await one(sb.from('match_moves').select('seat, move').eq('match_id', id).order('n'))) as RecordedMove<unknown>[];
      return rows;
    },
    insertMove: async (id, n, seat, move) => {
      const { error } = await sb.from('match_moves').insert({ match_id: id, n, seat, move });
      if (!error) return true;
      if (error.code === '23505') return false; // 같은 순번이 먼저 저장됨
      throw error;
    },
    nicknames: async (ids) => {
      if (!ids.length) return {};
      const rows = (await one(sb.from('profiles').select('id, nickname').in('id', ids))) as { id: string; nickname: string }[];
      return Object.fromEntries(rows.map((r) => [r.id, r.nickname]));
    },
    tryPair: async (game, user, config, seed, time, size, ratingFirst) =>
      (await one(sb.rpc('try_pair', { p_game: game, p_user: user, p_config: config, p_seed: seed, p_time: time, p_size: size, ...(ratingFirst ? { p_rating_first: true } : {}) }))) as string | null,
    unqueue: async (user) => {
      await one(sb.from('match_queue').delete().eq('user_id', user));
    },
    rankStatus: async (user, game) => {
      const rows = (await one(sb.rpc('rank_status', { p_user: user, p_game: game }))) as { rating: number; season_games: number }[];
      return { rating: rows?.[0]?.rating ?? 1500, seasonGames: rows?.[0]?.season_games ?? 0 };
    },
    activeRanked: async (user, game) => {
      const rows = (await one(
        sb.from('matches').select('id').eq('game', game).eq('ranked', true).eq('status', 'playing')
          .or(`seat0.eq.${user},seat1.eq.${user},seat2.eq.${user},seat3.eq.${user}`)
          .order('created_at', { ascending: false }).limit(1),
      )) as { id: string }[];
      return rows[0]?.id ?? null;
    },
    touch: async (id, seats) => {
      if (!seats.length) return;
      const at = new Date().toISOString();
      await one(sb.from('match_presence').upsert(seats.map((seat) => ({ match_id: id, seat, seen_at: at }))));
    },
    seen: async (id) => {
      const rows = (await one(sb.from('match_presence').select('seat, seen_at').eq('match_id', id))) as { seat: number; seen_at: string }[];
      const out: (number | null)[] = [null, null, null, null];
      for (const r of rows) out[r.seat] = Date.parse(r.seen_at);
      return out;
    },
    blockedAmong: async (user, others) => {
      if (!others.length) return false;
      const a = `blocker.eq.${user},blocked.in.(${others.join(',')})`;
      const b = `blocked.eq.${user},blocker.in.(${others.join(',')})`;
      const rows = (await one(sb.from('blocks').select('blocker').or(`and(${a}),and(${b})`).limit(1))) as unknown[];
      return rows.length > 0;
    },
    restricted: async (user) => (await one(sb.rpc('is_restricted', { u: user }))) === true,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: auth } = await sb.auth.getUser(token);
  const user: string | undefined = auth?.user?.id;
  if (!user) return json({ error: 'auth', message: '로그인이 필요합니다.' }, 401);

  try {
    const body = await req.json();
    const db = supabaseStore(sb);
    switch (body.action) {
      case 'create':
        return json(await createMatch(db, user, { game: String(body.game), first: body.first, options: body.options ?? {}, public: body.public === true, time: typeof body.time === 'string' ? body.time : 'none' }));
      case 'join':
        return json(await joinMatch(db, user, String(body.code ?? '')));
      case 'start':
        return json(await startMatch(db, user, String(body.id)));
      case 'leave':
        return json(await leaveMatch(db, user, String(body.id)));
      case 'state':
        return json(await getMatchView(db, user, String(body.id)));
      case 'play':
        return json(await playMove(db, user, String(body.id), body.move));
      case 'resign':
        return json(await resign(db, user, String(body.id)));
      case 'replay':
        return json(await replayMatch(db, user, String(body.id)));
      case 'queue':
        return json(await queueMatch(db, user, String(body.game), Math.random, typeof body.options === 'object' && body.options ? body.options : {}, body.bot === true));
      case 'unqueue':
        await unqueueMatch(db, user);
        return json({ ok: true });
      case 'block': {
        const { match, target } = await matchOpponent(db, user, String(body.id), Number(body.seat));
        const { error } = await sb.from('blocks').upsert({ blocker: user, blocked: target }, { onConflict: 'blocker,blocked', ignoreDuplicates: true });
        if (error) throw error;
        // 방장이 대기실에서 차단하면 그 사람을 방에서 내보냅니다
        if (match.status === 'waiting' && match.created_by === user) {
          const seat = SEAT_COLS[Number(body.seat)];
          await sb.from('matches').update({ [seat]: null, updated_at: new Date().toISOString() }).eq('id', match.id).eq(seat, target);
        }
        return json({ ok: true });
      }
      case 'report': {
        const reason = String(body.reason);
        if (!(REPORT_REASONS as readonly string[]).includes(reason)) return json({ error: 'reason', message: '신고 사유를 골라 주세요.' }, 400);
        const { match, target, nickname } = await matchOpponent(db, user, String(body.id), Number(body.seat));
        const since = new Date(Date.now() - 86_400_000).toISOString();
        const { count } = await sb.from('reports').select('id', { count: 'exact', head: true }).eq('reporter', user).gt('created_at', since);
        if ((count ?? 0) >= 20) return json({ error: 'limit', message: '오늘은 더 신고할 수 없습니다. 내일 다시 시도해 주세요.' }, 429);
        const detail = typeof body.detail === 'string' ? body.detail.trim().slice(0, 500) : '';
        const { error } = await sb.from('reports').insert({ reporter: user, target, target_nickname: nickname, match_id: match.id, reason, detail: detail || null });
        if (error && error.code !== '23505') throw error; // 같은 대국에서 같은 사람을 이미 신고함
        return json({ ok: true });
      }
      case 'withdraw': {
        // 회원 탈퇴: 화면에서 닉네임을 한 번 더 입력해야 합니다
        const { data: p } = await sb.from('profiles').select('nickname').eq('id', user).maybeSingle();
        if (p && String(body.confirm ?? '').trim() !== p.nickname) return json({ error: 'confirm', message: '닉네임이 맞지 않습니다.' }, 400);
        const cols = SEAT_COLS.map((c) => `${c}.eq.${user}`).join(',');
        const active = (await sb.from('matches').select('id').in('status', ['waiting', 'playing']).or(cols)).data as { id: string }[] | null;
        await closeMatchesFor(db, user, (active ?? []).map((r) => r.id));
        const { error } = await sb.auth.admin.deleteUser(user);
        if (error) throw error;
        return json({ ok: true });
      }
      default:
        return json({ error: 'action', message: '알 수 없는 요청입니다.' }, 400);
    }
  } catch (e) {
    if (e instanceof ServiceError) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: 'server', message: '서버 오류가 났습니다.' }, 500);
  }
});
