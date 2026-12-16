import { useState } from 'react';
import type { BotLevel, Seat } from '../core/game.js';
import { GAMES, type GameEntry } from './registry.js';
import { RulesDialog } from './rules/RulesDialog.js';
import type { MatchSetup, SeatKind } from './match.js';

type Screen = { kind: 'home' } | { kind: 'setup'; game: GameEntry } | { kind: 'play'; game: GameEntry; setup: MatchSetup<unknown>; key: number };

export function App() {
  const [screen, setScreen] = useState<Screen>({ kind: 'home' });
  const [rules, setRules] = useState<{ game: GameEntry; tab: 'cards' | 'summary' | 'full' } | null>(null);
  const home = () => setScreen({ kind: 'home' });

  return (
    <>
      <header className="top">
        <div className="bar">
          <button className="brand" onClick={home}>
            duel-table
          </button>
          {screen.kind === 'play' && (
            <nav>
              <button onClick={() => setRules({ game: screen.game, tab: 'summary' })}>규칙 요약</button>
              <button onClick={() => setRules({ game: screen.game, tab: 'full' })}>전체 규칙</button>
              <button onClick={() => setScreen({ kind: 'setup', game: screen.game })}>새 게임</button>
              <button onClick={home}>게임 목록</button>
            </nav>
          )}
        </div>
      </header>
      <main>
        {screen.kind === 'home' && <Home onPick={(game) => setScreen({ kind: 'setup', game })} onRules={(game) => setRules({ game, tab: 'cards' })} />}
        {screen.kind === 'setup' && (
          <Setup
            game={screen.game}
            onCancel={home}
            onStart={(setup) => setScreen({ kind: 'play', game: screen.game, setup, key: Date.now() })}
          />
        )}
        {screen.kind === 'play' && (
          <screen.game.Component
            key={screen.key}
            setup={screen.setup}
            onRematch={() => setScreen({ ...screen, setup: { ...screen.setup, seed: Date.now() }, key: Date.now() })}
          />
        )}
      </main>
      {rules && <RulesDialog name={rules.game.name} book={rules.game.rules} initial={rules.tab} onClose={() => setRules(null)} />}
    </>
  );
}

function Home({ onPick, onRules }: { onPick: (g: GameEntry) => void; onRules: (g: GameEntry) => void }) {
  return (
    <section className="home">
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

function Setup({ game, onStart, onCancel }: { game: GameEntry; onStart: (s: MatchSetup<unknown>) => void; onCancel: () => void }) {
  const [mode, setMode] = useState<'hot' | 'bot'>('bot');
  const [level, setLevel] = useState<BotLevel>('normal');
  const [first, setFirst] = useState<'0' | '1' | 'R'>('R');
  const [extra, setExtra] = useState<Record<string, string>>(() => Object.fromEntries(game.options.map((o) => [o.key, o.choices[0].value])));

  const start = () => {
    const seats: SeatKind[] = mode === 'hot' ? [{ kind: 'human' }, { kind: 'human' }] : [{ kind: 'human' }, { kind: 'bot', level }];
    const seed = Date.now();
    const firstSeat: Seat = first === 'R' ? (Math.random() < 0.5 ? 0 : 1) : (Number(first) as Seat);
    onStart({ config: game.makeConfig(firstSeat, extra), seats, seed });
  };

  return (
    <section className="setup">
      <h1>{game.name} · 새 게임</h1>
      <Choice label="대전 방식" value={mode} onChange={(v) => setMode(v as 'hot' | 'bot')} choices={[{ value: 'bot', label: '봇과 대전' }, { value: 'hot', label: '같은 기기 2인' }]} />
      {mode === 'bot' && (
        <Choice label="봇 난이도" value={level} onChange={(v) => setLevel(v as BotLevel)} choices={[{ value: 'easy', label: '쉬움' }, { value: 'normal', label: '보통' }, { value: 'hard', label: '어려움' }]} />
      )}
      <Choice
        label={game.firstLabel}
        value={first}
        onChange={(v) => setFirst(v as '0' | '1' | 'R')}
        choices={[{ value: '0', label: mode === 'bot' ? '나 (파랑)' : '파랑' }, { value: '1', label: mode === 'bot' ? '봇 (빨강)' : '빨강' }, { value: 'R', label: '무작위' }]}
      />
      {game.options.map((o) => (
        <Choice key={o.key} label={o.label} value={extra[o.key]} onChange={(v) => setExtra({ ...extra, [o.key]: v })} choices={o.choices} />
      ))}
      <div className="acts">
        <button onClick={onCancel}>취소</button>
        <button className="pri" onClick={start}>
          시작
        </button>
      </div>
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
