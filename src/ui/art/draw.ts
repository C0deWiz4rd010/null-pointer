/**
 * Pictures printed in two inks, stored as lists of strokes: `<pen>:<SVG path data>`, drawn in order.
 * Capital pens draw lines, small pens fill areas.
 *   i / I  ink          a / A  second ink (accent)          p / P  bare paper (cuts into what is below)
 */
export type Picture = readonly string[];

const SVG = 'http://www.w3.org/2000/svg';

export function draw(picture: Picture, viewBox: string, className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  for (const stroke of picture) {
    const pen = stroke[0];
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', stroke.slice(2));
    path.setAttribute('class', `pen-${pen.toLowerCase()}${pen === pen.toUpperCase() ? ' line' : ''}`);
    svg.appendChild(path);
  }
  return svg;
}
