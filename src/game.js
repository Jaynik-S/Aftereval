import { Chess, DEFAULT_POSITION } from 'chess.js'

const results = ['1-0', '0-1', '1/2-1/2']

export function playerOrientation(headers, username) {
  const user = typeof username === 'string' ? username.trim().toLowerCase() : ''
  // Match the actual PGN tags, never the placeholder name "Black".
  return user && headers.Black?.trim().toLowerCase() === user &&
    headers.White?.trim().toLowerCase() !== user ? 'b' : 'w'
}

export function parseGame(pgn, username = '') {
  if (typeof pgn !== 'string' || !pgn.trim() || pgn.length > 100000) {
    throw Error('Paste one complete game, up to 100,000 characters.')
  }
  const chess = new Chess()
  try {
    chess.loadPgn(pgn.trim())
  } catch {
    throw Error('Could not read that game. Paste one standard PGN with legal moves.')
  }
  const h = chess.getHeaders()
  const result = h.Result
  const tag = pgn.match(/^\s*\[Result\s+"([^"]+)"\s*\]/mi)?.[1]
  if (!results.includes(result) || (tag && tag !== result)) {
    throw Error('Only finished games are supported. Include the final result (1-0, 0-1 or 1/2-1/2).')
  }
  if ((h.Variant && !/^(standard|chess)$/i.test(h.Variant)) || (h.FEN && h.FEN !== DEFAULT_POSITION)) {
    throw Error('Only standard chess from the starting position is supported.')
  }
  const history = chess.history({ verbose: true })
  if (!history.length || history.some(move => move.san === '--')) throw Error('Include the moves of a completed game.')
  const player = side => ({
    name: h[side]?.trim() && h[side].trim() !== '?' ? h[side].trim() : side,
    rating: /^\d+$/.test(h[side + 'Elo']) ? Number(h[side + 'Elo']) : null,
  })
  const white = player('White')
  const black = player('Black')
  const moves = history.map(({ from, to, color, san, lan, piece, captured, promotion }) =>
    ({ from, to, color, san, lan, piece, captured, promotion }))
  return {
    headers: h,
    white, black, result, moves,
    orientation: playerOrientation(h, username),
    fens: [DEFAULT_POSITION, ...history.map(move => move.after)],
    checkmate: chess.isCheckmate(), drawn: chess.isDraw() && result === '1/2-1/2',
  }
}
