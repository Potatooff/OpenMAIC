/**
 * A slide element in a few words, for the state a classroom agent reads.
 */
import type { PPTElement } from '@openmaic/dsl';
import { Parser } from 'htmlparser2';

function plainText(html: string): string {
  let text = '';
  // A parser only: no DOM, scripts, network, or HTML execution.
  const parser = new Parser(
    {
      ontext: (value) => {
        text += value;
      },
      onclosetag: (name) => {
        if (name === 'p' || name === 'div') text += '\n';
      },
      onopentag: (name) => {
        if (name === 'br') text += '\n';
      },
    },
    { decodeEntities: true },
  );
  parser.end(html);
  return text.trim();
}

function elementText(element: PPTElement): string {
  switch (element.type) {
    case 'text':
      return plainText(element.content);
    case 'shape':
      return plainText(element.text?.content ?? '');
    case 'latex':
      return element.latex;
    case 'code':
      return element.lines.map((line) => line.content).join('\n');
    case 'table':
      return element.data
        .map((row) => row.map((cell) => plainText(cell.text)).join('\t'))
        .join('\n');
    default:
      return '';
  }
}

export function summarizeDirectorElement(element: PPTElement) {
  const common = {
    id: element.id,
    type: element.type,
    text: elementText(element),
    // Charts carry their meaning in structured data rather than text nodes.
    ...(element.type === 'chart' ? { chartType: element.chartType, data: element.data } : {}),
  };
  if (element.type === 'line') {
    // PPTLineElement has no rotation or height. BaseLineElement renders local
    // points translated by left/top; its width is stroke thickness, not span.
    const point = ([x, y]: [number, number]) => [element.left + x, element.top + y];
    const start = point(element.start);
    const end = point(element.end);
    return {
      ...common,
      x: Math.min(start[0], end[0]),
      y: Math.min(start[1], end[1]),
      width: Math.abs(end[0] - start[0]),
      height: Math.abs(end[1] - start[1]),
      start,
      end,
      startMarker: element.points[0],
      endMarker: element.points[1],
      strokeWidth: element.width,
      ...(element.broken ? { broken: point(element.broken) } : {}),
      ...(element.broken2 ? { broken2: point(element.broken2) } : {}),
      ...(element.curve ? { curve: point(element.curve) } : {}),
      ...(element.cubic ? { cubic: element.cubic.map(point) } : {}),
    };
  }
  return {
    ...common,
    x: element.left,
    y: element.top,
    width: element.width,
    height: element.height,
    rotate: element.rotate,
  };
}
