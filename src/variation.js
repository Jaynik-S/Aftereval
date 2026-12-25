import { Chess } from 'chess.js';

// FEN includes castling and legal en passant rights. The last two counters
// are irrelevant to repetition. Keep the actual move history for Stockfish.
const repetitionKey = fen => fen.split(' ', 4).join(' ');

function terminal(chess, repeated) {
  if (chess.isCheckmate()) {
    const whiteWins = chess.turn() === 'b';
    const result = whiteWins ? '1-0' : '0-1';
    return {
      kind: 'checkmate', winner: whiteWins ? 'w' : 'b', result,
      label: 'Checkmate · ' + result,
      score: { best: null, cp: whiteWins ? 10000 : -10000, mate: 0 },
    };
  }
  if (!repeated && !chess.isDraw()) return null;
  const stalemate = chess.isStalemate();
  const reason = stalemate ? 'Stalemate' : repeated ? 'Repetition'
    : chess.isInsufficientMaterial() ? 'Insufficient material' : '50-move rule';
  return {
    kind: stalemate ? 'stalemate' : 'draw', winner: null,
    result: '1/2-1/2', label: reason + ' · ½-½',
    score: { best: null, cp: 0, mate: null },
  };
}

// Roots reference mainline plies, never modify the mainline. A node owns
// one chess.js move (including its FEN) and the IDs of its continuations.
export function createVariationStore(game) {
  const nodes = new Map();
  const roots = new Map();
  const mainKeys = game.fens.map(repetitionKey);
  let active = null;
  let lastPosition = null;

  function pathTo(node) {
    const path = [];
    for (let n = node; n; n = nodes.get(n.parentId)) path.push(n);
    return path.reverse();
  }

  function movesTo(node) {
    return game.moves.slice(0, node.anchorPly).concat(pathTo(node).map(n => n.move));
  }

  function formatUciPosition(moves) {
    return moves.length ? 'position startpos moves ' + moves.map(m => m.lan).join(' ') : 'position startpos';
  }

  function getCurrentPosition(mainPly = 0) {
    const anchorPly = active?.anchorPly ?? mainPly;
    if (lastPosition?.activeNode === active && lastPosition.anchorPly === anchorPly) return lastPosition;
    const fen = active?.move.after ?? game.fens[anchorPly];
    const chess = new Chess(fen);
    const end = active ? active.terminal : terminal(chess,
      anchorPly === game.moves.length && game.drawn && !chess.isDraw());
    const moves = active ? movesTo(active) : game.moves.slice(0, anchorPly);
    lastPosition = {
      isExploring: !!active, activeNode: active, anchorPly,
      ply: active?.ply ?? anchorPly, fen, turn: chess.turn(),
      lastMove: active?.move ?? game.moves[anchorPly - 1],
      uciPosition: formatUciPosition(moves),
      legalMoves: end ? [] : chess.moves({ verbose: true }),
      terminal: end,
    };
    return lastPosition;
  }

  function selectNode(id) {
    const node = nodes.get(id);
    if (!node) return null;
    for (let n = node; n.parentId; n = nodes.get(n.parentId)) {
      nodes.get(n.parentId).lastChildId = n.id;
    }
    active = node;
    return node;
  }

  function playMove(mainPly, input, { forceBranch = false } = {}) {
    const pos = getCurrentPosition(mainPly);
    const move = pos.legalMoves.find(m =>
      m.from === input?.from && m.to === input.to && m.promotion === input.promotion);
    if (!move) return { ok: false, reason: 'illegal-move' };
    if (!active && !forceBranch && game.moves[mainPly]?.lan === move.lan) {
      return { ok: true, kind: 'mainline', ply: mainPly + 1 };
    }
    const { anchorPly } = pos;
    const ids = active ? active.children : roots.get(anchorPly) || [];
    const existing = ids.find(id => nodes.get(id).move.lan === move.lan);
    if (existing) {
      const node = selectNode(existing);
      return { ok: true, kind: 'existing', node, ply: node.ply };
    }

    const key = repetitionKey(move.after);
    const prior = mainKeys.slice(0, anchorPly + 1).concat(pathTo(active).map(n => n.key));
    const repeated = prior.indexOf(key) !== prior.lastIndexOf(key);
    const node = {
      id: 'v' + (nodes.size + 1), parentId: active?.id ?? null, anchorPly,
      move, key, ply: pos.ply + 1, children: [], lastChildId: null,
      terminal: terminal(new Chess(move.after), repeated),
    };
    nodes.set(node.id, node);
    ids.push(node.id);
    if (active) active.lastChildId = node.id;
    else roots.set(anchorPly, ids);
    active = node;
    return { ok: true, kind: 'created', node, ply: node.ply };
  }

  function getSiblings(id = active?.id) {
    const node = nodes.get(id);
    if (!node) return [];
    const ids = node.parentId ? nodes.get(node.parentId).children : roots.get(node.anchorPly);
    return ids.map(key => nodes.get(key));
  }

  function stepSibling(delta) {
    const siblings = getSiblings();
    const next = siblings[siblings.indexOf(active) + delta];
    if (!next) return { moved: false, node: active };
    return { moved: true, node: selectNode(next.id) };
  }

  function getLineNodes(id) {
    const path = pathTo(nodes.get(id));
    let last = path.at(-1);
    while (last?.lastChildId) {
      last = nodes.get(last.lastChildId);
      path.push(last);
    }
    return path;
  }

  function returnToMainline(fallback = 0) {
    const ply = active?.anchorPly ?? fallback;
    active = null;
    return { isExploring: false, ply, node: null };
  }

  function stepBack(mainPly) {
    if (!active?.parentId) {
      const resumeNode = active?.id;
      return { ...returnToMainline(mainPly), resumeNode };
    }
    active = nodes.get(active.parentId);
    return { isExploring: true, node: active, ply: active.ply, resumeNode: null };
  }

  function stepForward() {
    if (!active?.lastChildId) return { atEnd: true, node: active };
    active = nodes.get(active.lastChildId);
    return { atEnd: false, node: active };
  }

  const getRootsAtPly = ply => (roots.get(ply) || []).map(id => nodes.get(id));
  return {
    playMove, selectNode, stepBack, stepForward, stepSibling, returnToMainline,
    goToBranchStart: returnToMainline,
    goToBranchEnd() { if (active) active = getLineNodes(active.id).at(-1); },
    getLineNodes, getSiblings, getRootsAtPly, getCurrentPosition,
    getNode: id => nodes.get(id),
    getNodeMovesList: id => movesTo(nodes.get(id)),
    getAnchors: () => [...roots.keys()].sort((a, b) => a - b)
      .map(ply => ({ ply, roots: getRootsAtPly(ply) })),
    hasVariations: () => nodes.size > 0,
    isExploring: () => !!active,
  };
}
