import { readFile } from 'node:fs/promises';
import { selectDraw,sha256,type DrawInput } from '../lib/draw/select.ts';

type Proof=DrawInput&{beacon:string;signature:string;orderedIds:string[];resultHash:string};
const path=process.argv[2];
if (!path) throw new Error('사용법: pnpm verify-draw proof.json');
const proof=JSON.parse(await readFile(path,'utf8')) as Proof;
if (!/^[0-9a-f]{96}$/.test(proof.signature)||sha256(Buffer.from(proof.signature,'hex'))!==proof.beacon)
  throw new Error('비콘 서명의 해시가 일치하지 않습니다.');
const result=selectDraw(proof,proof.beacon);
if (result.resultHash!==proof.resultHash||JSON.stringify(result.orderedIds)!==JSON.stringify(proof.orderedIds)) {
  console.error('공개된 추첨 결과와 계산 결과가 일치하지 않습니다.');
  process.exitCode=1;
} else console.log('커밋, 후보 목록, 비콘 해시, 결과 순서가 일치합니다.');

