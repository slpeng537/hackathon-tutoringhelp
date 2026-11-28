import PDFDocument from 'pdfkit';
import SVGtoPDF from 'svg-to-pdfkit';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { AllPackages } from 'mathjax-full/js/input/tex/AllPackages.js';
import { fileURLToPath } from 'node:url';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const math = mathjax.document('', { InputJax: new TeX({ packages: AllPackages }), OutputJax: new SVG({ fontCache: 'none' }) });
const font = fileURLToPath(new URL('../public/assets/NotoSansCJKkr-Regular.otf', import.meta.url));

export function mathSvg(tex, size = 13) {
  if (tex.length > 2000 || /\\(?:href|url|html|includegraphics|require)/.test(tex)) throw new Error('지원하지 않는 수식 명령입니다.');
  const node = math.convert(tex, { display: false });
  const svg = adaptor.firstChild(node);
  let markup = adaptor.outerHTML(svg);
  if (/data-mjx-error/.test(markup)) throw new Error('수식 표기를 확인하세요.');
  const box = adaptor.getAttribute(svg, 'viewBox').split(/\s+/).map(Number);
  // MathJax emits ex units; normalize the outer viewport so svg-to-pdfkit
  // cannot resolve ex against a different inherited font size.
  markup = markup.replace(/\s(?:width|height)="[^"]*"/g, '').replace('<svg ', `<svg width="${box[2] / 1000 * size}" height="${box[3] / 1000 * size}" `);
  return { markup, width: box[2] / 1000 * size, height: box[3] / 1000 * size, top: box[1] / 1000 * size };
}

export async function worksheetPdf(questions) {
  const doc = new PDFDocument({ size: 'A4', margin: 48, autoFirstPage: false, info: { Title: '연습 문제', Author: '', Subject: '' } });
  doc.registerFont('Korean', font);
  const chunks = [];
  const completed = new Promise((resolve, reject) => {
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  let y = 48;
  const width = 499;
  function paragraph(text, size = 12.5, indent = 0) {
    const max = width - indent;
    const runs = [];
    for (const token of text.split(/(\$\$[\s\S]*?\$\$|\$[^$]+\$)/g).filter(Boolean)) {
      if (token.startsWith('$')) {
        const tex = token.replace(/^\$\$?|\$\$?$/g, '');
        const svg = mathSvg(tex, size);
        const scale = Math.min(1, max / svg.width);
        if (scale < 0.65) throw Object.assign(new Error('한 줄에 너무 긴 수식이 있습니다. 수식을 나누어 주세요.'), { status: 422 });
        runs.push({ ...svg, width: svg.width * scale, height: svg.height * scale, top: svg.top * scale });
      } else {
        for (const ch of token) {
          doc.font('Korean').fontSize(size);
          runs.push({ text: ch, width: doc.widthOfString(ch), height: size * 1.3, top: -size });
        }
      }
    }
    let line = [], used = 0;
    function flush() {
      if (!line.length) return;
      const ascent = Math.max(size, ...line.map(r => -r.top));
      const descent = Math.max(size * 0.45, ...line.map(r => r.height + r.top));
      const h = Math.max(24, ascent + descent + 7);
      if (y + h > 760) { doc.addPage(); y = 48; }
      let x = 48 + indent;
      for (const run of line) {
        if (run.markup) SVGtoPDF(doc, run.markup, x, y + ascent + run.top, { width: run.width, height: run.height, assumePt: true, preserveAspectRatio: 'xMinYMin meet' });
        else doc.font('Korean').fontSize(size).fillColor('#111827').text(run.text, x, y + ascent - size, { lineBreak: false });
        x += run.width;
      }
      y += h;
      line = []; used = 0;
    }
    for (const run of runs) {
      if (run.text === '\n') { flush(); continue; }
      if (used + run.width > max) flush();
      line.push(run); used += run.width;
    }
    flush();
    y += 8;
  }
  try {
    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      doc.addPage(); y = 48;
      paragraph(`${i + 1}. ${q.question}`, 13);
      for (const condition of q.conditions) paragraph(condition, 12.5, 14);
      if (q.choices.length) {
        y += 8;
        for (let j = 0; j < q.choices.length; j++) paragraph(`${['①', '②', '③', '④', '⑤'][j]}  ${q.choices[j]}`, 12.5, 12);
      }
      // A minimum half-page of work space, including continuation when necessary.
      if (760 - y < 260) { doc.addPage(); y = 48; }
      doc.save().strokeColor('#e4e7eb').lineWidth(0.35);
      for (let line = y + 38; line < 750; line += 34) doc.moveTo(48, line).lineTo(547, line).stroke();
      doc.restore();
    }
    doc.end();
    return await completed;
  } catch (error) {
    doc.destroy();
    throw error;
  }
}
