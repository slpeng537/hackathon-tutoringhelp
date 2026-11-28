"""Optional visual-QA helper: pip install pymupdf; run after npm test."""
from pathlib import Path
import pymupdf

root = Path(__file__).resolve().parents[1]
pdf = root / 'output/pdf/verified-worksheet.pdf'
doc = pymupdf.open(pdf)
assert len(doc) == 1, 'Expected one approved question, one worksheet page'
text = ''.join(page.get_text() for page in doc)
assert '방정식' in text and '서로 다른 세 실근' in text
for forbidden in ['정답', '해설', '극댓값', '극솟값', '다음 문제', '민준', '11월', '승인', '원문', '오답']:
    assert forbidden not in text, f'Tutor/admin text leaked: {forbidden}'
assert '\ufffd' not in text
for i, page in enumerate(doc):
    for word in page.get_text('words'):
        assert word[0] >= 47 and word[2] <= 549, f'Text outside horizontal margins: {word}'
        assert word[1] >= 40 and word[3] <= 770, f'Text outside vertical margins: {word}'
    assert len(page.get_drawings()) > 20, 'Expected vector math and working-space rules'
    page.get_pixmap(matrix=pymupdf.Matrix(1.5, 1.5)).save(pdf.with_name(f'verified-worksheet-page-{i + 1}.png'))
print('PASS: Korean extraction, margins, vector math, approved count, no tutor/answer/branding text')
print('Render:', pdf.with_name('verified-worksheet-page-1.png'))
