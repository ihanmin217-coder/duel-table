/**
 * 효과음. 음원 파일 없이 브라우저의 소리 합성(Web Audio)으로 직접 만듭니다.
 * 라이선스를 확인할 필요가 없고 내려받을 파일도 없습니다.
 */
let ctx: AudioContext | null = null;
const MUTE_KEY = 'duel-table:muted';
let muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';

export const isMuted = () => muted;
export function setMuted(v: boolean) {
  muted = v;
  try { localStorage.setItem(MUTE_KEY, v ? '1' : '0'); } catch { /* 저장 못 해도 괜찮음 */ }
}

function audio(): AudioContext | null {
  if (muted || typeof window === 'undefined' || !('AudioContext' in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** 짧은 음 하나 (사인파 + 감쇠) */
function tone(a: AudioContext, freq: number, start: number, dur: number, vol = 0.2, type: OscillatorType = 'sine') {
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.value = freq;
  g.gain.setValueAtTime(0, start);
  g.gain.linearRampToValueAtTime(vol, start + 0.005);
  g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  o.connect(g).connect(a.destination);
  o.start(start);
  o.stop(start + dur + 0.02);
}

/** 걸러낸 잡음 (연필, 카드 스치는 소리) */
function noise(a: AudioContext, start: number, dur: number, freq: number, q: number, vol: number) {
  const len = Math.ceil(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = q;
  const g = a.createGain();
  g.gain.value = vol;
  src.connect(f).connect(g).connect(a.destination);
  src.start(start);
}

export const sfx = {
  /** 연필로 숫자를 적는 소리 */
  pencil() {
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    noise(a, t, 0.07, 3800, 1.2, 0.5);
    noise(a, t + 0.09, 0.06, 4200, 1.2, 0.4);
  },
  /** 카드를 내려놓는 소리 */
  card() {
    const a = audio(); if (!a) return;
    noise(a, a.currentTime, 0.12, 1800, 0.8, 0.6);
  },
  /** 칩이 부딪히는 소리 */
  chips() {
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    tone(a, 2600, t, 0.06, 0.08, 'triangle');
    tone(a, 3300, t + 0.05, 0.07, 0.07, 'triangle');
    tone(a, 2900, t + 0.11, 0.08, 0.06, 'triangle');
  },
  /** 가볍게 두드리는 소리 (체크) */
  tap() {
    const a = audio(); if (!a) return;
    tone(a, 220, a.currentTime, 0.08, 0.15, 'triangle');
  },
  /** 라운드 종료 종소리 */
  bell() {
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    for (const [f, v] of [[880, 0.12], [1760, 0.05], [2640, 0.03]] as const) tone(a, f, t, 0.9, v);
  },
  /** 대국 종료: 이기면 올라가는 음, 지면 내려가는 음 */
  end(win: boolean) {
    const a = audio(); if (!a) return;
    const t = a.currentTime;
    const notes = win ? [523, 659, 784, 1047] : [523, 466, 392, 330];
    notes.forEach((f, i) => tone(a, f, t + i * 0.13, 0.35, 0.14, 'triangle'));
  },
  /** 시간이 얼마 남지 않았을 때 */
  hurry() {
    const a = audio(); if (!a) return;
    tone(a, 1000, a.currentTime, 0.08, 0.1, 'square');
  },
};
