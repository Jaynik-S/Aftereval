import { Chess } from 'chess.js';
import { startReview } from './session.js';
import { playerOrientation } from './game.js';
import { storedCandidates } from './top-moves.js';
import { createEngine } from './uci.js';
import {
  computeMaterial,
  createBoard,
  createLabelBadge,
  formatEval,
  LABEL_META,
  parseUci,
} from './board.js';
import { createEvalGraph } from './graph.js';
import { createVariationStore } from './variation.js';
import { createVariationScheduler } from './variation-engine.js';
import { initTheme } from './theme.js';
import {
  CLASSIFICATION_ORDER,
  PHASES,
  computeGameStats,
  formatAccuracy,
  formatRating,
} from './stats.js';
import {
  createLinePlayer,
  getContinuationActions,
} from './continuation.js';

const PHASE_LABELS = {
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
};

const AUTO_SWITCH_DELAY_MS = 2500;
const AUTO_SWITCH_TRANSITION_MS = 220;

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
    themeSelect: /** @type {HTMLSelectElement | null} */ (document.getElementById('theme-select')),
    progressTrack: document.getElementById('progress-track'),
    progressFill: document.getElementById('progress-fill'),
    inlineError: document.getElementById('inline-error'),
    inlineErrorText: document.getElementById('inline-error-text'),

    graphContainer: document.getElementById('graph-container'),
    tabMoves: /** @type {HTMLButtonElement | null} */ (document.getElementById('tab-moves')),
    tabSummary: /** @type {HTMLButtonElement | null} */ (document.getElementById('tab-summary')),
    panelMoves: document.getElementById('panel-moves'),
    panelSummary: document.getElementById('panel-summary'),
    topMoves: document.getElementById('top-moves'),
    summaryStrip: /** @type {HTMLButtonElement | null} */ (document.getElementById('summary-strip')),
    stripAccW: document.getElementById('strip-acc-w'),
    stripAccB: document.getElementById('strip-acc-b'),
    stripEloW: document.getElementById('strip-elo-w'),
    stripEloB: document.getElementById('strip-elo-b'),
    reviewSummary: document.getElementById('review-summary'),

    moveCard: document.getElementById('move-card'),
    moveCardBadge: document.getElementById('move-card-badge'),
    moveCardTitle: document.getElementById('move-card-title'),
    moveCardEval: document.getElementById('move-card-eval'),
    moveCardDetail: document.getElementById('move-card-detail'),
    moveCardActions: document.getElementById('move-card-actions'),

    variationPanel: document.getElementById('variation-panel'),
    variationStatus: document.getElementById('variation-status'),
    variationSiblings: document.getElementById('variation-siblings'),
    variationSibCount: document.getElementById('variation-sib-count'),
    variationLines: document.getElementById('variation-lines'),
    btnVarPrevSib: /** @type {HTMLButtonElement} */ (document.getElementById('btn-var-prev-sib')),
    btnVarNextSib: /** @type {HTMLButtonElement} */ (document.getElementById('btn-var-next-sib')),
    btnReturnMainline: /** @type {HTMLButtonElement} */ (document.getElementById('btn-return-mainline')),

    movesCount: document.getElementById('moves-count'),
    moveList: document.getElementById('move-list'),

    btnFirst: /** @type {HTMLButtonElement} */ (document.getElementById('btn-first')),
    btnPrev: /** @type {HTMLButtonElement} */ (document.getElementById('btn-prev')),
    btnNext: /** @type {HTMLButtonElement} */ (document.getElementById('btn-next')),
    btnLast: /** @type {HTMLButtonElement} */ (document.getElementById('btn-last')),
    btnFlip: /** @type {HTMLButtonElement} */ (document.getElementById('btn-flip')),
  };

  const themeController = initTheme(els.themeSelect);
  const variationScheduler = createVariationScheduler({
    createEngine: () => createEngine({ multiPV: 3 }),
  });
  let searchTimer = 0;

  const board = createBoard(els.boardContainer, {
    onMove: (move) => handleBoardMove(move),
  });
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
    lastAnchorBtn: null,
    moveButtons: [],
    moveBadgeKeys: [],
    updateRaf: 0,
    boardResizeObserver: null,
    variationStore: null,
    resumeNode: null,
    positionEval: { pos: null, score: null, error: null },
    activeTab: 'summary',
    autoSwitchDone: false,
    autoSwitchTimer: 0,
    autoSwitchAnimTimer: 0,
    statsVersion: 0,
    renderedStatsKey: '',
    stats: null,
    summaryEls: null,
    expandedLabels: new Set(),
    summaryChipByPly: new Map(),
    lastActiveSummaryChip: null,
    actionsKey: '',
  };

  function createActionSvg(kind) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 12 12');
    svg.setAttribute('class', 'show-btn-icon');
    svg.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    if (kind === 'play') {
      path.setAttribute('d', 'M3 2.2L10 6L3 9.8Z');
      path.setAttribute('fill', 'currentColor');
    } else if (kind === 'pause') {
      path.setAttribute('d', 'M3 2.2h2.2v7.6H3zM6.8 2.2H9v7.6H6.8z');
      path.setAttribute('fill', 'currentColor');
    } else if (kind === 'stop') {
      path.setAttribute('d', 'M2.8 2.8h6.4v6.4H2.8z');
      path.setAttribute('fill', 'currentColor');
    } else if (kind === 'replay') {
      path.setAttribute('d', 'M9.6 6A3.6 3.6 0 1 1 8.5 3.4M9.6 1.8v2.4H7.2');
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.4');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
    }
    svg.appendChild(path);
    return svg;
  }

  const linePlayer = createLinePlayer({
    playStep: ({ anchorPly, uci, isFirst }) => {
      if (!state.initialized || !state.variationStore) return { ok: false };
      const parsed = parseUci(uci);
      if (!parsed) return { ok: false };
      if (isFirst) {
        state.variationStore.returnToMainline(anchorPly);
        state.resumeNode = null;
        state.ply = anchorPly;
      }
      const res = state.variationStore.playMove(anchorPly, parsed, { forceBranch: true });
      if (!res.ok) return { ok: false };
      state.resumeNode = null;
      if (state.activeTab !== 'moves') {
        setActiveTab('moves');
      }
      renderAll({ scrollMoves: false });
      return { ok: true, terminal: Boolean(res.node?.terminal) };
    },
    onStateChange: () => {
      if (!state.initialized || !state.variationStore) return;
      renderMoveCardActions(state.variationStore.getCurrentPosition(state.ply));
    },
  });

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
    } else if (allDone && state.finished) {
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
        allDone ? 'Saving…' : `${scoredCount} / ${totalPositions}`;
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

  function renderEvalBar(score, resultOverride = null) {
    const info = formatEval(score, resultOverride ?? state.game?.result);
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

  function renderVariationMoveCard(pos) {
    const node = pos.activeNode;
    const terminal = pos.terminal;
    const evalScore = terminal
      ? terminal.score
      : state.positionEval.pos === pos
        ? state.positionEval.score
        : null;
    const evalInfo = formatEval(evalScore, terminal?.result || null);

    els.moveCard.classList.add('move-card--exploring');
    els.moveCardEval.textContent =
      terminal && terminal.kind !== 'checkmate' ? '½-½' : evalInfo.text;
    els.moveCardEval.className = 'move-card-eval';
    if (evalInfo.side === 'w') els.moveCardEval.classList.add('move-card-eval--white');
    if (evalInfo.side === 'b') els.moveCardEval.classList.add('move-card-eval--black');

    els.moveCardBadge.textContent = 'V';
    els.moveCardBadge.className = 'move-card-badge move-card-badge--exploring';
    els.moveCardTitle.textContent = `${formatMoveLabel(node.move, node.ply - 1)} · Variation`;
    els.moveCardDetail.textContent = '';

    if (terminal) {
      const done = document.createElement('span');
      done.className = 'move-card-pending';
      done.textContent = terminal.label;
      els.moveCardDetail.appendChild(done);
      return;
    }

    const activeError =
      state.positionEval.pos === pos ? state.positionEval.error : null;
    if (activeError) {
      const errSpan = document.createElement('span');
      errSpan.className = 'move-card-pending';
      errSpan.textContent = 'Engine unavailable for this line.';
      els.moveCardDetail.appendChild(errSpan);
      return;
    }

    const bestUci = evalScore?.best || null;
    if (bestUci) {
      const bestSan = uciToSan(pos.fen, bestUci) || bestUci;
      els.moveCardDetail.appendChild(document.createTextNode('Best move: '));
      const strong = document.createElement('span');
      strong.className = 'move-card-best';
      strong.textContent = bestSan;
      els.moveCardDetail.appendChild(strong);
    } else if (evalScore) {
      const none = document.createElement('span');
      none.className = 'move-card-pending';
      none.textContent = 'No engine suggestion';
      els.moveCardDetail.appendChild(none);
    } else {
      const pending = document.createElement('span');
      pending.className = 'move-card-pending';
      pending.textContent = 'Analyzing position…';
      els.moveCardDetail.appendChild(pending);
    }
  }

  function renderMoveCard(pos = null) {
    if (pos?.isExploring) {
      renderVariationMoveCard(pos);
      return;
    }

    els.moveCard.classList.remove('move-card--exploring');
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

  function renderMoveCardActions(pos = null) {
    const container = els.moveCardActions;
    if (!container || !state.game) return;

    if (pos?.isExploring) {
      const pb = linePlayer.getState();
      if (pb.status === 'idle') {
        if (state.actionsKey !== 'hidden') {
          state.actionsKey = 'hidden';
          container.hidden = true;
          container.textContent = '';
        }
        return;
      }

      const key = `pb:${pb.status}:${pb.titleLabel}:${pb.currentStep}/${pb.totalSteps}:${pb.waitingForExtension ? 1 : 0}`;
      if (key === state.actionsKey) return;
      state.actionsKey = key;

      container.textContent = '';
      container.hidden = false;

      const statusWrap = document.createElement('span');
      statusWrap.className = 'playback-status';
      const dot = document.createElement('span');
      dot.className = `playback-dot${
        pb.status === 'playing'
          ? ' playback-dot--playing'
          : pb.status === 'ended'
            ? ' playback-dot--ended'
            : ''
      }`;
      dot.setAttribute('aria-hidden', 'true');
      const statusText = document.createElement('span');
      if (pb.waitingForExtension) {
        statusText.textContent = `${pb.titleLabel} · Loading…`;
      } else if (pb.status === 'paused') {
        statusText.textContent = `Paused · ${pb.currentStep}/${pb.totalSteps}`;
      } else if (pb.status === 'ended') {
        statusText.textContent = `${pb.titleLabel} · Done (${pb.totalSteps})`;
      } else {
        statusText.textContent = `${pb.titleLabel} · ${pb.currentStep}/${pb.totalSteps}`;
      }
      statusWrap.appendChild(dot);
      statusWrap.appendChild(statusText);
      container.appendChild(statusWrap);

      const controls = document.createElement('div');
      controls.className = 'playback-controls';

      const makeBtn = (iconKind, text, onClick, { quiet = false, actionName = '' } = {}) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `playback-btn${quiet ? ' playback-btn--quiet' : ''}`;
        if (actionName) btn.dataset.playbackAction = actionName;
        btn.appendChild(createActionSvg(iconKind));
        const span = document.createElement('span');
        span.textContent = text;
        btn.appendChild(span);
        btn.addEventListener('click', onClick);
        return btn;
      };

      if (pb.status === 'playing') {
        controls.appendChild(makeBtn('pause', 'Pause', () => linePlayer.pause(), { actionName: 'pause' }));
        controls.appendChild(makeBtn('stop', 'Stop', () => linePlayer.stop(), { quiet: true, actionName: 'stop' }));
      } else if (pb.status === 'paused') {
        controls.appendChild(makeBtn('play', 'Resume', () => linePlayer.resume(), { actionName: 'resume' }));
        controls.appendChild(makeBtn('replay', 'Replay', () => linePlayer.replay(), { quiet: true, actionName: 'replay' }));
        controls.appendChild(makeBtn('stop', 'Stop', () => linePlayer.stop(), { quiet: true, actionName: 'stop' }));
      } else if (pb.status === 'ended') {
        controls.appendChild(makeBtn('replay', 'Replay', () => linePlayer.replay(), { actionName: 'replay' }));
        controls.appendChild(makeBtn('stop', 'Dismiss', () => linePlayer.stop(), { quiet: true, actionName: 'stop' }));
      }

      container.appendChild(controls);
      return;
    }

    // Mainline position: compute eligible non-trivial Show actions
    const moveIdx = state.ply - 1;
    const actions = moveIdx >= 0
      ? getContinuationActions(state.game, state.scores, state.labels, moveIdx)
      : [];

    if (actions.length === 0) {
      if (state.actionsKey !== 'hidden') {
        state.actionsKey = 'hidden';
        container.hidden = true;
        container.textContent = '';
      }
      return;
    }

    const key = `ml:${moveIdx}:${state.statsVersion}:${actions.map((a) => `${a.kind}:${a.moves.join(',')}`).join('|')}`;
    if (key === state.actionsKey) return;
    state.actionsKey = key;

    container.textContent = '';
    container.hidden = false;

    const group = document.createElement('div');
    group.className = 'show-actions-group';

    for (const action of actions) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `show-btn show-btn--${action.kind}`;
      btn.dataset.showKind = action.kind;
      btn.dataset.anchorPly = String(action.anchorPly);
      btn.title =
        action.kind === 'best'
          ? 'Auto-play the best continuation from before this move'
          : action.kind === 'punish'
            ? 'Auto-play how the opponent punishes this move'
            : 'Auto-play the tactical continuation';
      btn.appendChild(createActionSvg('play'));
      const span = document.createElement('span');
      span.textContent = action.buttonLabel;
      btn.appendChild(span);
      btn.addEventListener('click', () => {
        cancelAutoSwitch();
        linePlayer.start(action);
      });
      group.appendChild(btn);
    }

    container.appendChild(group);
  }

  function formatAnchorLabel(anchorPly) {
    if (anchorPly <= 0) return 'Start';
    const move = state.game?.moves?.[anchorPly - 1];
    return `After ${formatMoveLabel(move, anchorPly - 1)}`;
  }

  function renderVariationPanel(pos) {
    const store = state.variationStore;
    if (!store || !store.hasVariations()) {
      els.variationPanel.hidden = true;
      els.variationPanel.classList.remove('variation-panel--exploring');
      els.variationLines.textContent = '';
      return;
    }

    els.variationPanel.hidden = false;
    els.variationLines.textContent = '';

    if (pos.isExploring) {
      const node = pos.activeNode;
      els.variationPanel.classList.add('variation-panel--exploring');
      els.variationStatus.className = 'pill pill--exploring';
      els.variationStatus.textContent = 'Exploring';
      els.btnReturnMainline.hidden = false;

      const siblings = store.getSiblings(node.id);
      if (siblings.length > 1) {
        const sibIdx = siblings.findIndex(s => s.id === node.id);
        els.variationSiblings.hidden = false;
        els.variationSibCount.textContent = `${sibIdx + 1}/${siblings.length}`;
        els.btnVarPrevSib.disabled = sibIdx <= 0;
        els.btnVarNextSib.disabled = sibIdx >= siblings.length - 1;
      } else {
        els.variationSiblings.hidden = true;
      }

      const lineRow = document.createElement('div');
      lineRow.className = 'var-row';

      const anchorBtn = document.createElement('button');
      anchorBtn.type = 'button';
      anchorBtn.className = 'var-chip var-chip--anchor';
      anchorBtn.dataset.anchorPly = String(pos.anchorPly);
      anchorBtn.textContent = formatAnchorLabel(pos.anchorPly);
      anchorBtn.addEventListener('click', () => goToPly(pos.anchorPly));
      lineRow.appendChild(anchorBtn);

      const lineNodes = store.getLineNodes(node.id);
      for (const n of lineNodes) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `var-chip${n.id === node.id ? ' var-chip--active' : ''}`;
        chip.dataset.nodeId = n.id;
        if (n.id === node.id) {
          chip.setAttribute('aria-current', 'true');
        }
        chip.textContent = formatMoveLabel(n.move, n.ply - 1);
        if (n.children.length > 1) {
          const ind = document.createElement('span');
          ind.className = 'var-sub-indicator';
          ind.textContent = `+${n.children.length - 1}`;
          chip.appendChild(ind);
        }
        chip.addEventListener('click', () => selectVariationNode(n.id));
        lineRow.appendChild(chip);
      }

      els.variationLines.appendChild(lineRow);
      const current = lineRow.querySelector('[aria-current]');
      if (current) {
        const container = els.variationLines;
        const offset = current.getBoundingClientRect().bottom - container.getBoundingClientRect().bottom;
        if (offset > 0) container.scrollTop += offset;
      }

      // Show sibling alternatives when at a branch point
      if (siblings.length > 1) {
        const altRow = document.createElement('div');
        altRow.className = 'var-row';
        const label = document.createElement('span');
        label.className = 'var-row-label';
        label.textContent = 'Alternatives';
        altRow.appendChild(label);
        for (const sib of siblings) {
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = `var-chip var-chip--sub${sib.id === node.id ? ' var-chip--active' : ''}`;
          chip.dataset.nodeId = sib.id;
          chip.textContent = formatMoveLabel(sib.move, sib.ply - 1);
          chip.addEventListener('click', () => selectVariationNode(sib.id));
          altRow.appendChild(chip);
        }
        els.variationLines.appendChild(altRow);
      }

      // Show nested child continuations when current node branches
      if (node.children.length > 1) {
        const childRow = document.createElement('div');
        childRow.className = 'var-row';
        const label = document.createElement('span');
        label.className = 'var-row-label';
        label.textContent = 'Lines';
        childRow.appendChild(label);
        for (const childId of node.children) {
          const child = store.getNode(childId);
          if (!child) continue;
          const chip = document.createElement('button');
          chip.type = 'button';
          chip.className = 'var-chip var-chip--sub';
          chip.dataset.nodeId = child.id;
          chip.textContent = formatMoveLabel(child.move, child.ply - 1);
          chip.addEventListener('click', () => selectVariationNode(child.id));
          childRow.appendChild(chip);
        }
        els.variationLines.appendChild(childRow);
      }
      return;
    }

    // Mainline mode with saved in-memory variations
    els.variationPanel.classList.remove('variation-panel--exploring');
    els.variationStatus.className = 'pill pill--saved';
    const anchors = store.getAnchors();
    const totalRoots = anchors.reduce((sum, a) => sum + a.roots.length, 0);
    els.variationStatus.textContent = state.resumeNode ? 'Variation start'
      : `${totalRoots} temporary ${totalRoots === 1 ? 'line' : 'lines'}`;
    els.variationSiblings.hidden = true;
    els.btnReturnMainline.hidden = !state.resumeNode;

    const savedRow = document.createElement('div');
    savedRow.className = 'var-row';
    for (const anchor of anchors) {
      for (const root of anchor.roots) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = `var-chip var-chip--sub${root.id === state.resumeNode ? ' var-chip--active' : ''}`;
        chip.dataset.nodeId = root.id;
        chip.dataset.anchorPly = String(anchor.ply);
        chip.textContent = `${formatAnchorLabel(anchor.ply)} → ${formatMoveLabel(root.move, root.ply - 1)}`;
        chip.addEventListener('click', () => selectVariationNode(root.id));
        savedRow.appendChild(chip);
      }
    }
    els.variationLines.appendChild(savedRow);
  }

  function syncMoveList(shouldScroll = false, pos = null) {
    const moves = state.game?.moves || [];
    const store = state.variationStore;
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
          entry.btn.title = label;
          entry.btn.setAttribute('aria-label', formatMoveLabel(moves[i], i) + ', ' + label);
        }
      }
      const hasVar = Boolean(store && store.getRootsAtPly(i + 1).length > 0);
      entry.btn.classList.toggle('move-btn--has-var', hasVar);
    }

    const exploring = Boolean(pos?.isExploring);
    const activeIdx = exploring ? -1 : state.ply - 1;
    const anchorIdx = exploring && pos.anchorPly > 0 ? pos.anchorPly - 1 : -1;
    const nextActiveBtn = activeIdx >= 0 ? state.moveButtons[activeIdx]?.btn || null : null;
    const nextAnchorBtn = anchorIdx >= 0 ? state.moveButtons[anchorIdx]?.btn || null : null;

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

    if (state.lastAnchorBtn !== nextAnchorBtn) {
      if (state.lastAnchorBtn) {
        state.lastAnchorBtn.classList.remove('move-btn--anchor');
      }
      if (nextAnchorBtn) {
        nextAnchorBtn.classList.add('move-btn--anchor');
      }
      state.lastAnchorBtn = nextAnchorBtn;
    }

    if (shouldScroll && !exploring) {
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

  function renderNavButtons(pos = null) {
    if (pos?.isExploring) {
      const hasNext = pos.activeNode.children.length > 0;
      els.btnFirst.disabled = false;
      els.btnPrev.disabled = false;
      els.btnNext.disabled = !hasNext;
      els.btnLast.disabled = !hasNext;
      return;
    }
    const max = getMaxPly();
    els.btnFirst.disabled = state.ply <= 0;
    els.btnPrev.disabled = state.ply <= 0;
    els.btnNext.disabled = !state.resumeNode && state.ply >= max;
    els.btnLast.disabled = !state.resumeNode && state.ply >= max;
  }

  function renderTopMoves(pos, lines, message = '') {
    const root = els.topMoves;
    const count = Math.min(3, pos.legalMoves.length);
    root.style.setProperty('--rows', String(Math.max(1, count)));
    root.textContent = message;
    for (const line of lines) {
      const move = pos.legalMoves.find(m => m.lan === line.best);
      if (!move) continue;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'top-move';
      const info = formatEval(line);
      const score = document.createElement('span');
      score.className = 'move-card-eval';
      if (info.side === 'w') score.classList.add('move-card-eval--white');
      if (info.side === 'b') score.classList.add('move-card-eval--black');
      score.textContent = info.text;
      const label = document.createElement('strong');
      label.textContent = formatMoveLabel(move, pos.ply);
      const pv = document.createElement('span');
      pv.className = 'top-move-pv';
      if (Array.isArray(line.pv) && line.pv[0] === move.lan) {
        const chess = new Chess(move.after);
        const continuation = [];
        for (const uci of line.pv.slice(1, 6)) {
          try {
            continuation.push(chess.move(parseUci(uci)).san);
          } catch {
            break; // A stored continuation may be truncated or invalid.
          }
        }
        pv.textContent = continuation.join(' ');
      }
      row.append(score, label, pv);
      row.addEventListener('click', () => handleBoardMove(move));
      root.appendChild(row);
    }
  }

  function schedulePositionEval(pos) {
    const key = pos.uciPosition;
    if (!pos.isExploring && state.activeTab !== 'moves') {
      if (!state.positionEval.pos) return;
      clearTimeout(searchTimer);
      variationScheduler.cancel();
      state.positionEval = { pos: null, score: null, error: null };
      return;
    }
    // Full-game progress also triggers renders. Never restart a pending search.
    if (state.positionEval.pos === pos) return;
    clearTimeout(searchTimer);
    variationScheduler.cancel();
    state.positionEval = { pos, score: pos.terminal?.score ?? null, error: null };
    if (pos.terminal) {
      renderTopMoves(pos, [], pos.terminal.label);
      return;
    }

    function finish(score, error = null) {
      if (state.positionEval.pos !== pos) return;
      state.positionEval = { pos, score, error };
      renderTopMoves(pos, score?.lines ?? [], error ? 'Engine unavailable' : '');
      if (pos.isExploring && linePlayer.isActive()) {
        const pv = score?.pv ?? (score?.best ? [score.best] : []);
        linePlayer.supplyExtension(pv, { mate: score?.mate ?? null });
      }
    }

    const stored = !pos.isExploring && state.scores[pos.anchorPly];
    const cached = variationScheduler.getCached(key);
    if (cached) return finish(cached);
    const lines = storedCandidates(stored, pos.legalMoves);
    if (lines) return finish({ ...stored, lines });

    renderTopMoves(pos, [], 'Finding top moves…');
    searchTimer = window.setTimeout(() => {
      variationScheduler.request({
        key, position: key, turn: pos.turn, legalCount: pos.legalMoves.length,
        onResult: score => {
          finish(score);
          if (pos.isExploring) renderAll();
        },
        onError: err => {
          finish(null, err?.message || 'Engine error');
          if (pos.isExploring) renderAll();
        },
      });
    }, 90);
  }

  function buildReviewSummary() {
    const root = els.reviewSummary;
    if (!root) return null;
    root.textContent = '';

    // 1. Players Header
    const playersRow = document.createElement('div');
    playersRow.className = 'summary-players';

    const makePlayer = (color) => {
      const wrap = document.createElement('div');
      wrap.className = `summary-player summary-player--${color}`;
      const chip = document.createElement('span');
      chip.className = `player-color-chip player-color-chip--${color}`;
      chip.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'summary-player-name';
      name.textContent = color === 'w' ? 'White' : 'Black';
      if (color === 'w') {
        wrap.appendChild(chip);
        wrap.appendChild(name);
      } else {
        wrap.appendChild(name);
        wrap.appendChild(chip);
      }
      return { wrap, name };
    };

    const playerW = makePlayer('w');
    const playerB = makePlayer('b');
    playersRow.appendChild(playerW.wrap);
    playersRow.appendChild(playerB.wrap);
    root.appendChild(playersRow);

    // 2. Accuracy Card
    const accCard = document.createElement('section');
    accCard.className = 'summary-card';
    accCard.setAttribute('aria-label', 'Accuracy');

    const accRow = document.createElement('div');
    accRow.className = 'summary-metric-row';

    const accPillW = document.createElement('span');
    accPillW.className = 'summary-score-pill summary-score-pill--w';
    accPillW.dataset.metric = 'accuracy-w';
    accPillW.textContent = '—';

    const accLabel = document.createElement('span');
    accLabel.className = 'summary-metric-label';
    accLabel.textContent = 'Accuracy';

    const accPillB = document.createElement('span');
    accPillB.className = 'summary-score-pill summary-score-pill--b';
    accPillB.dataset.metric = 'accuracy-b';
    accPillB.textContent = '—';

    accRow.appendChild(accPillW);
    accRow.appendChild(accLabel);
    accRow.appendChild(accPillB);
    accCard.appendChild(accRow);

    const accBars = document.createElement('div');
    accBars.className = 'summary-acc-bars';
    accBars.setAttribute('aria-hidden', 'true');

    const accTrackW = document.createElement('div');
    accTrackW.className = 'summary-acc-track';
    const accFillW = document.createElement('div');
    accFillW.className = 'summary-acc-fill';
    accTrackW.appendChild(accFillW);

    const accTrackB = document.createElement('div');
    accTrackB.className = 'summary-acc-track';
    const accFillB = document.createElement('div');
    accFillB.className = 'summary-acc-fill summary-acc-fill--b';
    accTrackB.appendChild(accFillB);

    accBars.appendChild(accTrackW);
    accBars.appendChild(accTrackB);
    accCard.appendChild(accBars);
    root.appendChild(accCard);

    // 3. Predicted Rating & Phase Breakdown Card
    const ratingCard = document.createElement('section');
    ratingCard.className = 'summary-card';
    ratingCard.setAttribute('aria-label', 'Estimated game rating');

    const ratingRow = document.createElement('div');
    ratingRow.className = 'summary-metric-row';

    const eloPillW = document.createElement('span');
    eloPillW.className = 'summary-score-pill summary-score-pill--w';
    eloPillW.dataset.metric = 'rating-w';
    eloPillW.textContent = '—';

    const eloLabel = document.createElement('span');
    eloLabel.className = 'summary-metric-label';
    eloLabel.textContent = 'Game Rating';
    const eloSub = document.createElement('span');
    eloSub.className = 'summary-metric-sub';
    eloSub.textContent = 'Estimated';
    eloLabel.appendChild(eloSub);

    const eloPillB = document.createElement('span');
    eloPillB.className = 'summary-score-pill summary-score-pill--b';
    eloPillB.dataset.metric = 'rating-b';
    eloPillB.textContent = '—';

    ratingRow.appendChild(eloPillW);
    ratingRow.appendChild(eloLabel);
    ratingRow.appendChild(eloPillB);
    ratingCard.appendChild(ratingRow);

    const phaseList = document.createElement('div');
    phaseList.className = 'phase-list';
    /** @type {Record<string, any>} */
    const phaseRows = {};

    for (const phase of PHASES) {
      const row = document.createElement('div');
      row.className = 'phase-row';
      row.dataset.phase = phase;

      const cellW = document.createElement('div');
      cellW.className = 'phase-cell phase-cell--w';
      const ratingW = document.createElement('span');
      ratingW.className = 'phase-rating phase-rating--empty';
      ratingW.dataset.metric = `phase-${phase}-w`;
      ratingW.textContent = '—';
      const accW = document.createElement('span');
      accW.className = 'phase-acc';
      accW.hidden = true;
      cellW.appendChild(ratingW);
      cellW.appendChild(accW);

      const name = document.createElement('span');
      name.className = 'phase-name';
      name.textContent = PHASE_LABELS[phase];

      const cellB = document.createElement('div');
      cellB.className = 'phase-cell phase-cell--b';
      const accB = document.createElement('span');
      accB.className = 'phase-acc';
      accB.hidden = true;
      const ratingB = document.createElement('span');
      ratingB.className = 'phase-rating phase-rating--empty';
      ratingB.dataset.metric = `phase-${phase}-b`;
      ratingB.textContent = '—';
      cellB.appendChild(accB);
      cellB.appendChild(ratingB);

      row.appendChild(cellW);
      row.appendChild(name);
      row.appendChild(cellB);
      phaseList.appendChild(row);
      phaseRows[phase] = { row, cellW, ratingW, accW, cellB, ratingB, accB };
    }

    ratingCard.appendChild(phaseList);
    root.appendChild(ratingCard);

    // 4. Move Classification Totals Card
    const countsCard = document.createElement('section');
    countsCard.className = 'summary-card';
    countsCard.setAttribute('aria-label', 'Move classification totals');

    const countsTitle = document.createElement('div');
    countsTitle.className = 'summary-card-title';
    countsTitle.textContent = 'Move Breakdown';
    countsCard.appendChild(countsTitle);

    const table = document.createElement('div');
    table.className = 'cls-table';
    /** @type {Record<string, { item: HTMLElement, row: HTMLButtonElement, w: HTMLElement, b: HTMLElement, drawer: HTMLElement }>} */
    const countCells = {};

    for (const label of CLASSIFICATION_ORDER) {
      const item = document.createElement('div');
      item.className = 'cls-item';
      item.dataset.classification = label;

      const drawerId = `cls-drawer-${label.toLowerCase()}`;
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'cls-row';
      row.dataset.classification = label;
      row.setAttribute('aria-expanded', 'false');
      row.setAttribute('aria-controls', drawerId);
      row.disabled = true;

      const countW = document.createElement('span');
      countW.className = 'cls-count cls-count--w cls-count--zero';
      countW.dataset.side = 'w';
      countW.textContent = '0';

      const center = document.createElement('div');
      center.className = 'cls-label-cell';
      const iconWrap = document.createElement('span');
      iconWrap.className = 'cls-label-icon';
      const badge = createLabelBadge(label, 18);
      if (badge) iconWrap.appendChild(badge);
      const name = document.createElement('span');
      name.className = 'cls-label-name';
      name.textContent = label;
      const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      chevron.setAttribute('viewBox', '0 0 12 12');
      chevron.setAttribute('class', 'cls-chevron');
      chevron.setAttribute('fill', 'none');
      chevron.setAttribute('aria-hidden', 'true');
      const chevPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      chevPath.setAttribute('d', 'M3 4.5L6 7.5L9 4.5');
      chevPath.setAttribute('stroke', 'currentColor');
      chevPath.setAttribute('stroke-width', '1.5');
      chevPath.setAttribute('stroke-linecap', 'round');
      chevPath.setAttribute('stroke-linejoin', 'round');
      chevron.appendChild(chevPath);

      center.appendChild(iconWrap);
      center.appendChild(name);
      center.appendChild(chevron);

      const countB = document.createElement('span');
      countB.className = 'cls-count cls-count--b cls-count--zero';
      countB.dataset.side = 'b';
      countB.textContent = '0';

      row.appendChild(countW);
      row.appendChild(center);
      row.appendChild(countB);
      row.addEventListener('click', () => toggleBreakdownLabel(label));

      const drawer = document.createElement('div');
      drawer.id = drawerId;
      drawer.className = 'cls-drawer';
      drawer.hidden = true;

      item.appendChild(row);
      item.appendChild(drawer);
      table.appendChild(item);
      countCells[label] = { item, row, w: countW, b: countB, drawer };
    }

    countsCard.appendChild(table);
    root.appendChild(countsCard);

    // 5. Analyzing note
    const note = document.createElement('p');
    note.className = 'summary-note';
    note.textContent = 'Updating live as analysis completes…';
    note.hidden = true;
    root.appendChild(note);

    return {
      playerNameW: playerW.name,
      playerNameB: playerB.name,
      accPillW,
      accPillB,
      accFillW,
      accFillB,
      eloPillW,
      eloPillB,
      phaseRows,
      countCells,
      note,
    };
  }

  function cancelAutoSwitch({ markDone = true } = {}) {
    if (state.autoSwitchTimer) {
      clearTimeout(state.autoSwitchTimer);
      state.autoSwitchTimer = 0;
    }
    if (state.autoSwitchAnimTimer) {
      clearTimeout(state.autoSwitchAnimTimer);
      state.autoSwitchAnimTimer = 0;
    }
    els.panelSummary?.classList.remove('dock-panel--leaving');
    if (markDone) {
      state.autoSwitchDone = true;
    }
  }

  function maybeScheduleAutoSwitch() {
    if (state.autoSwitchDone || state.autoSwitchTimer || state.autoSwitchAnimTimer) return;
    if (state.failed || state.activeTab !== 'summary') return;
    const ready = state.finished || (state.cached && Boolean(state.stats?.completed));
    if (!ready) return;

    state.autoSwitchTimer = window.setTimeout(() => {
      state.autoSwitchTimer = 0;
      if (state.autoSwitchDone || state.activeTab !== 'summary') return;

      const prefersReducedMotion =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (prefersReducedMotion || !els.panelSummary) {
        state.autoSwitchDone = true;
        setActiveTab('moves', { animate: false, fromAuto: true });
        return;
      }

      els.panelSummary.classList.add('dock-panel--leaving');
      state.autoSwitchAnimTimer = window.setTimeout(() => {
        state.autoSwitchAnimTimer = 0;
        els.panelSummary?.classList.remove('dock-panel--leaving');
        if (state.autoSwitchDone || state.activeTab !== 'summary') return;
        state.autoSwitchDone = true;
        setActiveTab('moves', { animate: true, fromAuto: true });
      }, AUTO_SWITCH_TRANSITION_MS);
    }, AUTO_SWITCH_DELAY_MS);
  }

  function setActiveTab(nextTab, { focus = false, animate = false, fromAuto = false } = {}) {
    if (!fromAuto) {
      cancelAutoSwitch();
    }
    const tab = nextTab === 'summary' ? 'summary' : 'moves';
    state.activeTab = tab;
    const isMoves = tab === 'moves';

    els.panelSummary?.classList.remove('dock-panel--leaving');
    els.panelMoves?.classList.remove('dock-panel--entering');

    if (els.tabMoves) {
      els.tabMoves.setAttribute('aria-selected', String(isMoves));
      els.tabMoves.tabIndex = isMoves ? 0 : -1;
    }
    if (els.tabSummary) {
      els.tabSummary.setAttribute('aria-selected', String(!isMoves));
      els.tabSummary.tabIndex = isMoves ? -1 : 0;
    }
    if (els.panelMoves) els.panelMoves.hidden = !isMoves;
    if (els.panelSummary) els.panelSummary.hidden = isMoves;

    if (animate && isMoves && els.panelMoves) {
      els.panelMoves.classList.add('dock-panel--entering');
      els.panelMoves.addEventListener(
        'animationend',
        () => els.panelMoves?.classList.remove('dock-panel--entering'),
        { once: true }
      );
    }

    if (focus) {
      (isMoves ? els.tabMoves : els.tabSummary)?.focus();
    }
    if (state.initialized) {
      const pos = state.variationStore.getCurrentPosition(state.ply);
      schedulePositionEval(pos);
      if (isMoves) syncMoveList(true, pos);
    }
  }

  function updateBreakdownExpandUI(label) {
    const cells = state.summaryEls?.countCells?.[label];
    if (!cells) return;
    const isOpen = !cells.row.disabled && state.expandedLabels.has(label);
    cells.item.classList.toggle('cls-item--open', isOpen);
    cells.row.setAttribute('aria-expanded', String(isOpen));
    cells.drawer.hidden = !isOpen;
  }

  function toggleBreakdownLabel(label) {
    const cells = state.summaryEls?.countCells?.[label];
    if (!cells || cells.row.disabled) return;
    cancelAutoSwitch();
    if (state.expandedLabels.has(label)) {
      state.expandedLabels.delete(label);
    } else {
      state.expandedLabels.add(label);
    }
    updateBreakdownExpandUI(label);
  }

  function syncSummaryActivePly(pos = null) {
    const exploring = Boolean(pos?.isExploring);
    const activePly = exploring ? -1 : state.ply;
    const nextChip = activePly > 0 ? state.summaryChipByPly.get(activePly) || null : null;
    if (state.lastActiveSummaryChip === nextChip) return;
    if (state.lastActiveSummaryChip) {
      state.lastActiveSummaryChip.classList.remove('cls-move-chip--active');
      state.lastActiveSummaryChip.setAttribute('aria-pressed', 'false');
    }
    if (nextChip) {
      nextChip.classList.add('cls-move-chip--active');
      nextChip.setAttribute('aria-pressed', 'true');
    }
    state.lastActiveSummaryChip = nextChip;
  }

  function populateBreakdownDrawer(drawer, movesBySide) {
    drawer.textContent = '';
    for (const color of /** @type {const} */ (['w', 'b'])) {
      const list = movesBySide?.[color] || [];
      if (list.length === 0) continue;

      const group = document.createElement('div');
      group.className = 'cls-side-group';
      group.dataset.side = color;

      const chip = document.createElement('span');
      chip.className = `player-color-chip player-color-chip--${color} cls-side-chip`;
      chip.setAttribute('aria-hidden', 'true');
      chip.title = color === 'w' ? 'White moves' : 'Black moves';

      const chipsWrap = document.createElement('div');
      chipsWrap.className = 'cls-move-chips';

      for (const entry of list) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cls-move-chip';
        btn.dataset.ply = String(entry.ply);
        btn.dataset.side = color;
        btn.setAttribute('aria-pressed', 'false');
        btn.textContent = formatMoveLabel(entry, entry.moveIndex);
        btn.addEventListener('click', () => {
          cancelAutoSwitch();
          goToPly(entry.ply);
        });
        chipsWrap.appendChild(btn);
        state.summaryChipByPly.set(entry.ply, btn);
      }

      group.appendChild(chip);
      group.appendChild(chipsWrap);
      drawer.appendChild(group);
    }
  }

  function updateSummaryCountCell(el, count, colorVar) {
    el.textContent = String(count);
    const isZero = count === 0;
    el.classList.toggle('cls-count--zero', isZero);
    el.style.color = isZero ? '' : colorVar;
  }

  function updateSummaryPhaseCell(ratingEl, accEl, cellEl, sideStat, phaseLabel) {
    if (sideStat.moves > 0 && sideStat.rating !== null) {
      ratingEl.textContent = formatRating(sideStat.rating);
      ratingEl.classList.remove('phase-rating--empty');
      if (sideStat.accuracy !== null) {
        accEl.textContent = `${Math.round(sideStat.accuracy)}%`;
        accEl.hidden = false;
      } else {
        accEl.hidden = true;
      }
      const moveWord = sideStat.moves === 1 ? 'move' : 'moves';
      cellEl.title = `${phaseLabel}: ${formatAccuracy(sideStat.accuracy)}% accuracy (${sideStat.moves} ${moveWord})`;
    } else {
      ratingEl.textContent = '—';
      ratingEl.classList.add('phase-rating--empty');
      accEl.hidden = true;
      cellEl.title = `${phaseLabel}: not reached`;
    }
  }

  function renderSummary() {
    if (!state.game) return;
    const key = `${state.statsVersion}:${state.finished ? 1 : 0}:${state.failed ? 1 : 0}`;
    if (key === state.renderedStatsKey && state.stats) return;
    state.renderedStatsKey = key;

    const stats = computeGameStats(state.game, state.scores, state.labels);
    state.stats = stats;

    // Update compact quick-summary strip on the Moves tab
    if (els.stripAccW) els.stripAccW.textContent = formatAccuracy(stats.accuracy.w);
    if (els.stripAccB) els.stripAccB.textContent = formatAccuracy(stats.accuracy.b);
    if (els.stripEloW) {
      const hasW = stats.rating.w !== null;
      els.stripEloW.textContent = hasW ? formatRating(stats.rating.w) : '';
      els.stripEloW.hidden = !hasW;
    }
    if (els.stripEloB) {
      const hasB = stats.rating.b !== null;
      els.stripEloB.textContent = hasB ? formatRating(stats.rating.b) : '';
      els.stripEloB.hidden = !hasB;
    }

    const s = state.summaryEls;
    if (!s) return;

    s.playerNameW.textContent = state.game.white?.name?.trim() || 'White';
    s.playerNameB.textContent = state.game.black?.name?.trim() || 'Black';

    s.accPillW.textContent = formatAccuracy(stats.accuracy.w);
    s.accPillB.textContent = formatAccuracy(stats.accuracy.b);
    s.accFillW.style.width = `${stats.accuracy.w ?? 0}%`;
    s.accFillB.style.width = `${stats.accuracy.b ?? 0}%`;

    s.eloPillW.textContent = formatRating(stats.rating.w);
    s.eloPillB.textContent = formatRating(stats.rating.b);

    for (const phase of PHASES) {
      const pStat = stats.phaseStats[phase];
      const refs = s.phaseRows[phase];
      const label = PHASE_LABELS[phase];
      const reached = pStat.reached && (pStat.w.moves > 0 || pStat.b.moves > 0);
      refs.row.classList.toggle('phase-row--unreached', !reached);
      refs.row.title = reached ? '' : `${label} was not reached in this game`;
      updateSummaryPhaseCell(refs.ratingW, refs.accW, refs.cellW, pStat.w, label);
      updateSummaryPhaseCell(refs.ratingB, refs.accB, refs.cellB, pStat.b, label);
    }

    state.summaryChipByPly.clear();
    state.lastActiveSummaryChip = null;

    for (const label of CLASSIFICATION_ORDER) {
      const cells = s.countCells[label];
      const meta = LABEL_META[label];
      const color = meta?.color || '';
      const countW = stats.counts.w[label] || 0;
      const countB = stats.counts.b[label] || 0;
      const total = countW + countB;
      updateSummaryCountCell(cells.w, countW, color);
      updateSummaryCountCell(cells.b, countB, color);
      cells.row.disabled = total === 0;
      if (total === 0) {
        state.expandedLabels.delete(label);
      }
      populateBreakdownDrawer(cells.drawer, stats.movesByLabel[label]);
      updateBreakdownExpandUI(label);
    }

    syncSummaryActivePly(state.variationStore?.getCurrentPosition(state.ply) || null);
    s.note.hidden = stats.completed || state.finished || state.failed;
    maybeScheduleAutoSwitch();
  }

  function renderAll({ scrollMoves = false } = {}) {
    if (!state.initialized || !state.game) return;

    const max = getMaxPly();
    if (state.ply > max) state.ply = max;
    if (state.ply < 0) state.ply = 0;

    const pos = state.variationStore.getCurrentPosition(state.ply);
    schedulePositionEval(pos);
    const { isExploring, anchorPly, activeNode } = pos;
    const score = isExploring ? state.positionEval.score : state.scores[anchorPly];
    // A review arrow compares a played move. A variation suggests the next move.
    const suggested = isExploring ? score : state.scores[Math.max(0, anchorPly - 1)];
    board.update({
      fen: pos.fen,
      orientation: state.orientation,
      lastMove: pos.lastMove,
      label: isExploring ? null : state.labels[anchorPly - 1],
      bestMove: suggested?.best,
      legalMoves: pos.legalMoves,
      interactive: true,
      exploring: isExploring,
    });

    const view = state.orientation + (activeNode?.id ?? anchorPly) + (state.resumeNode || '');
    if (state.playerView !== view) {
      state.playerView = view;
      const moves = activeNode ? state.variationStore.getNodeMovesList(activeNode.id) : state.game.moves;
      const mat = computeMaterial(moves, pos.ply);
      const whiteBottom = state.orientation === 'w';
      renderPlayerStrip(whiteBottom ? els.playerBottom : els.playerTop,
        'w', state.game.white, mat.capturedByWhite, mat.whiteAdvantage);
      renderPlayerStrip(whiteBottom ? els.playerTop : els.playerBottom,
        'b', state.game.black, mat.capturedByBlack, mat.blackAdvantage);
      renderVariationPanel(pos);
    }

    renderEvalBar(score, pos.terminal?.result);
    renderStatus();
    renderSummary();
    syncSummaryActivePly(pos);
    renderMoveCard(pos);
    renderMoveCardActions(pos);
    syncMoveList(scrollMoves, pos);
    renderNavButtons(pos);
    graph.update({
      scores: state.scores,
      labels: state.labels,
      moves: state.game.moves,
      result: state.game.result,
      activePly: anchorPly,
    });
  }

  function handleBoardMove(move) {
    if (!state.initialized || !state.variationStore) return;
    const res = state.variationStore.playMove(state.ply, move);
    if (!res.ok) return;
    cancelAutoSwitch();
    linePlayer.cancel();
    state.resumeNode = null;
    if (res.kind === 'mainline') {
      state.ply = res.ply;
    } else if (state.activeTab !== 'moves') {
      setActiveTab('moves');
    }
    renderAll({ scrollMoves: res.kind === 'mainline' });
  }

  function selectVariationNode(nodeId) {
    linePlayer.cancel();
    if (!state.variationStore.selectNode(nodeId)) return;
    state.resumeNode = null;
    renderAll();
  }

  function returnToMainline() {
    linePlayer.cancel();
    const { ply } = state.variationStore.returnToMainline(state.ply);
    state.resumeNode = null;
    state.ply = ply;
    renderAll({ scrollMoves: true });
  }

  function stepPrev() {
    cancelAutoSwitch();
    linePlayer.cancel();
    const store = state.variationStore;
    if (!store?.isExploring()) return goToPly(state.ply - 1);
    const res = store.stepBack(state.ply);
    // Keep the line selected at its origin so Right reverses Left, even
    // when the mainline also has a continuation from this position.
    if (!res.isExploring) {
      state.resumeNode = res.resumeNode;
      state.ply = res.ply;
    }
    renderAll({ scrollMoves: !res.isExploring });
  }

  function stepNext() {
    cancelAutoSwitch();
    linePlayer.cancel();
    if (state.resumeNode) return selectVariationNode(state.resumeNode);
    if (!state.variationStore?.isExploring()) return goToPly(state.ply + 1);
    if (!state.variationStore.stepForward().atEnd) renderAll();
  }

  function stepFirst() {
    cancelAutoSwitch();
    linePlayer.cancel();
    if (state.variationStore?.isExploring()) return returnToMainline();
    goToPly(0);
  }

  function stepLast() {
    cancelAutoSwitch();
    linePlayer.cancel();
    if (state.resumeNode) {
      state.variationStore.selectNode(state.resumeNode);
      state.resumeNode = null;
    }
    if (!state.variationStore?.isExploring()) return goToPly(getMaxPly());
    state.variationStore.goToBranchEnd();
    renderAll();
  }

  function stepSibling(delta) {
    if (!state.initialized || !state.variationStore?.isExploring()) return;
    linePlayer.cancel();
    const res = state.variationStore.stepSibling(delta);
    if (res.moved) {
      renderAll({ scrollMoves: false });
    }
  }

  function goToPly(targetPly) {
    if (!state.initialized) return;
    cancelAutoSwitch();
    linePlayer.cancel();
    const wasExploring = state.resumeNode || state.variationStore.isExploring();
    state.resumeNode = null;
    if (wasExploring) state.variationStore.returnToMainline(targetPly);
    const max = getMaxPly();
    const clamped = Math.max(0, Math.min(max, targetPly));
    if (!wasExploring && clamped === state.ply) return;
    state.ply = clamped;
    renderAll({ scrollMoves: true });
  }

  function flipBoard() {
    if (!state.initialized) return;
    state.orientation = state.orientation === 'w' ? 'b' : 'w';
    renderAll({ scrollMoves: false });
  }

  function onUsernameChange(changes, area) {
    if (area !== 'local' || !changes.username || !state.initialized) return;
    const orientation = playerOrientation(state.game.headers, changes.username.newValue);
    if (orientation !== state.orientation) flipBoard();
  }

  function onUpdate(payload) {
    if (!payload || !payload.game) return;
    const firstLoad = !state.initialized;
    const gameChanged = !firstLoad && state.game !== payload.game;

    state.game = payload.game;
    state.scores = Array.isArray(payload.scores) ? payload.scores : [];
    state.labels = Array.isArray(payload.labels) ? payload.labels : [];
    state.cached = Boolean(payload.cached);
    state.statsVersion += 1;

    if (firstLoad || gameChanged) {
      state.expandedLabels.clear();
      state.summaryChipByPly.clear();
      state.lastActiveSummaryChip = null;
      state.renderedStatsKey = '';
    }

    if (firstLoad) {
      state.initialized = true;
      state.orientation = payload.game.orientation === 'b' ? 'b' : 'w';
      state.ply = 0;
      state.variationStore = createVariationStore(payload.game);

      buildMoveList(payload.game);
      state.summaryEls = buildReviewSummary();
      state.renderedStatsKey = '';
      setActiveTab('summary', { fromAuto: true });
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
  chrome.storage.onChanged.addListener(onUsernameChange);
  els.btnFirst.addEventListener('click', stepFirst);
  els.btnPrev.addEventListener('click', stepPrev);
  els.btnNext.addEventListener('click', stepNext);
  els.btnLast.addEventListener('click', stepLast);
  els.btnFlip.addEventListener('click', flipBoard);
  els.btnReturnMainline.addEventListener('click', returnToMainline);
  els.btnVarPrevSib.addEventListener('click', () => stepSibling(-1));
  els.btnVarNextSib.addEventListener('click', () => stepSibling(1));
  els.tabMoves?.addEventListener('click', () => setActiveTab('moves'));
  els.tabSummary?.addEventListener('click', () => setActiveTab('summary'));
  els.summaryStrip?.addEventListener('click', () => setActiveTab('summary'));

  const stopAutoOnStatsInteraction = () => cancelAutoSwitch();
  els.panelSummary?.addEventListener('pointerdown', stopAutoOnStatsInteraction);
  els.panelSummary?.addEventListener('wheel', stopAutoOnStatsInteraction, { passive: true });
  els.panelSummary?.addEventListener('keydown', stopAutoOnStatsInteraction);

  window.addEventListener('pagehide', () => {
    chrome.storage.onChanged.removeListener(onUsernameChange);
    cancelAutoSwitch();
    linePlayer.cancel();
    themeController.destroy();
    clearTimeout(searchTimer);
    variationScheduler.dispose();
  });

  document.addEventListener('keydown', (e) => {
    if (!state.initialized) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!(e.target instanceof HTMLElement)) return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable) {
      return;
    }

    switch (e.key) {
      case 'ArrowLeft':
        e.preventDefault();
        stepPrev();
        break;
      case 'ArrowRight':
        e.preventDefault();
        stepNext();
        break;
      case 'ArrowUp':
      case 'Home':
        e.preventDefault();
        stepFirst();
        break;
      case 'ArrowDown':
      case 'End':
        e.preventDefault();
        stepLast();
        break;
      case 'Escape':
        if (board.isPromotionOpen()) {
          e.preventDefault();
          board.cancelInteraction();
        } else if (state.resumeNode || state.variationStore?.isExploring()) {
          e.preventDefault();
          returnToMainline();
        }
        break;
      case '[':
        if (state.variationStore?.isExploring()) {
          e.preventDefault();
          stepSibling(-1);
        }
        break;
      case ']':
        if (state.variationStore?.isExploring()) {
          e.preventDefault();
          stepSibling(1);
        }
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
      cancelAutoSwitch();
      if (state.updateRaf) {
        cancelAnimationFrame(state.updateRaf);
        state.updateRaf = 0;
      }
      if (state.initialized) {
        showInlineError(err);
        renderStatus();
        renderSummary();
      } else {
        showFatalError(err);
      }
    }
  }

  return { init };
}

createController().init();
