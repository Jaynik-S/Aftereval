// A legacy review stores only the primary line and a flattened runner-up.
// Those are sufficient in forced positions, but never stand in for a third PV.
export function storedCandidates(score, legalMoves) {
  const count = Math.min(3, legalMoves.length)
  if (!score || !count) return null
  const lines = Array.isArray(score.lines) ? score.lines : [
    score,
    { best: score.secondBest, cp: score.second, mate: score.secondMate },
  ]
  const candidates = lines.slice(0, count)
  if (candidates.length !== count) return null
  const legal = new Set(legalMoves.map(move => move.lan))
  return candidates.every(line => Number.isFinite(line?.cp) && legal.delete(line.best))
    ? candidates : null
}
