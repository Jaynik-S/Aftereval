const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const PIECE_VALUES = { P: 1, N: 3, B: 3, R: 5, Q: 9 };
const CAPTURE_ORDER = ['P', 'N', 'B', 'R', 'Q'];
const SQUARE_RE = /^[a-h][1-8]$/;

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Metadata and icon builder for all 10 move classification labels.
 */
export const LABEL_META = {
  Brilliant: { color: '#1bada6', text: '!!', kind: 'text' },
  Great: { color: '#5c8bb0', text: '!', kind: 'text' },
  Best: { color: '#81b64c', kind: 'star' },
  Excellent: { color: '#96bc4b', kind: 'thumb' },
  Good: { color: '#6f9550', kind: 'check' },
  Book: { color: '#b08968', kind: 'book' },
  Inaccuracy: { color: '#f0b940', text: '?!', kind: 'text', darkText: true },
  Mistake: { color: '#e58f2a', text: '?', kind: 'text' },
  Miss: { color: '#eb6a5e', kind: 'miss' },
  Blunder: { color: '#ca3431', text: '??', kind: 'text' },
};

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Create a crisp circular SVG badge element for a classification label.
 * Returns null if the label is missing or unknown.
 */
export function createLabelBadge(label, sizePx = 18) {
  const meta = LABEL_META[label];
  if (!meta) return null;

  const svg = svgEl('svg', {
    viewBox: '0 0 24 24',
    width: sizePx,
    height: sizePx,
    class: 'cls-icon',
    'aria-hidden': 'true',
  });

  svg.appendChild(svgEl('circle', { cx: 12, cy: 12, r: 12, fill: meta.color }));

  const fg = meta.darkText ? '#1f1d17' : '#ffffff';

  if (meta.kind === 'text') {
    const text = svgEl('text', {
      x: 12,
      y: 12.6,
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      fill: fg,
      'font-size': meta.text.length > 1 ? 12.5 : 15,
      'font-weight': 900,
      'font-family': '-apple-system, BlinkMacSystemFont, Segoe UI, sans-serif',
    });
    text.textContent = meta.text;
    svg.appendChild(text);
  } else if (meta.kind === 'star') {
    svg.appendChild(
      svgEl('path', {
        d: 'M12 4.6l2.12 4.3 4.74.69-3.43 3.34.81 4.72L12 15.42l-4.24 2.23.81-4.72-3.43-3.34 4.74-.69L12 4.6z',
        fill: fg,
      })
    );
  } else if (meta.kind === 'thumb') {
    svg.appendChild(
      svgEl('path', {
        d: 'M7 11v7H5a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1h2zm2 7v-7.2l3.1-4.6c.4-.6 1.3-.7 1.9-.2.4.3.6.9.5 1.4L13.7 11H18c1.1 0 1.9 1 1.7 2.1l-.9 4.2c-.2.9-1 1.7-2 1.7H9z',
        fill: fg,
      })
    );
  } else if (meta.kind === 'check') {
    svg.appendChild(
      svgEl('path', {
        d: 'M6.8 12.5l3.5 3.5 7-7.2',
        fill: 'none',
        stroke: fg,
        'stroke-width': 2.8,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
      })
    );
  } else if (meta.kind === 'book') {
    svg.appendChild(
      svgEl('path', {
        d: 'M5.5 7.2c1.8-.8 4.2-.8 6 .4 1.8-1.2 4.2-1.2 6-.4a1 1 0 0 1 .6.9v8.4c0 .5-.5.9-1 .7-1.6-.6-3.7-.6-5.2.4a.7.7 0 0 1-.8 0c-1.5-1-3.6-1-5.2-.4-.5.2-1-.2-1-.7V8.1c0-.4.2-.7.6-.9z',
        fill: 'none',
        stroke: fg,
        'stroke-width': 1.7,
        'stroke-linejoin': 'round',
      })
    );
    svg.appendChild(
      svgEl('line', {
        x1: 11.5,
        y1: 7.7,
        x2: 11.5,
        y2: 17.5,
        stroke: fg,
        'stroke-width': 1.6,
      })
    );
  } else if (meta.kind === 'miss') {
    svg.appendChild(
      svgEl('path', {
        d: 'M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6',
        fill: 'none',
        stroke: fg,
        'stroke-width': 2.8,
        'stroke-linecap': 'round',
      })
    );
  }

  return svg;
}

function parseFenPlacement(fen) {
  const pieces = new Map();
  fen.split(' ')[0].split('/').forEach((rank, row) => {
    let file = 0;
    for (const ch of rank) {
      if (/\d/.test(ch)) {
        file += Number(ch);
      } else {
        const color = ch === ch.toUpperCase() ? 'w' : 'b';
        pieces.set(FILES[file++] + (8 - row), color + ch.toUpperCase());
      }
    }
  });
  return { pieces };
}

// Counting actual captures avoids treating promotions as missing pawns.
export function computeMaterial(moves, ply) {
  const taken = { w: {}, b: {} };
  let diff = 0;
  for (let i = 0; i < ply; i++) {
    const { color, captured, promotion } = moves[i];
    const sign = color === 'w' ? 1 : -1;
    if (captured) {
      const type = captured.toUpperCase();
      taken[color][type] = (taken[color][type] || 0) + 1;
      diff += sign * PIECE_VALUES[type];
    }
    if (promotion) diff += sign * (PIECE_VALUES[promotion.toUpperCase()] - 1);
  }
  const groups = (counts, color) => CAPTURE_ORDER.filter(t => counts[t])
    .map(t => ({ code: color + t, count: counts[t] }));
  return {
    capturedByWhite: groups(taken.w, 'b'),
    capturedByBlack: groups(taken.b, 'w'),
    whiteAdvantage: Math.max(0, diff),
    blackAdvantage: Math.max(0, -diff),
  };
}

/**
 * Convert a white-POV centipawn value to win percentage [0, 100]
 * using the standard logistic curve so eval bar and graph stay synced.
 */
export function cpToWhiteWinPct(cp) {
  const clamped = Math.max(-1500, Math.min(1500, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
}

/**
 * Format an engine score entry (white POV) into display text,
 * white win percentage [0, 100], and winning side ('w' | 'b' | 'even').
 */
export function formatEval(score, result = null) {
  if (!score || typeof score !== 'object') {
    return { text: '—', barText: '', whitePct: 50, side: 'pending' };
  }

  const mate = typeof score.mate === 'number' && Number.isFinite(score.mate) ? score.mate : null;
  const cp = typeof score.cp === 'number' && Number.isFinite(score.cp) ? score.cp : 0;

  if (mate !== null) {
    if (mate === 0) {
      if (cp > 0 || result === '1-0') {
        return { text: '1-0', barText: '#', whitePct: 100, side: 'w' };
      }
      if (cp < 0 || result === '0-1') {
        return { text: '0-1', barText: '#', whitePct: 0, side: 'b' };
      }
      return { text: '#', barText: '#', whitePct: 50, side: 'even' };
    }
    const isWhite = mate > 0;
    const abs = Math.abs(mate);
    return {
      text: `${isWhite ? '+' : '-'}M${abs}`,
      barText: `M${abs}`,
      whitePct: isWhite ? 100 : 0,
      side: isWhite ? 'w' : 'b',
    };
  }

  // Handle mate sentinels passed without mate field
  if (Math.abs(cp) >= 9900) {
    const isWhite = cp > 0;
    return {
      text: isWhite ? '+M' : '-M',
      barText: 'M',
      whitePct: isWhite ? 100 : 0,
      side: isWhite ? 'w' : 'b',
    };
  }

  const pawns = cp / 100;
  const absPawns = Math.abs(pawns);
  const rounded = absPawns >= 10 ? absPawns.toFixed(0) : absPawns.toFixed(1);
  const isZero = absPawns < 0.05;
  const text = isZero ? '0.0' : `${pawns > 0 ? '+' : '-'}${rounded}`;
  const barText = isZero ? '0.0' : rounded;
  const whitePct = cpToWhiteWinPct(cp);
  const side = isZero ? 'even' : pawns > 0 ? 'w' : 'b';

  return { text, barText, whitePct, side };
}

/**
 * Validate and parse a UCI move string (e.g. "e2e4", "e7e8q").
 */
export function parseUci(uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const from = uci.slice(0, 2).toLowerCase();
  const to = uci.slice(2, 4).toLowerCase();
  if (!SQUARE_RE.test(from) || !SQUARE_RE.test(to) || from === to) return null;
  const promotion = uci.length >= 5 ? uci[4].toLowerCase() : undefined;
  return { from, to, promotion };
}

function squareToGrid(sq, orientation) {
  const fileIdx = sq.charCodeAt(0) - 97;
  const rankIdx = sq.charCodeAt(1) - 49;
  if (orientation === 'b') {
    return { col: 7 - fileIdx, row: rankIdx };
  }
  return { col: fileIdx, row: 7 - rankIdx };
}

/**
 * Build a single seamless SVG arrow path (shaft + triangular head) in 0..800 coordinates.
 */
function buildArrowPath(fromSq, toSq, orientation) {
  const a = squareToGrid(fromSq, orientation);
  const b = squareToGrid(toSq, orientation);

  const x1 = a.col * 100 + 50;
  const y1 = a.row * 100 + 50;
  const x2 = b.col * 100 + 50;
  const y2 = b.row * 100 + 50;

  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 1) return '';

  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  const startOffset = 18;
  const tipOffset = 8;
  const headLen = 30;
  const halfShaft = 10.5;
  const halfHead = 25;

  const sx = x1 + ux * startOffset;
  const sy = y1 + uy * startOffset;
  const tx = x2 - ux * tipOffset;
  const ty = y2 - uy * tipOffset;
  const hx = tx - ux * headLen;
  const hy = ty - uy * headLen;

  const pts = [
    [sx + px * halfShaft, sy + py * halfShaft],
    [hx + px * halfShaft, hy + py * halfShaft],
    [hx + px * halfHead, hy + py * halfHead],
    [tx, ty],
    [hx - px * halfHead, hy - py * halfHead],
    [hx - px * halfShaft, hy - py * halfShaft],
    [sx - px * halfShaft, sy - py * halfShaft],
  ];

  return (
    pts
      .map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ') + ' Z'
  );
}

/**
 * Create the interactive display chessboard inside `container`.
 */
export function createBoard(container) {
  container.textContent = '';

  const grid = document.createElement('div');
  grid.className = 'board-grid';

  const arrowSvg = svgEl('svg', {
    viewBox: '0 0 800 800',
    class: 'board-arrows',
    'aria-hidden': 'true',
  });
  const arrowPath = svgEl('path', { class: 'best-arrow-path', d: '' });
  arrowSvg.appendChild(arrowPath);

  const badgeLayer = document.createElement('div');
  badgeLayer.className = 'board-badges';

  const cells = [];

  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const sqEl = document.createElement('div');
      const isLight = (row + col) % 2 === 0;
      sqEl.className = `square ${isLight ? 'square--light' : 'square--dark'}`;

      let rankCoord = null;
      let fileCoord = null;

      if (col === 0) {
        rankCoord = document.createElement('span');
        rankCoord.className = 'coord coord--rank';
        sqEl.appendChild(rankCoord);
      }
      if (row === 7) {
        fileCoord = document.createElement('span');
        fileCoord.className = 'coord coord--file';
        sqEl.appendChild(fileCoord);
      }

      const img = document.createElement('img');
      img.className = 'piece';
      img.alt = '';
      img.draggable = false;
      img.hidden = true;
      sqEl.appendChild(img);

      grid.appendChild(sqEl);
      cells.push({
        row,
        col,
        el: sqEl,
        rankCoord,
        fileCoord,
        img,
        pieceCode: null,
        highlighted: false,
      });
    }
  }

  container.appendChild(grid);
  container.appendChild(arrowSvg);
  container.appendChild(badgeLayer);

  let currentOrientation = null;
  let currentArrowKey = '';
  let currentBadgeKey = '';

  function updateCoords(orientation) {
    for (const cell of cells) {
      if (cell.rankCoord) {
        cell.rankCoord.textContent =
          orientation === 'b' ? String(cell.row + 1) : String(8 - cell.row);
      }
      if (cell.fileCoord) {
        cell.fileCoord.textContent =
          orientation === 'b' ? FILES[7 - cell.col] : FILES[cell.col];
      }
    }
  }

  function update({ fen, orientation = 'w', lastMove = null, label = null, bestMove = null }) {
    const orient = orientation === 'b' ? 'b' : 'w';
    if (orient !== currentOrientation) {
      currentOrientation = orient;
      updateCoords(orient);
    }

    const { pieces } = parseFenPlacement(fen);
    const hlFrom = lastMove?.from?.toLowerCase() || null;
    const hlTo = lastMove?.to?.toLowerCase() || null;

    for (const cell of cells) {
      const file = orient === 'b' ? FILES[7 - cell.col] : FILES[cell.col];
      const rank = orient === 'b' ? cell.row + 1 : 8 - cell.row;
      const sq = `${file}${rank}`;
      cell.el.dataset.square = sq;

      const pieceCode = pieces.get(sq) || null;
      if (pieceCode !== cell.pieceCode) {
        cell.pieceCode = pieceCode;
        if (pieceCode) {
          cell.img.src = `pieces/${pieceCode}.svg`;
          cell.img.hidden = false;
        } else {
          cell.img.hidden = true;
          cell.img.removeAttribute('src');
        }
      }

      const isHl = sq === hlFrom || sq === hlTo;
      if (isHl !== cell.highlighted) {
        cell.highlighted = isHl;
        cell.el.classList.toggle('square--highlight', isHl);
      }
    }

    // Best-move green arrow
    const parsedBest = parseUci(bestMove);
    const arrowKey = parsedBest ? `${orient}:${parsedBest.from}${parsedBest.to}` : '';
    if (arrowKey !== currentArrowKey) {
      currentArrowKey = arrowKey;
      arrowPath.setAttribute(
        'd',
        parsedBest ? buildArrowPath(parsedBest.from, parsedBest.to, orient) : ''
      );
    }

    // Destination classification badge
    const badgeValid = Boolean(hlTo && SQUARE_RE.test(hlTo) && LABEL_META[label]);
    const badgeKey = badgeValid ? `${orient}:${hlTo}:${label}` : '';
    if (badgeKey !== currentBadgeKey) {
      currentBadgeKey = badgeKey;
      badgeLayer.textContent = '';
      if (badgeValid) {
        const { col, row } = squareToGrid(hlTo, orient);
        const badgeEl = document.createElement('div');
        badgeEl.className = 'board-badge';
        badgeEl.style.left = `${(col + 1) * 12.5}%`;
        badgeEl.style.top = `${row * 12.5}%`;
        const icon = createLabelBadge(label, 28);
        if (icon) {
          badgeEl.appendChild(icon);
          badgeLayer.appendChild(badgeEl);
        }
      }
    }
  }

  return { update };
}
