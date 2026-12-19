// 서버 함수를 엔진과 함께 한 파일로 묶습니다: npm run build:functions
// 랭크전 AI(배치·레이팅 구간)는 서버에서 두므로 봇 코드도 함께 묶습니다.
import { build } from 'esbuild';
await build({
  entryPoints: ['src/server/edge.ts'],
  outfile: 'supabase/functions/match/index.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  external: ['npm:*'],
  banner: { js: '// 자동 생성 파일입니다. 고치려면 src/server/edge.ts를 고친 뒤 npm run build:functions' },
  legalComments: 'none',
  charset: 'utf8',
});
console.log('supabase/functions/match/index.js');
