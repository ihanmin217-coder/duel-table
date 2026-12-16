// 서버 함수 notify: 비동기 대국에서 차례가 온 사람에게 웹 푸시와(원하면) 이메일을 보냅니다.
// 데이터베이스(pg_net)만 부릅니다. x-notify-token이 app_secrets의 값과 같아야 합니다.
import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3';
import { SMTPClient } from 'https://deno.land/x/denomailer@1.6.0/mod.ts';

const SITE = 'https://duel-table.netlify.app';
const GAME_NAMES: Record<string, string> = { 'sudoku-duel': '스도쿠 듀얼', 'one-two-three-poker': '1·2·3 포커' };

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: secrets } = await sb.from('app_secrets').select('name, value');
  const secret = Object.fromEntries((secrets ?? []).map((r: { name: string; value: string }) => [r.name, r.value]));
  if (!secret.notify_token || req.headers.get('x-notify-token') !== secret.notify_token) return new Response('forbidden', { status: 403 });

  const { match_id, seat, kind } = await req.json();
  const { data: m } = await sb.from('matches').select('id, game, status, seat0, seat1, deadline0, deadline1').eq('id', match_id).maybeSingle();
  if (!m || m.status !== 'playing') return Response.json({ skipped: 'not playing' });
  const user: string | null = seat === 0 ? m.seat0 : m.seat1;
  const oppId: string | null = seat === 0 ? m.seat1 : m.seat0;
  const deadline: string | null = seat === 0 ? m.deadline0 : m.deadline1;
  if (!user || !deadline) return Response.json({ skipped: 'no turn' });

  const { data: opp } = await sb.from('profiles').select('nickname').eq('id', oppId).maybeSingle();
  const game = GAME_NAMES[m.game] ?? m.game;
  const url = `${SITE}/?m=${m.id}`;
  const left = Math.max(0, Date.parse(deadline) - Date.now());
  const leftText = left >= 3_600_000 ? `${Math.floor(left / 3_600_000)}시간 ${Math.floor((left % 3_600_000) / 60_000)}분` : `${Math.ceil(left / 60_000)}분`;
  const title = kind === 'reminder' ? `${game}: 시간이 ${leftText} 남았습니다` : `${game}: 내 차례입니다`;
  const body = kind === 'reminder'
    ? `${opp?.nickname ?? '상대'} 님과의 대국에서 ${leftText} 안에 두지 않으면 시간 초과로 집니다.`
    : `${opp?.nickname ?? '상대'} 님이 두었습니다. ${leftText} 안에 두면 됩니다.`;
  const out: Record<string, unknown> = {};

  // 웹 푸시
  const { data: subs } = await sb.from('push_subscriptions').select('endpoint, p256dh, auth').eq('user_id', user);
  if (subs?.length && secret.vapid_public && secret.vapid_private) {
    webpush.setVapidDetails(SITE, secret.vapid_public, secret.vapid_private);
    const payload = JSON.stringify({ title, body, url, tag: `match-${m.id}` });
    out.push = await Promise.all(
      subs.map(async (s: { endpoint: string; p256dh: string; auth: string }) => {
        try {
          await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600 * 24 });
          return 'ok';
        } catch (e) {
          const code = (e as { statusCode?: number }).statusCode;
          if (code === 404 || code === 410) await sb.from('push_subscriptions').delete().eq('endpoint', s.endpoint); // 사라진 구독
          return `fail ${code ?? String(e)}`;
        }
      }),
    );
  }

  // 이메일 (본인이 켜 두었고, 메일 계정이 설정된 경우)
  const smtpUser = Deno.env.get('SMTP_USER');
  const smtpPass = Deno.env.get('SMTP_PASS');
  const { data: st } = await sb.from('user_settings').select('notify_email').eq('user_id', user).maybeSingle();
  if (st?.notify_email && smtpUser && smtpPass) {
    try {
      const { data: au } = await sb.auth.admin.getUserById(user);
      const to = au?.user?.email;
      if (to) {
        const host = Deno.env.get('SMTP_HOST') ?? 'smtp.naver.com';
        const from = Deno.env.get('SMTP_FROM') ?? (smtpUser.includes('@') ? smtpUser : `${smtpUser}@naver.com`);
        const client = new SMTPClient({ connection: { hostname: host, port: Number(Deno.env.get('SMTP_PORT') ?? 465), tls: true, auth: { username: smtpUser, password: smtpPass } } });
        await client.send({ from: `duel-table <${from}>`, to, subject: title, content: `${body}\n\n대국으로 가기: ${url}\n\n알림은 사이트의 내 설정에서 끌 수 있습니다.` });
        await client.close();
        out.email = 'ok';
      }
    } catch (e) {
      out.email = `fail ${String(e)}`;
    }
  }
  return Response.json(out);
});
