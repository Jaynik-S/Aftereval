import { Chess } from 'chess.js';
import { startReview } from './session.js';
import {
  computeMaterial,
  createBoard,
  createLabelBadge,
  formatEval,
  LABEL_META,
  parseUci,
} from './board.js';
import { createEvalGraph } from './graph.js';

const RESULT_LABELS = {
  '1-0': '1-0',
  '0-1': '0-1',
  '1/2-1/2': '½-½',
  '½-½': '½-½',
};

const sanCache = new Map();

function uciToSan(fen, uci) {
  const parsed = parseUci(uci);
  if (!fen || !parsed) return null;
  const key = `${fen}|${parsed.from}${parsed.to}${parsed.promotion || ''}`;
  if (sanCache.has(key)) return sanCache.get(key);

  let san = null;
  try {
    const chess = new Chess(fen);
    const move = chess.move(
      parsed.promotion
        ? { from: parsed.from, to: parsed.to, promotion: parsed.promotion }
        : { from: parsed.from, to: parsed.to }
    );
    san = move ? move.san : null;
  } catch {
    san = null;
  }
  sanCache.set(key, san);
  return san;
}

function normalizeResult(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return RESULT_LABELS[trimmed] || null;
}

function formatMoveLabel(move, moveIndex) {
  const moveNum = Math.floor(moveIndex / 2) + 1;
  const color = move?.color === 'b' ? 'b' : move?.color === 'w' ? 'w' : moveIndex % 2 === 0 ? 'w' : 'b';
  const san = move?.san || '—';
  return `${moveNum}${color === 'b' ? '...' : '.'} ${san}`;
}

function renderCapturedPieces(container, groups) {
  container.textContent = '';
  for (const group of groups) {
    const wrap = document.createElement('span');
    wrap.className = 'captured-group';
    for (let i = 0; i < group.count; i++) {
      const img = document.createElement('img');
      img.className = 'captured-piece';
      img.src = `pieces/${group.code}.svg`;
      img.alt = '';
      img.draggable = false;
      wrap.appendChild(img);
    }
    container.appendChild(wrap);
  }
}

function createController() {
  const els = {
    loadingView: document.getElementById('loading-view'),
    errorView: document.getElementById('error-view'),
    errorMessage: document.getElementById('error-message'),
    app: document.getElementById('app'),

    playerTop: document.getElementById('player-top'),
    playerBottom: document.getElementById('player-bottom'),
    boardStage: document.getElementById('board-stage'),
    boardContainer: document.getElementById('board-container'),
    evalBar: document.getElementById('eval-bar'),
    evalFill: document.getElementById('eval-fill'),
    evalLabel: document.getElementById('eval-label'),

    resultBadge: document.getElementById('result-badge'),
    statusBadge: document.getElementById('status-badge'),
    statusText: document.getElementById('status-text'),
    progressTrack: document.getElementById('progress-track'),
    progressFill: document.getElementById('progress-fill'),
    inlineError: document.getElementById('inline-error'),
    inlineErrorText: document.getElementById('inline-error-text'),

    graphContainer: document.getElementById('graph-container'),
    moveCardBadge: document.getElementById('move-card-badge'),
    moveCardTitle: document.getElementById('move-card-title'),
    moveCardEval: document.getElementById('move-card-eval'),
    moveCardDetail: document.getElementById('move-card-detail'),

    movesCount: document.getElementById('moves-count'),
    moveList: document.getElementById('move-list'),

    btnFirst: document.getElementById('btn-first'),
    btnPrev: document.getElementById('btn-prev'),
    btnNext: document.getElementById('btn-next'),
    btnLast: document.getElementById('btn-last'),
    btnFlip: document.getElementById('btn-flip'),
  };

  const board = createBoard(els.boardContainer);
  const graph = createEvalGraph(els.graphContainer, {
    onSelectPly: (targetPly) => goToPly(targetPly),
  });

  const state = {
    initialized: false,
    game: null,
    scores: [],
    labels: [],
    cached: false,
    finished: false,
    failed: false,
    ply: 0,
    orientation: 'w',
    playerView: null,
    lastActiveBtn: null,
    moveButtons: [],
    moveBadgeKeys: [],
    updateRaf: 0,
    boardResizeObserver: null,
  };

  function getMaxPly() {
    if (!state.game) return 0;
    const movesLen = Array.isArray(state.game.moves) ? state.game.moves.length : 0;
    const fensLen = Array.isArray(state.game.fens) ? state.game.fens.length : 1;
    return Math.max(0, Math.min(movesLen, Math.max(0, fensLen - 1)));
  }

  function updateBoardSize() {
    if (!state.initialized) return;
    const isNarrow = window.innerWidth <= 920;
    const evalReserve = window.innerWidth <= 480 ? 24 : isNarrow ? 28 : 34;

    let size;
    if (isNarrow) {
      const horizAvail = Math.max(200, els.boardStage.clientWidth - evalReserve);
      size = Math.min(horizAvail, 600);
    } else {
      const rect = els.boardStage.getBoundingClientRect();
      const availW = Math.max(240, rect.width - evalReserve);
      const availH = Math.max(240, rect.height);
      size = Math.floor(Math.min(availW, availH));
    }

    document.documentElement.style.setProperty('--board-size', `${size}px`);
  }

  function showFatalError(err) {
    const msg = err?.message || String(err || 'Something went wrong while loading this game.');
    els.loadingView.hidden = true;
    els.app.hidden = true;
    els.errorMessage.textContent = msg;
    els.errorView.hidden = false;
  }

  function showInlineError(err) {
    const msg = err?.message || String(err || 'Analysis interrupted.');
    els.inlineErrorText.textContent = msg;
    els.inlineError.hidden = false;
  }

  function buildMoveList(game) {
    els.moveList.textContent = '';
    state.moveButtons = [];
    state.moveBadgeKeys = [];
    state.lastActiveBtn = null;

    const moves = Array.isArray(game.moves) ? game.moves : [];
    const totalMoves = Math.ceil(moves.length / 2);
    els.movesCount.textContent = `${totalMoves} ${totalMoves === 1 ? 'move' : 'moves'}`;

    if (moves.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'move-list-empty';
      empty.textContent = 'No moves in this game.';
      els.moveList.appendChild(empty);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < moves.length; i += 2) {
      const row = document.createElement('div');
      row.className = 'move-row';
      row.setAttribute('role', 'listitem');

      const num = document.createElement('span');
      num.className = 'move-num';
      num.textContent = `${Math.floor(i / 2) + 1}.`;
      row.appendChild(num);

      for (let offset = 0; offset < 2; offset++) {
        const idx = i + offset;
        if (idx >= moves.length) {
          const spacer = document.createElement('span');
          row.appendChild(spacer);
          continue;
        }
        const move = moves[idx];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'move-btn';
        btn.dataset.ply = String(idx + 1);

        const sanSpan = document.createElement('span');
        sanSpan.className = 'move-san';
        sanSpan.textContent = move?.san || '—';

        const badgeSlot = document.createElement('span');
        badgeSlot.className = 'move-badge-slot';

        btn.appendChild(sanSpan);
        btn.appendChild(badgeSlot);
        btn.addEventListener('click', () => goToPly(idx + 1));

        row.appendChild(btn);
        state.moveButtons[idx] = { btn, badgeSlot };
        state.moveBadgeKeys[idx] = '';
      }

      fragment.appendChild(row);
    }

    const resultDisplay = normalizeResult(game.result);
    if (resultDisplay) {
      const resRow = document.createElement('div');
      resRow.className = 'move-result-row';
      resRow.textContent = resultDisplay;
      fragment.appendChild(resRow);
    }

    els.moveList.appendChild(fragment);
  }

  function renderPlayerStrip(el, color, player, capturedGroups, advantage) {
    const chip = el.querySelector('.player-color-chip');
    chip.className = `player-color-chip player-color-chip--${color}`;

    const nameEl = el.querySelector('.player-name');
    const fallbackName = color === 'w' ? 'White' : 'Black';
    nameEl.textContent = player?.name?.trim() || fallbackName;

    const ratingEl = el.querySelector('.player-rating');
    const rating = player?.rating;
    if (rating !== null && rating !== undefined && String(rating).trim() !== '') {
      ratingEl.textContent = `(${rating})`;
      ratingEl.hidden = false;
    } else {
      ratingEl.textContent = '';
      ratingEl.hidden = true;
    }

    const capturedEl = el.querySelector('.captured-pieces');
    renderCapturedPieces(capturedEl, capturedGroups);

    const diffEl = el.querySelector('.material-diff');
    diffEl.textContent = advantage > 0 ? `+${advantage}` : '';
  }

  function renderStatus() {
    const totalPositions = Array.isArray(state.game?.fens) ? state.game.fens.length : 0;
    const totalMoves = Array.isArray(state.game?.moves) ? state.game.moves.length : 0;

    let scoredCount = 0;
    for (let i = 0; i < totalPositions; i++) {
      if (state.scores[i] && typeof state.scores[i] === 'object') scoredCount += 1;
    }

    let labeledCount = 0;
    for (let i = 0; i < totalMoves; i++) {
      if (state.labels[i] && LABEL_META[state.labels[i]]) labeledCount += 1;
    }

    const scoresDone = totalPositions === 0 || scoredCount >= totalPositions;
    const labelsDone = totalMoves === 0 || labeledCount >= totalMoves;
    const allDone = scoresDone && labelsDone;

    const pct = totalPositions > 0 ? Math.round((scoredCount / totalPositions) * 100) : 100;
    els.progressFill.style.width = `${allDone ? 100 : pct}%`;
    els.progressTrack.setAttribute('aria-valuenow', String(allDone ? 100 : pct));

    if (state.cached && allDone) {
      els.statusBadge.className = 'pill pill--cached';
      els.statusText.textContent = 'Cached';
      els.progressTrack.hidden = true;
    } else if (allDone) {
      els.statusBadge.className = 'pill pill--done';
      els.statusText.textContent = 'Complete';
      els.progressTrack.hidden = true;
    } else if (state.failed) {
      els.statusBadge.className = 'pill pill--cached';
      els.statusText.textContent = `Partial (${scoredCount}/${totalPositions})`;
      els.progressTrack.hidden = true;
    } else if (state.finished) {
      els.statusBadge.className = 'pill pill--done';
      els.statusText.textContent = `${scoredCount} / ${totalPositions}`;
      els.progressTrack.hidden = true;
    } else {
      els.statusBadge.className = 'pill pill--analyzing';
      els.statusText.textContent =
        scoresDone && !labelsDone ? 'Classifying…' : `${scoredCount} / ${totalPositions}`;
      els.progressTrack.hidden = false;
    }

    const resultDisplay = normalizeResult(state.game?.result);
    if (resultDisplay) {
      els.resultBadge.textContent = resultDisplay;
      els.resultBadge.hidden = false;
    } else {
      els.resultBadge.hidden = true;
    }
  }

  function renderEvalBar(score) {
    const info = formatEval(score, state.game?.result);
    const flipped = state.orientation === 'b';

    els.evalBar.classList.toggle('eval-bar--flipped', flipped);
    els.evalFill.style.height = `${info.whitePct}%`;
    els.evalBar.setAttribute('aria-valuenow', String(Math.round(info.whitePct)));

    els.evalLabel.textContent = info.barText;
    if (!info.barText) {
      els.evalLabel.className = 'eval-label';
      return;
    }

    // Place eval label inside the winning side's edge
    const whiteWinning = info.whitePct >= 50;
    const atTop = flipped ? whiteWinning : !whiteWinning;
    els.evalLabel.className = `eval-label ${
      atTop ? 'eval-label--top' : 'eval-label--bottom'
    } ${whiteWinning ? 'eval-label--on-white' : 'eval-label--on-black'}`;
  }

  function renderMoveCard() {
    const ply = state.ply;
    const game = state.game;
    const scoreAtPly = state.scores[ply] ?? null;
    const evalInfo = formatEval(scoreAtPly, game?.result);

    els.moveCardEval.textContent = evalInfo.text;
    els.moveCardEval.className = 'move-card-eval';
    if (evalInfo.side === 'w') els.moveCardEval.classList.add('move-card-eval--white');
    if (evalInfo.side === 'b') els.moveCardEval.classList.add('move-card-eval--black');

    els.moveCardBadge.textContent = '';
    els.moveCardBadge.className = 'move-card-badge';
    els.moveCardDetail.textContent = '';

    if (ply === 0) {
      els.moveCardTitle.textContent = 'Starting position';
      els.moveCardBadge.textContent = '•';

      const bestUci = scoreAtPly?.best || null;
      if (bestUci) {
        const bestSan = uciToSan(game.fens?.[0], bestUci) || bestUci;
        const prefix = document.createTextNode('Best move: ');
        const strong = document.createElement('span');
        strong.className = 'move-card-best';
        strong.textContent = bestSan;
        els.moveCardDetail.appendChild(prefix);
        els.moveCardDetail.appendChild(strong);
      } else {
        const pending = document.createElement('span');
        pending.className = 'move-card-pending';
        pending.textContent = scoreAtPly ? 'No engine line available' : 'Analyzing opening…';
        els.moveCardDetail.appendChild(pending);
      }
      return;
    }

    const moveIdx = ply - 1;
    const move = game.moves?.[moveIdx];
    const label = state.labels[moveIdx] || null;
    const meta = LABEL_META[label] || null;
    const prevFen = game.fens?.[moveIdx] || null;
    const prevScore = state.scores[moveIdx] ?? null;
    const bestUci = prevScore?.best || null;

    if (meta) {
      const icon = createLabelBadge(label, 34);
      if (icon) {
        els.moveCardBadge.appendChild(icon);
        els.moveCardBadge.classList.add('move-card-badge--filled');
      }
      els.moveCardTitle.textContent = `${formatMoveLabel(move, moveIdx)} · ${label}`;
    } else {
      els.moveCardBadge.textContent = '…';
      els.moveCardTitle.textContent = formatMoveLabel(move, moveIdx);
    }

    if (bestUci) {
      const parsedBest = parseUci(bestUci);
      const playedUci = move
        ? `${move.from}${move.to}${move.promotion ? move.promotion.toLowerCase() : ''}`.toLowerCase()
        : '';
      const bestFullUci = parsedBest
        ? `${parsedBest.from}${parsedBest.to}${parsedBest.promotion || ''}`
        : '';
      const isSameMove = Boolean(playedUci && bestFullUci && playedUci === bestFullUci);
      const bestSan = isSameMove
        ? move?.san || bestUci
        : uciToSan(prevFen, bestUci) || bestUci;

      if (isSameMove) {
        const bestNote = document.createElement('span');
        bestNote.className = 'move-card-best';
        bestNote.textContent = `Best move played (${bestSan})`;
        els.moveCardDetail.appendChild(bestNote);
      } else {
        els.moveCardDetail.appendChild(document.createTextNode('Best move: '));
        const strong = document.createElement('span');
        strong.className = 'move-card-best';
        strong.textContent = bestSan;
        els.moveCardDetail.appendChild(strong);
      }
    } else {
      const pending = document.createElement('span');
      pending.className = 'move-card-pending';
      pending.textContent = prevScore ? 'No engine suggestion' : 'Analyzing position…';
      els.moveCardDetail.appendChild(pending);
    }
  }

  function syncMoveList(shouldScroll = false) {
    const moves = state.game?.moves || [];
    for (let i = 0; i < moves.length; i++) {
      const entry = state.moveButtons[i];
      if (!entry) continue;
      const label = state.labels[i] || '';
      if (label !== state.moveBadgeKeys[i]) {
        state.moveBadgeKeys[i] = label;
        entry.badgeSlot.textContent = '';
        const badge = createLabelBadge(label, 18);
        if (badge) {
          entry.badgeSlot.appendChild(badge);
        }
      }
    }

    const activeIdx = state.ply - 1;
    const nextActiveBtn = activeIdx >= 0 ? state.moveButtons[activeIdx]?.btn || null : null;

    if (state.lastActiveBtn !== nextActiveBtn) {
      if (state.lastActiveBtn) {
        state.lastActiveBtn.classList.remove('move-btn--active');
        state.lastActiveBtn.removeAttribute('aria-current');
      }
      if (nextActiveBtn) {
        nextActiveBtn.classList.add('move-btn--active');
        nextActiveBtn.setAttribute('aria-current', 'step');
      }
      state.lastActiveBtn = nextActiveBtn;
    }

    if (shouldScroll) {
      const container = els.moveList;
      if (state.ply === 0) {
        container.scrollTop = 0;
      } else if (nextActiveBtn) {
        const containerRect = container.getBoundingClientRect();
        const btnRect = nextActiveBtn.getBoundingClientRect();
        const padding = 10;
        if (btnRect.top < containerRect.top + padding) {
          container.scrollTop += btnRect.top - containerRect.top - padding;
        } else if (btnRect.bottom > containerRect.bottom - padding) {
          container.scrollTop += btnRect.bottom - containerRect.bottom + padding;
        }
      }
    }
  }

  function renderNavButtons() {
    const max = getMaxPly();
    els.btnFirst.disabled = state.ply <= 0;
    els.btnPrev.disabled = state.ply <= 0;
    els.btnNext.disabled = state.ply >= max;
    els.btnLast.disabled = state.ply >= max;
  }

  function renderAll({ scrollMoves = false } = {}) {
    if (!state.initialized || !state.game) return;

    const max = getMaxPly();
    if (state.ply > max) state.ply = max;
    if (state.ply < 0) state.ply = 0;

    const ply = state.ply;
    const fen = state.game.fens?.[ply] || state.game.fens?.[0] || '';
    const lastMove = ply > 0 ? state.game.moves?.[ply - 1] || null : null;
    const label = ply > 0 ? state.labels[ply - 1] || null : null;
    const bestScoreIdx = ply > 0 ? ply - 1 : 0;
    const bestMove = state.scores[bestScoreIdx]?.best || null;

    board.update({
      fen,
      orientation: state.orientation,
      lastMove,
      label,
      bestMove,
    });

    const view = state.orientation + ply;
    if (state.playerView !== view) {
      state.playerView = view;
      const mat = computeMaterial(state.game.moves, ply);
      const whiteBottom = state.orientation === 'w';
      renderPlayerStrip(whiteBottom ? els.playerBottom : els.playerTop,
        'w', state.game.white, mat.capturedByWhite, mat.whiteAdvantage);
      renderPlayerStrip(whiteBottom ? els.playerTop : els.playerBottom,
        'b', state.game.black, mat.capturedByBlack, mat.blackAdvantage);
    }

    renderEvalBar(state.scores[ply] ?? null);
    renderStatus();
    renderMoveCard();
    syncMoveList(scrollMoves);
    renderNavButtons();

    graph.update({
      scores: state.scores,
      labels: state.labels,
      moves: state.game.moves,
      result: state.game.result,
      activePly: ply,
    });
  }

  function goToPly(targetPly) {
    if (!state.initialized) return;
    const max = getMaxPly();
    const clamped = Math.max(0, Math.min(max, targetPly));
    if (clamped === state.ply) return;
    state.ply = clamped;
    renderAll({ scrollMoves: true });
  }

  function flipBoard() {
    if (!state.initialized) return;
    state.orientation = state.orientation === 'w' ? 'b' : 'w';
    renderAll({ scrollMoves: false });
  }

  function onUpdate(payload) {
    if (!payload || !payload.game) return;
    const firstLoad = !state.initialized;

    state.game = payload.game;
    state.scores = Array.isArray(payload.scores) ? payload.scores : [];
    state.labels = Array.isArray(payload.labels) ? payload.labels : [];
    state.cached = Boolean(payload.cached);

    if (firstLoad) {
      state.initialized = true;
      state.orientation = payload.game.orientation === 'b' ? 'b' : 'w';
      state.ply = 0;

      buildMoveList(payload.game);
      els.loadingView.hidden = true;
      els.errorView.hidden = true;
      els.app.hidden = false;

      if (!state.boardResizeObserver) {
        state.boardResizeObserver = new ResizeObserver(updateBoardSize);
        state.boardResizeObserver.observe(els.boardStage);
        window.addEventListener('resize', updateBoardSize);
      }
      updateBoardSize();
      renderAll({ scrollMoves: false });
      return;
    }

    if (!state.updateRaf) {
      state.updateRaf = requestAnimationFrame(() => {
        state.updateRaf = 0;
        renderAll({ scrollMoves: false });
      });
    }
  }

  // Bind controls
  els.btnFirst.addEventListener('click', () => goToPly(0));
  els.btnPrev.addEventListener('click', () => goToPly(state.ply - 1));
  els.btnNext.addEventListener('click', () => goToPly(state.ply + 1));
  els.btnLast.addEventListener('click', () => goToPly(getMaxPly()));
  els.btnFlip.addEventListener('click', flipBoard);

  document.addEventListener('keydown', (e) => {
    if (!state.initialized) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
      return;
    }

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        goToPly(state.ply - 1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        goToPly(state.ply + 1);
        break;
      case 'ArrowUp':
      case 'Home':
        e.preventDefault();
        goToPly(0);
        break;
      case 'ArrowDown':
      case 'End':
        e.preventDefault();
        goToPly(getMaxPly());
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        flipBoard();
        break;
      default:
        break;
    }
  });

  async function init() {
    try {
      await startReview(onUpdate);
      state.finished = true;
      // Ensure any final coalesced frame renders and update terminal status
      if (state.updateRaf) {
        cancelAnimationFrame(state.updateRaf);
        state.updateRaf = 0;
      }
      if (!state.initialized) {
        showFatalError(new Error('No game data was returned for this review.'));
      } else {
        renderAll({ scrollMoves: false });
      }
    } catch (err) {
      state.failed = true;
      if (state.updateRaf) {
        cancelAnimationFrame(state.updateRaf);
        state.updateRaf = 0;
      }
      if (state.initialized) {
        showInlineError(err);
        renderStatus();
      } else {
        showFatalError(err);
      }
    }
  }

  return { init };
}

createController().init();
