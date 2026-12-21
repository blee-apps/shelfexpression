// No widows: a paragraph never ends on a lone word. The last word of the line
// above comes down to keep it company, if it fits and leaves that line at
// least two words.
export function noWidow(lines: string[], fits: (i: number, s: string) => boolean): string[] {
  const n = lines.length;
  if (n < 2) return lines;
  const out = lines.slice();
  if (out[n - 1].split(' ').length < 2) {
    const prev = out[n - 2].split(' ');
    if (prev.length < 3) return out;
    const moved = prev.pop()!;
    const last = moved + ' ' + out[n - 1];
    if (!fits(n - 1, last)) return out;
    out[n - 2] = prev.join(' '); out[n - 1] = last;
  }
  return out;
}
