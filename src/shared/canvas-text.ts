export type MeasureText = (text: string) => number;

export interface WrapCanvasTextOptions {
  maxLines?: number;
}

function breakLongToken(token: string, maxWidth: number, measure: MeasureText): string[] {
  if (!token) return [];
  if (measure(token) <= maxWidth) return [token];
  const pieces: string[] = [];
  let current = "";
  for (const char of token) {
    const next = current + char;
    if (current && measure(next) > maxWidth) {
      pieces.push(current);
      current = char;
    } else {
      current = next;
    }
  }
  if (current) pieces.push(current);
  return pieces;
}

export function wrapCanvasText(
  text: string,
  maxWidth: number,
  measure: MeasureText,
  options: WrapCanvasTextOptions = {},
): string[] {
  const paragraphs = text.replace(/\r\n/g, "\n").split("\n");
  const lines: string[] = [];

  for (const paragraph of paragraphs) {
    const words = paragraph.split(/\s+/).filter(Boolean);
    if (!words.length) {
      lines.push("");
      continue;
    }
    let current = "";
    for (const word of words) {
      for (const piece of breakLongToken(word, maxWidth, measure)) {
        const next = current ? `${current} ${piece}` : piece;
        if (!current || measure(next) <= maxWidth) {
          current = next;
        } else {
          lines.push(current);
          current = piece;
        }
      }
    }
    if (current) lines.push(current);
  }

  const maxLines = options.maxLines;
  if (maxLines && lines.length > maxLines) {
    const clipped = lines.slice(0, maxLines);
    const last = clipped[maxLines - 1] ?? "";
    clipped[maxLines - 1] = `${last.replace(/…$/u, "").trimEnd()}…`;
    return clipped;
  }
  return lines;
}

export function textLooksRtl(text: string): boolean {
  return /[\u0590-\u08FF]/.test(text);
}
