import { formatEval, LABEL_META } from './board.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

const NOTABLE_LABELS = new Set([
  'Brilliant',
  'Great',
  'Inaccuracy',
  'Mistake',
  'Miss',
  'Blunder',
]);

function svgEl(tag, attrs = {}) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  return node;
}

/**
 * Split a contiguous array of points `{x, y}` around baseline `midY`
 * into closed white-above and black-below fill path strings.
 */
function buildSplitAreaPaths(points, midY) {
  if (points.length === 0) {
    return { white: '', black: '' };
  }

  const expanded = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const da = a.y - midY;
    const db = b.y - midY;
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      expanded.push({ x: a.x + (b.x - a.x) * t, y: midY });
    }
    expanded.push(b);
  }

  let white = `M${expanded[0].x.toFixed(1)},${midY.toFixed(1)}`;
  let black = `M${expanded[0].x.toFixed(1)},${midY.toFixed(1)}`;

  for (const pt of expanded) {
    const wy = Math.min(pt.y, midY);
    const by = Math.max(pt.y, midY);
    white += ` L${pt.x.toFixed(1)},${wy.toFixed(1)}`;
    black += ` L${pt.x.toFixed(1)},${by.toFixed(1)}`;
  }

  const lastX = expanded[expanded.length - 1].x.toFixed(1);
  white += ` L${lastX},${midY.toFixed(1)} Z`;
  black += ` L${lastX},${midY.toFixed(1)} Z`;

  return { white, black };
}

/**
 * Build contiguous segments of scored points so pending `null` entries
 * render cleanly as gaps rather than misleading 0.0 bridges.
 */
function getScoredSegments(scores, toX, toY, result) {
  const segments = [];
  let current = [];

  for (let i = 0; i < scores.length; i++) {
    const s = scores[i];
    if (s && typeof s === 'object') {
      const info = formatEval(s, result);
      current.push({
        ply: i,
        x: toX(i),
        y: toY(info.whitePct),
        info,
      });
    } else if (current.length > 0) {
      segments.push(current);
      current = [];
    }
  }
  if (current.length > 0) {
    segments.push(current);
  }
  return segments;
}

/**
 * Create the interactive evaluation line chart inside `container`.
 */
export function createEvalGraph(container, { onSelectPly }) {
  container.textContent = '';
  container.tabIndex = 0;
  container.setAttribute('role', 'slider');
  container.setAttribute('aria-label', 'Evaluation graph');
  container.setAttribute('aria-valuemin', '0');
  container.setAttribute('aria-valuemax', '0');
  container.setAttribute('aria-valuenow', '0');

  const svg = svgEl('svg', { class: 'graph-svg', preserveAspectRatio: 'none' });
  const midline = svgEl('line', {
    stroke: 'var(--graph-midline)',
    'stroke-width': 1,
    'stroke-dasharray': '3 3',
  });
  const whiteAreasGroup = svgEl('g');
  const blackAreasGroup = svgEl('g');
  const linesGroup = svgEl('g');
  const markersGroup = svgEl('g');

  const hoverLine = svgEl('line', {
    stroke: 'var(--graph-hover)',
    'stroke-width': 1,
    visibility: 'hidden',
  });

  const cursorLine = svgEl('line', {
    stroke: 'var(--graph-cursor)',
    'stroke-width': 1.5,
    visibility: 'hidden',
  });
  const cursorDot = svgEl('circle', {
    r: 4,
    fill: 'var(--graph-cursor)',
    stroke: 'var(--graph-cursor-stroke)',
    'stroke-width': 1.5,
    visibility: 'hidden',
  });

  svg.appendChild(blackAreasGroup);
  svg.appendChild(whiteAreasGroup);
  svg.appendChild(midline);
  svg.appendChild(linesGroup);
  svg.appendChild(markersGroup);
  svg.appendChild(hoverLine);
  svg.appendChild(cursorLine);
  svg.appendChild(cursorDot);

  const tooltip = document.createElement('div');
  tooltip.className = 'graph-tooltip';
  tooltip.hidden = true;

  const ttMove = document.createElement('span');
  const ttEval = document.createElement('span');
  ttEval.className = 'graph-tooltip-eval';
  const ttLabel = document.createElement('span');
  ttLabel.className = 'graph-tooltip-label';
  tooltip.appendChild(ttMove);
  tooltip.appendChild(ttEval);
  tooltip.appendChild(ttLabel);

  container.appendChild(svg);
  container.appendChild(tooltip);

  let width = 320;
  let height = 112;
  let latestState = null;
  let isDragging = false;
  let hoverPly = null;
  let lastDataSig = '';

  const padX = 8;
  const padY = 8;

  function maxPly() {
    if (!latestState) return 0;
    return Math.max(0, (latestState.scores?.length || 1) - 1);
  }

  function toX(ply) {
    const max = maxPly();
    const usableW = Math.max(1, width - padX * 2);
    if (max <= 0) return width / 2;
    return padX + (ply / max) * usableW;
  }

  function toY(whitePct) {
    const usableH = Math.max(1, height - padY * 2);
    const clamped = Math.max(0, Math.min(100, whitePct));
    return padY + (1 - clamped / 100) * usableH;
  }

  function clientXToPly(clientX) {
    const rect = container.getBoundingClientRect();
    const max = maxPly();
    if (max <= 0 || rect.width <= 0) return 0;
    const rel = clientX - rect.left - padX;
    const usableW = Math.max(1, rect.width - padX * 2);
    const ratio = Math.max(0, Math.min(1, rel / usableW));
    return Math.round(ratio * max);
  }

  function updateHoverUI(ply) {
    if (!latestState || ply === null) {
      hoverLine.setAttribute('visibility', 'hidden');
      tooltip.hidden = true;
      return;
    }

    const x = toX(ply);
    hoverLine.setAttribute('x1', x.toFixed(1));
    hoverLine.setAttribute('x2', x.toFixed(1));
    hoverLine.setAttribute('y1', '0');
    hoverLine.setAttribute('y2', String(height));
    hoverLine.setAttribute('visibility', 'visible');

    if (ply === 0) {
      ttMove.textContent = 'Start';
    } else {
      const move = latestState.moves?.[ply - 1];
      const moveNum = Math.floor((ply - 1) / 2) + 1;
      const prefix = move?.color === 'b' ? `${moveNum}...` : `${moveNum}.`;
      ttMove.textContent = move?.san ? `${prefix} ${move.san}` : `Ply ${ply}`;
    }

    const score = latestState.scores?.[ply] ?? null;
    const evalInfo = formatEval(score, latestState.result);
    ttEval.textContent = evalInfo.text;

    const label = ply > 0 ? latestState.labels?.[ply - 1] : null;
    const meta = LABEL_META[label];
    if (meta) {
      ttLabel.textContent = label;
      ttLabel.style.color = meta.color;
      ttLabel.hidden = false;
    } else {
      ttLabel.hidden = true;
    }

    tooltip.hidden = false;
    const ttWidth = tooltip.offsetWidth || 90;
    const minLeft = 6;
    const maxLeft = Math.max(minLeft, width - ttWidth - 6);
    const preferredLeft = x - ttWidth / 2;
    tooltip.style.left = `${Math.max(minLeft, Math.min(maxLeft, preferredLeft))}px`;
  }

  function computeDataSig(scores, labels, result) {
    let sig = `${width}x${height}|${result || ''}|${scores.length}:`;
    for (let i = 0; i < scores.length; i++) {
      const s = scores[i];
      if (s && typeof s === 'object') {
        sig += `${s.cp ?? ''},${s.mate ?? ''};`;
      } else {
        sig += ';';
      }
    }
    sig += '|';
    for (let i = 0; i < labels.length; i++) {
      const l = labels[i];
      if (l && NOTABLE_LABELS.has(l)) sig += `${i}${l[0]}${l[1]}`;
    }
    return sig;
  }

  function render() {
    if (!latestState) return;
    const { scores = [], labels = [], activePly = 0, result = null } = latestState;

    const max = maxPly();
    container.setAttribute('aria-valuemax', String(max));
    container.setAttribute('aria-valuenow', String(activePly));

    const dataSig = computeDataSig(scores, labels, result);
    if (dataSig !== lastDataSig) {
      lastDataSig = dataSig;
      svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

      const midY = toY(50);
      midline.setAttribute('x1', String(padX));
      midline.setAttribute('x2', String(Math.max(padX, width - padX)));
      midline.setAttribute('y1', midY.toFixed(1));
      midline.setAttribute('y2', midY.toFixed(1));

      whiteAreasGroup.textContent = '';
      blackAreasGroup.textContent = '';
      linesGroup.textContent = '';
      markersGroup.textContent = '';

      const segments = getScoredSegments(scores, toX, toY, result);

      for (const seg of segments) {
        if (seg.length >= 2) {
          const { white, black } = buildSplitAreaPaths(seg, midY);
          whiteAreasGroup.appendChild(
            svgEl('path', { d: white, fill: 'var(--graph-white-area)' })
          );
          blackAreasGroup.appendChild(
            svgEl('path', { d: black, fill: 'var(--graph-black-area)' })
          );

          const lineD = seg
            .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
            .join(' ');
          linesGroup.appendChild(
            svgEl('path', {
              d: lineD,
              fill: 'none',
              stroke: 'var(--graph-line)',
              'stroke-width': 1.6,
              'stroke-linejoin': 'round',
              'stroke-linecap': 'round',
            })
          );
        } else if (seg.length === 1) {
          const pt = seg[0];
          linesGroup.appendChild(
            svgEl('circle', {
              cx: pt.x.toFixed(1),
              cy: pt.y.toFixed(1),
              r: 2.5,
              fill: 'var(--graph-line)',
            })
          );
        }

        // Subtle dots for notable classified moves
        for (const pt of seg) {
          if (pt.ply <= 0) continue;
          const label = labels[pt.ply - 1];
          if (!NOTABLE_LABELS.has(label)) continue;
          const meta = LABEL_META[label];
          if (!meta) continue;
          markersGroup.appendChild(
            svgEl('circle', {
              cx: pt.x.toFixed(1),
              cy: pt.y.toFixed(1),
              r: 2.6,
              fill: meta.color,
              opacity: 0.9,
              'data-ply': String(pt.ply),
            })
          );
        }
      }
    }

    // Active cursor
    if (scores.length > 0) {
      const cx = toX(activePly);
      cursorLine.setAttribute('x1', cx.toFixed(1));
      cursorLine.setAttribute('x2', cx.toFixed(1));
      cursorLine.setAttribute('y1', '0');
      cursorLine.setAttribute('y2', String(height));
      cursorLine.setAttribute('visibility', 'visible');

      const activeScore = scores[activePly] ?? null;
      if (activeScore && typeof activeScore === 'object') {
        const cy = toY(formatEval(activeScore, result).whitePct);
        cursorDot.setAttribute('cx', cx.toFixed(1));
        cursorDot.setAttribute('cy', cy.toFixed(1));
        cursorDot.setAttribute('visibility', 'visible');
      } else {
        cursorDot.setAttribute('visibility', 'hidden');
      }
    } else {
      cursorLine.setAttribute('visibility', 'hidden');
      cursorDot.setAttribute('visibility', 'hidden');
    }

    if (hoverPly !== null) {
      updateHoverUI(hoverPly);
    }
  }

  function handlePointerDown(e) {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    isDragging = true;
    try {
      container.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unavailable
    }
    const ply = clientXToPly(e.clientX);
    hoverPly = ply;
    onSelectPly(ply);
    updateHoverUI(ply);
  }

  function handlePointerMove(e) {
    const ply = clientXToPly(e.clientX);
    hoverPly = ply;
    if (isDragging) {
      onSelectPly(ply);
    }
    updateHoverUI(ply);
  }

  function handlePointerUp(e) {
    if (!isDragging) return;
    isDragging = false;
    try {
      container.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  }

  function handlePointerLeave() {
    if (isDragging) return;
    hoverPly = null;
    updateHoverUI(null);
  }

  container.addEventListener('pointerdown', handlePointerDown);
  container.addEventListener('pointermove', handlePointerMove);
  container.addEventListener('pointerup', handlePointerUp);
  container.addEventListener('pointercancel', handlePointerUp);
  container.addEventListener('pointerleave', handlePointerLeave);

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const nextW = Math.max(120, Math.round(entry.contentRect.width));
      const nextH = Math.max(64, Math.round(entry.contentRect.height));
      if (nextW !== width || nextH !== height) {
        width = nextW;
        height = nextH;
        render();
      }
    }
  });
  resizeObserver.observe(container);

  function update(state) {
    latestState = state;
    render();
  }

  function destroy() {
    resizeObserver.disconnect();
    container.removeEventListener('pointerdown', handlePointerDown);
    container.removeEventListener('pointermove', handlePointerMove);
    container.removeEventListener('pointerup', handlePointerUp);
    container.removeEventListener('pointercancel', handlePointerUp);
    container.removeEventListener('pointerleave', handlePointerLeave);
  }

  return { update, destroy };
}
