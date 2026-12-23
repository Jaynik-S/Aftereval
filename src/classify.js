import { Chess } from 'chess.js'

export function bookLength(moves, book) {
  const played = moves.slice(0, 14).map(move => move.san)
  let longest = 0
  for (const line of book.split('\n')) {
    const theory = line.trim().split(' ')
    let i = 0
    while (i < played.length && theory[i] === played[i]) i++
    longest = Math.max(longest, i)
  }
  return longest
}

const value = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 }

// Require a legal capture of the offered piece and a real material deficit
// even after accounting for the initial capture and an immediate recapture.
function offersMaterial(move, fen) {
  if (move.piece === 'k' || move.piece === 'p') return false
  const cost = value[move.piece] - (value[move.captured] || 0)
  if (cost < 2) return false
  const chess = new Chess(fen)
  return chess.moves({ verbose: true }).some(reply => {
    if (reply.to !== move.to) return false
    const canRecapture = new Chess(reply.after).isAttacked(move.to, move.color)
    return cost - (canRecapture ? value[reply.piece] : 0) >= 2
  })
}

// Expected score loss in percentage points, from the mover's perspective.
// Saturation discounts centipawn fluctuations in already decided positions.
const chance = cp => 100 / (1 + Math.exp(-0.00368208 * cp))

export function classify(game, scores, index, theoryLength) {
  const move = game.moves[index]
  const sign = move.color === 'w' ? 1 : -1
  const before = scores[index]
  const after = scores[index + 1]
  const start = chance(sign * before.cp)
  const end = chance(sign * after.cp)
  const loss = start - end
  const best = move.lan === before.best
  const gap = before.second == null ? 0 : start - chance(sign * before.second)
  if (index < theoryLength && (best || loss < 10)) return 'Book'
  if (best || move.san.endsWith('#')) {
    if (gap >= 10 && end >= 48 && offersMaterial(move, game.fens[index + 1])) return 'Brilliant'
    if (gap >= 17 && end >= 40 && !move.captured) return 'Great'
    return 'Best'
  }
  const prior = index ? chance(sign * scores[index - 1].cp) : start
  if (loss >= 14 && start >= 65 && end < 60 && (start - prior >= 12 || before.mate)) return 'Miss'
  if (loss >= 25) return 'Blunder'
  if (loss >= 13) return 'Mistake'
  if (loss >= 6) return 'Inaccuracy'
  if (loss >= 2) return 'Good'
  return 'Excellent'
}
