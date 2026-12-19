// 서버 함수를 엔진과 함께 한 파일로 묶습니다: npm run build:functions
// 서버는 봇을 쓰지 않으므로 봇 코드는 빼서 파일을 작게 유지합니다.
import { build } from 'esbuild';
const noBots = {
  name: 'no-bots',
  setup(b) {
    b.onResolve({ filter: /\/bot\.js$/ }, (a) => ({ path: a.path, namespace: 'no-bot' }));
    b.onLoad({ filter: /.*/, namespace: 'no-bot' }, () => ({
      contents: 'const no = () => { throw new Error("서버에서는 봇을 쓰지 않습니다"); }; export const sudokuBot = no, pokerBot = no, numberTrickBot = no, oetonggilBot = no;',
      loader: 'js',
    }));
  },
};
await build({
  entryPoints: ['src/server/edge.ts'],
  outfile: 'supabase/functions/match/index.js',
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  external: ['npm:*'],
  plugins: [noBots],
  banner: { js: '// 자동 생성 파일입니다. 고치려면 src/server/edge.ts를 고친 뒤 npm run build:functions' },
  legalComments: 'none',
  charset: 'utf8',
});
console.log('supabase/functions/match/index.js');
