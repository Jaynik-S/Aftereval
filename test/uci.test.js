import test from 'node:test'
import assert from 'node:assert/strict'
import { createEngine } from '../src/uci.js'

function engineFixture(t) {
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
  const engine = createEngine({ multiPV: 2, hash: 16 })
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
