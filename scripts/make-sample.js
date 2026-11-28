import sharp from 'sharp';
import { writeFile } from 'node:fs/promises';
import { mathSvg } from '../lib/pdf.js';

const formula = mathSvg('x^3-3x=k', 45);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="680">
<rect width="1000" height="680" fill="#d8dadd"/>
<g transform="translate(42 25) rotate(-1 450 300)">
<rect x="8" y="10" width="908" height="620" rx="4" fill="#b6b8bc"/>
<rect width="908" height="620" rx="4" fill="#fffefb"/>
<g fill="#20252c" font-family="Apple SD Gothic Neo, sans-serif" font-size="29">
<text x="58" y="78" font-size="23">수학 · 오답 문제</text>
<path d="M58 102H850" stroke="#d2d4d6"/>
<text x="58" y="164" font-weight="bold">12.</text>
<text x="118" y="164">방정식</text>
<g transform="translate(226 119)">${formula.markup.replace(/\s(?:width|height)="[^"]*"/g, '').replace('<svg ', `<svg width="${formula.width}" height="${formula.height}" `)}</g>
<text x="118" y="216">가 서로 다른 세 실근을 갖도록 하는 정수 k의</text>
<text x="118" y="264">개수는?</text>
<text x="118" y="346">① 1　　② 2　　③ 3　　④ 4　　⑤ 5</text>
<text x="120" y="446" fill="#666f7a" font-size="25" transform="rotate(2 120 446)">f′(x) = 3x² − 3</text>
</g>
<path d="M106 332q16-23 39-9q20 21-3 39q-30 13-40-14" fill="none" stroke="#7d8792" stroke-width="3"/>
<path d="M70 130l33 46m0-46l-33 46" stroke="#c85959" stroke-width="5" stroke-linecap="round"/>
</g></svg>`;
await sharp(Buffer.from(svg)).png().toFile(new URL('../public/assets/sample-homework.png', import.meta.url).pathname);
console.log('Bundled sample photo written.');
