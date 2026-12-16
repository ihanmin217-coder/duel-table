/** 웹 푸시 구독: 이 브라우저에서 내 차례 알림을 받습니다 */
import { supabase } from './client.js';
import { VAPID_PUBLIC_KEY } from './config.js';

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function keyBytes(b64: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js');
}

/** 이 브라우저가 지금 알림을 받도록 되어 있는지 */
export async function pushEnabled(): Promise<boolean> {
  if (!pushSupported() || Notification.permission !== 'granted') return false;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return !!(await reg?.pushManager.getSubscription());
}

/** 알림 켜기. 실패하면 이유를 돌려줍니다 */
export async function enablePush(userId: string): Promise<string | null> {
  if (!pushSupported()) return '이 브라우저는 웹 푸시 알림을 지원하지 않습니다. 아이폰은 홈 화면에 추가한 뒤에 쓸 수 있습니다.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return '알림 권한이 허용되지 않았습니다. 브라우저 설정에서 이 사이트의 알림을 허용해 주세요.';
  try {
    const reg = await registration();
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) }));
    const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
    await supabase.from('push_subscriptions').delete().eq('endpoint', j.endpoint);
    const { error } = await supabase.from('push_subscriptions').insert({ endpoint: j.endpoint, user_id: userId, p256dh: j.keys.p256dh, auth: j.keys.auth });
    if (error) return '알림을 등록하지 못했습니다. 잠시 후 다시 시도해 주세요.';
    return null;
  } catch {
    return '알림을 등록하지 못했습니다. 브라우저의 비공개 창에서는 알림을 쓸 수 없을 수 있습니다.';
  }
}

export async function disablePush(): Promise<void> {
  if (!pushSupported()) return;
  const reg = await navigator.serviceWorker.getRegistration('/');
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
}
