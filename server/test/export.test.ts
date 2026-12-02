import { describe, expect, it } from 'vitest';
import { csvCell, mdEscape, mdLink, safeFilename, toCsv, toMarkdown } from '../src/domain/export.js';
import type { Report } from '@dev-util/shared';

describe('csv', () => {
  it.each(['=1+1', '+1', '-1', '@x', '|x', '\tx', '\rx', '\nx', '  =1', ' \t@x'])('prefixes %j', (v) => {
    expect(csvCell(v).replace(/^"/, '').startsWith("'")).toBe(true);
  });
  it('quotes commas, quotes and newlines per RFC 4180', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('safe')).toBe('safe');
    expect(toCsv([['a', 1], ['=x', 2]])).toBe("a,1\r\n'=x,2\r\n");
  });
});

describe('markdown', () => {
  it('escapes pipes, collapses newlines, escapes angle brackets', () => {
    expect(mdEscape('a|b\nc\r\nd')).toBe('a\\|b c d');
    expect(mdEscape('<script>x</script>')).toBe('&lt;script&gt;x&lt;/script&gt;');
  });
  it('links only https://github.com URLs', () => {
    expect(mdLink('t', 'https://github.com/o/r/pull/1')).toBe('[t](https://github.com/o/r/pull/1)');
    expect(mdLink('t', 'javascript:alert(1)')).toBe('t');
    expect(mdLink('t', 'https://evil.com/x')).toBe('t');
    expect(mdLink('t', 'https://github.com/a)b')).toBe('t');
  });
  it('renders a report without individuals by default', () => {
    const r = { team: 'T|x', from: '2026-01-01', to: '2026-01-07', summary: { headline: 'h' }, weeks: [{ weekStart: '2026-01-01', utilizationPct: 50, throughput: 2, cycleP50: null, unplannedShare: 0 }] } as unknown as Report;
    const md = toMarkdown(r);
    expect(md).toContain('T\\|x');
    expect(md).not.toContain('Developer');
  });
});

describe('safeFilename', () => {
  it('strips traversal and control characters', () => {
    expect(safeFilename('../a b\r\nX')).toBe('a-b-x');
    expect(safeFilename('***')).toBe('team');
    expect(safeFilename('Eng_Team-1')).toBe('eng_team-1');
  });
});
