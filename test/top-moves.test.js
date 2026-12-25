import test from 'node:test'
import assert from 'node:assert/strict'
import { storedCandidates } from '../src/top-moves.js'

const lines = ['e2e4', 'd2d4', 'g1f3'].map((best, i) => ({ best, cp: 35 - i }))
const moves = lines.map(({ best }) => ({ lan: best }))

test('only complete, legal, distinct cached suggestions skip interactive search', () => {
  assert.deepEqual(storedCandidates({ lines }, moves), lines)
  for (const invalid of [[], lines.slice(0, 2), [lines[0], ...lines.slice(0, 2)],
    [...lines.slice(0, 2), { best: 'a7a6', cp: 10 }], [lines[0], lines[1], { best: 'g1f3' }]]) {
    assert.equal(storedCandidates({ lines: invalid }, moves), null)
  }
  assert.equal(storedCandidates({ lines }, []), null)
})

test('legacy scores suffice for one or two legal moves only when identified', () => {
  const score = { ...lines[0], second: 34, secondBest: 'd2d4', secondMate: null }
  assert.equal(storedCandidates(score, moves), null)
  assert.deepEqual(storedCandidates(score, moves.slice(0, 1)), [score])
  assert.deepEqual(storedCandidates(score, moves.slice(0, 2)).map(line => line.best), ['e2e4', 'd2d4'])
  assert.equal(storedCandidates({ ...score, secondBest: null }, moves.slice(0, 2)), null)
})
