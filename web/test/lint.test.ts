import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = join(__dirname, '../src');
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
const all = files(SRC);
const code = all.filter((f) => /\.(tsx?|css)$/.test(f));

describe('web source lint', () => {
  const banned: [string, RegExp][] = [
    ['hex color', /#[0-9a-fA-F]{3,8}\b(?![\w-])/],
    ['rgb(', /\brgb\(/],
    ['rgba(', /\brgba\(/],
    ['hsl(', /\bhsl\(/],
    ['hsla(', /\bhsla\(/],
    ['oklch(', /\boklch\(/],
    ['dangerouslySetInnerHTML', /dangerouslySetInnerHTML/],
    ['toLocaleDateString', /toLocaleDateString/],
    ['Intl.DateTimeFormat', /Intl\.DateTimeFormat/],
  ];
  it.each(banned)('contains no %s', (_n, re) => {
    const hits = code.filter((f) => re.test(readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')));
    expect(hits).toEqual([]);
  });
  it('keeps every file under 500 lines', () => {
    for (const f of all) expect(readFileSync(f, 'utf8').split('\n').length, f).toBeLessThanOrEqual(500);
  });
  it('gives every external anchor target and rel', () => {
    for (const f of code.filter((x) => x.endsWith('.tsx'))) {
      for (const a of readFileSync(f, 'utf8').match(/<a\s[^>]*href=\{[^}]*\.url\}[^>]*>/g) ?? []) {
        expect(a, f).toContain('target="_blank"');
        expect(a, f).toContain('rel="noopener noreferrer"');
      }
    }
  });
  it('imports both token and SDK stylesheets in main.tsx', () => {
    const main = readFileSync(join(SRC, 'main.tsx'), 'utf8');
    expect(main).toContain("@elastio/pursuit-ui/tokens.css");
    expect(main).toContain("@elastio/pursuit-ui/styles.css");
  });
});
