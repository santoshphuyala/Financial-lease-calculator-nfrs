import test from 'node:test';
import assert from 'node:assert/strict';

import { buildXlsx } from '../src/xlsx.js';

const decoder = new TextDecoder();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Minimal reader for the stored-method ZIP the writer produces. */
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map();
  let offset = 0;

  while (view.getUint32(offset, true) === 0x04034b50) {
    const crc = view.getUint32(offset + 14, true);
    const size = view.getUint32(offset + 18, true);
    const nameLength = view.getUint16(offset + 26, true);
    const extraLength = view.getUint16(offset + 28, true);
    const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLength));
    const start = offset + 30 + nameLength + extraLength;
    const data = bytes.subarray(start, start + size);
    assert.equal(crc32(data), crc, `${name} CRC matches the header`);
    files.set(name, data);
    offset = start + size;
  }

  return files;
}

test('xlsx writer produces a valid stored ZIP package', () => {
  const bytes = buildXlsx([
    {
      name: 'Summary',
      rows: [
        [{ value: 'Sajilo Lease', header: true }, null],
        ['Lease liability', 1286642.6],
      ],
    },
    {
      name: 'Fiscal years',
      rows: [
        [{ value: 'Fiscal year', header: true }, { value: 'Interest', header: true }],
        ['FY 2082/83', 155327.55],
      ],
    },
  ]);

  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);

  const files = readZip(bytes);
  for (const name of [
    '[Content_Types].xml',
    '_rels/.rels',
    'xl/workbook.xml',
    'xl/_rels/workbook.xml.rels',
    'xl/styles.xml',
    'xl/worksheets/sheet1.xml',
    'xl/worksheets/sheet2.xml',
  ]) {
    assert.ok(files.has(name), `${name} present`);
  }

  const workbook = decoder.decode(files.get('xl/workbook.xml'));
  assert.match(workbook, /name="Summary"/);
  assert.match(workbook, /name="Fiscal years"/);

  const summary = decoder.decode(files.get('xl/worksheets/sheet1.xml'));
  assert.match(summary, /Sajilo Lease/);
  assert.match(summary, /<v>1286642.6<\/v>/);
  assert.match(summary, /t="inlineStr"/);

  const fiscal = decoder.decode(files.get('xl/worksheets/sheet2.xml'));
  assert.match(fiscal, /FY 2082\/83/);
  assert.match(fiscal, /<v>155327.55<\/v>/);
});

test('xlsx writer escapes XML and sanitises sheet names', () => {
  const bytes = buildXlsx([
    {
      name: 'Journal: day/one [x]',
      rows: [['A & B <tag> "quoted"'], ['safe']],
    },
    { name: 'Journal: day/one [x]', rows: [['second']] },
  ]);
  const files = readZip(bytes);
  const workbook = decoder.decode(files.get('xl/workbook.xml'));

  const names = [...workbook.matchAll(/<sheet name="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(names.length, 2);
  assert.notEqual(names[0], names[1], 'duplicate names are disambiguated');
  for (const name of names) {
    assert.ok(name.length <= 31);
    assert.ok(!/[\\/?*[\]:]/.test(name));
  }

  const sheet = decoder.decode(files.get('xl/worksheets/sheet1.xml'));
  assert.match(sheet, /A &amp; B &lt;tag&gt; &quot;quoted&quot;/);
  assert.doesNotMatch(sheet, /<tag>/);
});

test('xlsx writer handles numbers, blanks and booleans', () => {
  const bytes = buildXlsx([
    {
      name: 'Types',
      rows: [[1, 2.5, '', null, true], [{ value: 3, bold: true }, 'text']],
    },
  ]);
  const sheet = decoder.decode(readZip(bytes).get('xl/worksheets/sheet1.xml'));

  assert.match(sheet, /<c r="A1" s="2"><v>1<\/v><\/c>/);
  assert.match(sheet, /<c r="B1" s="2"><v>2.5<\/v><\/c>/);
  assert.doesNotMatch(sheet, /<c r="C1"/);
  assert.match(sheet, /<c r="E1" s="0" t="b"><v>1<\/v><\/c>/);
  assert.match(sheet, /<c r="A2" s="3"><v>3<\/v><\/c>/);
});
