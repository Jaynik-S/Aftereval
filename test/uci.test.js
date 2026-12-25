import test from 'node:test'
import assert from 'node:assert/strict'
import { createEngine } from '../src/uci.js'

function engineFixture(t, options = { multiPV: 2, hash: 16 }) {
  let worker
  const previous = globalThis.Worker
  globalThis.Worker = class {
    constructor(url) {
      assert.equal(url, 'engine/stockfish.js')
      worker = this
    }
    commands = []
    postMessage(command) {
      this.commands.push(command)
      if (command === 'uci') this.emit('uciok')
      if (command === 'isready') this.emit('readyok')
    }
    emit(data) { this.onmessage({ data }) }
    terminate() { this.closed = true }
  }
  const engine = createEngine(options)
  t.after(() => {
    engine.terminate()
    if (previous) globalThis.Worker = previous
    else delete globalThis.Worker
  })
  return { engine, worker }
}

test('compares only paired MultiPV lines when a deeper iteration is interrupted', async t => {
  const { engine, worker } = engineFixture(t)
  await engine.ready
  const result = engine.search('position startpos moves e2e4', { turn: 'b', movetime: 60 })
  await Promise.resolve()
  assert.equal(worker.commands.at(-1), 'go movetime 60')
  worker.emit('info depth 5 multipv 1 score cp 66 pv c7c5')
  worker.emit('info depth 5 multipv 2 score cp 61 pv e7e5')
  worker.emit('info depth 6 multipv 1 score cp 200 pv c7c5')
  worker.emit('info depth 6 multipv 2 score cp 80 upperbound pv e7e5')
  worker.emit('bestmove c7c5 ponder g1f3')
  assert.deepEqual(await result, {
    best: 'c7c5', cp: -66, mate: null, second: -61, secondBest: 'e7e5', secondMate: null,
  })
  const next = engine.search('position startpos', { turn: 'w', movetime: 38, nodes: 18000 })
  await Promise.resolve()
  worker.emit('info depth 7 multipv 1 score cp 10 pv d2d4')
  worker.emit('info depth 8 multipv 1 score mate 3 pv e2e4')
  worker.emit('bestmove e2e4')
  assert.deepEqual(await next, {
    best: 'e2e4', cp: 10000, mate: 3, second: null, secondBest: null, secondMate: null,
  })
})

test('captures multi-move PV arrays when Stockfish emits continuations', async t => {
  const { engine, worker } = engineFixture(t)
  await engine.ready
  const result = engine.search('position startpos', { turn: 'w', movetime: 60 })
  await Promise.resolve()
  worker.emit('info depth 8 multipv 1 score cp 35 pv e2e4 e7e5 g1f3 b8c6 f1b5')
  worker.emit('info depth 8 multipv 2 score cp 20 pv d2d4 d7d5')
  worker.emit('bestmove e2e4 ponder e7e5')
  assert.deepEqual(await result, {
    best: 'e2e4',
    cp: 35,
    mate: null,
    pv: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'],
    second: 20,
    secondBest: 'd2d4',
    secondMate: null,
  })
})

test('does not give an unscored final move the score of a different candidate', async t => {
  const { engine, worker } = engineFixture(t)
  await engine.ready
  const result = engine.search('position startpos', { turn: 'w', movetime: 50 })
  await Promise.resolve()
  worker.emit('info depth 4 multipv 1 score cp 5 pv d2d4')
  worker.emit('bestmove c2c4')
  await Promise.resolve()
  assert.equal(worker.commands.at(-1), 'go depth 6')
  worker.emit('info depth 6 multipv 1 score cp 33 pv c2c4')
  worker.emit('bestmove c2c4')
  assert.equal((await result).cp, 33)
})

test('a busy worker rejects overlapping searches and termination settles outstanding work', async t => {
  const { engine, worker } = engineFixture(t)
  await engine.ready
  const search = () => engine.search('position startpos', {turn: 'w', movetime: 60})
  const inFlight = search()
  await assert.rejects(search(), /busy/)
  engine.terminate()
  worker.emit('bestmove e2e4')
  await assert.rejects(inFlight, {name: 'AbortError'})
  await assert.rejects(search(), {name: 'AbortError'})
  assert.equal(worker.closed, true)
  assert.equal(worker.commands.filter(c => c.startsWith('go ')).length, 1)
})

test('multiPV 3 returns ordered distinct same-depth lines and prefers complete iterations', async t => {
  const { engine, worker } = engineFixture(t, { multiPV: 3, hash: 16 })
  await engine.ready
  assert.ok(worker.commands.includes('setoption name MultiPV value 3'))

  const result = engine.search('position startpos moves e2e4', { turn: 'b', movetime: 100 })
  await Promise.resolve()
  // Complete depth 5 (emitted out of order)
  worker.emit('info depth 5 multipv 3 score cp 20 pv e7e6 d2d4')
  worker.emit('info depth 5 multipv 1 score cp 40 pv c7c5 g1f3')
  worker.emit('info depth 5 multipv 2 score cp 30 pv e7e5 g1f3')
  // Deeper depth 6 is incomplete (duplicate move, missing slot, and bound)
  worker.emit('info depth 6 multipv 1 score cp 50 pv c7c5')
  worker.emit('info depth 6 multipv 2 score cp 50 pv c7c5')
  worker.emit('info depth 6 multipv 3 score cp 10 lowerbound pv e7e6')
  worker.emit('bestmove c7c5 ponder g1f3')

  const score = await result
  assert.equal(worker.commands.filter(c => c.startsWith('go ')).length, 1)
  assert.deepEqual(score, {
    best: 'c7c5',
    cp: -40,
    mate: null,
    pv: ['c7c5', 'g1f3'],
    second: -30,
    secondBest: 'e7e5',
    secondMate: null,
    lines: [
      { best: 'c7c5', cp: -40, mate: null, pv: ['c7c5', 'g1f3'] },
      { best: 'e7e5', cp: -30, mate: null, pv: ['e7e5', 'g1f3'] },
      { best: 'e7e6', cp: -20, mate: null, pv: ['e7e6', 'd2d4'] },
    ],
  })
})

test('multiPV 3 retries at fixed depth when bestmove only has a partial iteration', async t => {
  const { engine, worker } = engineFixture(t, { multiPV: 3, hash: 16 })
  await engine.ready

  const result = engine.search('position startpos', { turn: 'w', movetime: 80 })
  await Promise.resolve()
  // Depth 5 matched a different bestmove; depth 6 matches bestmove d2d4 but only has 1 line
  worker.emit('info depth 5 multipv 1 score cp 30 pv e2e4')
  worker.emit('info depth 5 multipv 2 score cp 25 pv d2d4')
  worker.emit('info depth 5 multipv 3 score cp 20 pv c2c4')
  worker.emit('info depth 6 multipv 1 score cp 45 pv d2d4 d7d5')
  worker.emit('bestmove d2d4')
  await Promise.resolve()

  assert.equal(worker.commands.at(-1), 'go depth 6')
  worker.emit('info depth 6 multipv 1 score cp 45 pv d2d4 d7d5')
  worker.emit('info depth 6 multipv 2 score cp 35 pv e2e4 e7e5')
  worker.emit('info depth 6 multipv 3 score cp 22 pv g1f3')
  worker.emit('bestmove d2d4')

  assert.deepEqual(await result, {
    best: 'd2d4',
    cp: 45,
    mate: null,
    pv: ['d2d4', 'd7d5'],
    second: 35,
    secondBest: 'e2e4',
    secondMate: null,
    lines: [
      { best: 'd2d4', cp: 45, mate: null, pv: ['d2d4', 'd7d5'] },
      { best: 'e2e4', cp: 35, mate: null, pv: ['e2e4', 'e7e5'] },
      { best: 'g1f3', cp: 22, mate: null },
    ],
  })
})

test('multiPV 3 marks result incomplete when fixed retry also stays partial', async t => {
  const { engine, worker } = engineFixture(t, { multiPV: 3, hash: 16 })
  await engine.ready

  const result = engine.search('position startpos', { turn: 'w', movetime: 80 })
  await Promise.resolve()
  worker.emit('info depth 8 multipv 1 score cp 50 pv e2e4')
  worker.emit('bestmove e2e4')
  await Promise.resolve()

  assert.equal(worker.commands.at(-1), 'go depth 6')
  worker.emit('info depth 6 multipv 1 score cp 42 pv e2e4')
  worker.emit('info depth 6 multipv 2 score cp 28 pv d2d4')
  worker.emit('bestmove e2e4')

  assert.deepEqual(await result, {
    best: 'e2e4',
    cp: 42,
    mate: null,
    second: 28,
    secondBest: 'd2d4',
    secondMate: null,
    lines: [
      { best: 'e2e4', cp: 42, mate: null },
      { best: 'd2d4', cp: 28, mate: null },
    ],
    incomplete: true,
  })
})

test('multiPV 3 accepts 1 or 2 legal moves via legalCount without retrying', async t => {
  const { engine, worker } = engineFixture(t, { multiPV: 3, hash: 16 })
  await engine.ready

  const oneMove = engine.search('position startpos', { turn: 'w', movetime: 50, legalCount: 1 })
  await Promise.resolve()
  worker.emit('info depth 7 multipv 1 score mate 2 pv h7h8q')
  worker.emit('bestmove h7h8q')
  assert.deepEqual(await oneMove, {
    best: 'h7h8q',
    cp: 10000,
    mate: 2,
    second: null,
    secondBest: null,
    secondMate: null,
    lines: [{ best: 'h7h8q', cp: 10000, mate: 2 }],
  })

  const twoMoves = engine.search('position startpos', { turn: 'w', movetime: 50, legalCount: 2 })
  await Promise.resolve()
  worker.emit('info depth 7 multipv 1 score cp 15 pv a1a2')
  worker.emit('info depth 7 multipv 2 score cp -10 pv a1b1')
  worker.emit('bestmove a1a2')
  assert.deepEqual(await twoMoves, {
    best: 'a1a2',
    cp: 15,
    mate: null,
    second: -10,
    secondBest: 'a1b1',
    secondMate: null,
    lines: [
      { best: 'a1a2', cp: 15, mate: null },
      { best: 'a1b1', cp: -10, mate: null },
    ],
  })
  assert.equal(worker.commands.filter(c => c.startsWith('go ')).length, 2)
})
