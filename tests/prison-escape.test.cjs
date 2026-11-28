const assert = require('node:assert/strict');
const test = require('node:test');
const game = require('../eboard/prison-escape-v7/game.js');

const start = (count = 2) => game.start(Array(count).fill(''));
const act = (state, type, options, random = () => 0) => game.apply(state, { type, ...options }, random);
const dieValue = die => () => (die - 0.5) / 6;
const move = (state, die, random = () => 0) => {
  let first = true;
  return act(state, 'roll', {}, () => {
    if (!first) return random();
    first = false;
    return dieValue(die)();
  });
};
const current = state => state.players[state.active];

test('fixed board and turn order work for 2, 8 and 11 players', () => {
  assert.deepEqual(Object.fromEntries(Object.keys(game.tiles).map(type =>
    [type, game.board.filter(tile => tile === type).length])),
  { start: 1, material: 5, post: 2, blank: 3, skill: 3, jail: 2, event: 3, exchange: 1 });
  for (const count of [2, 8, 11]) {
    let state = start(count);
    for (let i = 0; i < count; i++) {
      assert.equal(state.active, i);
      assert.equal(state.round, 1);
      state = move(state, 2);
      assert.equal(act(state, 'roll', {}, dieValue(5)), state);
      assert.equal(act(state, 'move'), state);
      state = act(state, 'next');
    }
    assert.equal(state.active, 0);
    assert.equal(state.round, 2);
    assert(state.players.every(p => p.square === 3 && p.steps === 2));
  }
});

test('a complete game trades, skips jail, uses a skill and wins with 20 forward steps', () => {
  let state = start();
  function finishRound() {
    if (state.phase === 'arrestOffer') state = act(state, 'arrest', { index: -1 });
    state = act(state, 'next');
    if (state.phase === 'jail') state = act(state, 'jail');
    else state = move(state, 2, () => 0.99);
    while (!['next', 'roundEnd', 'ended'].includes(state.phase)) {
      const choices = {
        arrestOffer: ['arrest', { index: -1 }], trade: ['trade'], station: ['trade'], chooseMaterial: ['material', { index: 0 }],
        replace: ['replace', { index: -1 }], protect: ['protect', { use: true }],
      };
      state = act(state, ...choices[state.phase]);
    }
    state = act(state, 'next');
  }
  state = move(state, 1);
  finishRound();
  state = move(state, 2);
  assert.equal(current(state).skills[0], 1);
  assert.deepEqual(state.reveals.map(({ kind, index }) => [kind, index]), [['gainSkill', 0]]);
  finishRound();
  state = move(state, 1);
  assert.equal(current(state).jailed, true);
  finishRound();
  assert.equal(state.phase, 'jail');
  state = act(state, 'jail');
  assert.equal(current(state).square, 5);
  assert.equal(current(state).jailed, false);
  finishRound();
  state = move(state, 1);
  state = act(state, 'trade');
  finishRound();
  state = move(state, 3);
  assert.equal(state.phase, 'trade');
  state = act(state, 'trade', { from: 0, index: 1 });
  assert.deepEqual(current(state).materials, [0, 1, 0]);
  finishRound();
  const rolls = [0, 0.95];
  state = act(state, 'bonus', { index: 3 }, () => rolls.shift());
  assert.deepEqual(state.reveals, [
    { kind: 'skill', index: 0, detail: '額外前進 3 格' },
    { kind: 'material', index: 2, detail: undefined },
  ]);
  assert.equal(current(state).square, 13);
  assert.equal(current(state).skills[0], 0);
  assert.deepEqual(current(state).materials, [0, 1, 1]);
  current(state).materials[0] = 1;
  assert.equal(current(state).place, 0);
  finishRound();
  state = move(state, 5);
  finishRound();
  state = move(state, 3);
  assert.equal(current(state).square, 1);
  assert.equal(current(state).steps, 20);
  assert.equal(current(state).place, 1);
  assert.equal(game.canEnd(state), false);
  assert(!current(state).log.some(entry => entry.message.includes('交換站')));
  finishRound();
  assert.equal(state.phase, 'roundEnd');
  assert.equal(act(state, 'end').phase, 'ended');
});

test('landing at exchange requires a surplus, with regular trade a separate offer', () => {
  let state = start();
  Object.assign(current(state), { square: 19, materials: [4, 1, 0], steps: 19 });
  state = move(state, 1);
  assert.equal(state.phase, 'station');
  assert.equal(act(state, 'trade', { from: 1, index: 2 }), state);
  state = act(state, 'trade', { from: 0, index: 2 });
  assert.deepEqual(current(state).materials, [3, 1, 1]);
  assert.deepEqual(game.publicView(state).reveals.map(({ kind, index }) => [kind, index]), [['material', 2]]);
  assert.equal(state.phase, 'trade');
  assert.equal(current(state).place, 0);
  state = act(state, 'trade');
  assert.equal(current(state).place, 1);
  state = start();
  Object.assign(current(state), { square: 19, materials: [1, 1, 0], steps: 19 });
  state = move(state, 1);
  assert.equal(state.phase, 'next');
  assert.equal(current(state).place, 0);
});

test('events chain, draw without replacement, and backwards movement grants no progress', () => {
  let state = start();
  current(state).square = 17;
  state.deck = [1, 2];
  state = move(state, 2);
  assert.equal(current(state).square, 1);
  assert.equal(current(state).steps, 4);
  assert.deepEqual(state.turnEvents, ['秘密走廊']);
  assert.deepEqual(game.publicView(state).reveals, [{ kind: 'event', index: 2, detail: undefined }]);
  assert.deepEqual(state.deck, [1]);
  assert.deepEqual(game.publicView(state).landings, [
    { player: 0, square: 19, from: 0, play: true, movement: 2, to: 1 },
    { player: 0, square: 1, from: 1, play: true, movement: 2, to: 1 },
  ]);
  state.active = 1;
  state.phase = 'roll';
  current(state).square = 5;
  state.deck = [6];
  state = move(state, 2);
  assert.equal(current(state).square, 5);
  assert.equal(current(state).steps, 2);
  assert.equal(state.landings.at(-1).movement, -2);
  assert.equal(current(state).jailed, true);
  assert.equal(state.deck.length, 0);
  const drawn = [];
  for (let i = 0; i < 8; i++) {
    current(state).square = 5;
    state.phase = 'roll';
    state = move(state, 2);
    drawn.push(state.turnEvents.at(-1));
  }
  assert.equal(new Set(drawn).size, 8);
  assert.equal(state.deck.length, 0);
});

test('reactions, capacity, warrant and swap obey timing and inventory rules', () => {
  let state = start();
  current(state).skills = [0, 0, 1, 1, 0];
  current(state).materials = [1, 0, 0];
  state.players[1].square = 5;
  state.deck = [4];
  state = act(state, 'swap', { index: 1 });
  assert.equal(current(state).square, 5);
  assert.equal(current(state).steps, 0);
  assert.equal(current(state).jailed, true);
  state = move(state, 2);
  assert.equal(state.phase, 'protect');
  state = act(state, 'protect', { use: true });
  assert.deepEqual(current(state).materials, [1, 0, 0]);
  assert.equal(current(state).skills[2], 0);
  assert.deepEqual(state.reveals.map(({ kind, index }) => [kind, index]), [['skill', 3], ['jail', 0], ['event', 4], ['skill', 2]]);

  state = start();
  current(state).skills = [1, 1, 0, 0, 0];
  state = move(state, 3, () => 0.99);
  assert.equal(state.phase, 'replace');
  assert.deepEqual(state.reveals, [{ kind: 'draw', index: 4, detail: undefined }]);
  state = act(state, 'replace', { index: 0 });
  assert.deepEqual(current(state).skills, [0, 1, 0, 0, 1]);
  assert.deepEqual(state.reveals, [{ kind: 'gainSkill', index: 4 }]);
  state.phase = 'jail';
  current(state).jailed = true;
  state = act(state, 'jail', { use: true });
  state = act(state, 'arrest', { index: 1 });
  assert(state.players[1].jailed);
  assert.equal(current(state).skills[4], 0);
  assert.equal(act(state, 'arrest', { index: 1 }), state);
  assert.equal(move(state, 1).players[0].jailed, false);
});

test('admin correction checks wins without exposing private records to the board', () => {
  let state = start();
  const input = { square: 10, steps: 20, jailed: false, materials: [1, 1, 1], skills: [3, 0, 0, 0, 0] };
  assert.equal(act(state, 'edit', { index: 0, data: input }), state);
  state = act(state, 'edit', { index: 0, data: { ...input, skills: [1, 0, 0, 0, 0] } });
  assert.equal(current(state).place, 1);
  assert.match(current(state).log[0].message, /主持修正/);
  assert.equal(state.phase, 'next');
  const view = game.publicView(state);
  assert.equal(view.players[0].log, undefined);
  assert.equal(view.players[0].skills, undefined);
  assert.equal(view.deck, undefined);
  assert(!JSON.stringify(view).includes('主持修正'));
  assert.deepEqual(JSON.parse(JSON.stringify(state)), state);
});

test('post or bounty costs a key, bail trades a chosen material, immunity expires after recovery', () => {
  for (const square of [6, 7]) {
    let state = start(3);
    current(state).square = square;
    current(state).materials[0] = 1;
    state.deck = [5];
    state.players[1].materials[2] = 1;
    state.players[2].protected = true;
    state = move(state, 1);
    assert.equal(state.phase, 'arrestOffer');
    assert.equal(act(state, 'arrest', { index: 2 }), state);
    assert.equal(act(state, 'arrest', { index: 0 }), state);
    assert.equal(act(state, 'arrest', { index: -1 }).players[0].materials[0], 1);
    state = act(state, 'arrest', { index: 1 });
    assert.equal(current(state).materials[0], 0);
    state = act(state, 'next');
    assert.equal(state.phase, 'jail');
    assert.equal(act(state, 'bail', { index: 1 }), state);
    state = act(state, 'bail', { index: 2 });
    assert.equal(current(state).materials[2], 0);
    assert(current(state).protected);
    state = act(move(state, 4), 'next');
    assert.equal(state.players[1].jailed, false);
    state = act(move(state, 2), 'next');
    assert(!game.targets(state).some(p => p.id === 1));
    state = act(move(state, 2), 'next');
    state = act(move(state, 1), 'next');
    assert(game.targets(state).some(p => p.id === 1));
  }
});

test('swap resolves both landings and assigns interactive choices to each moved player', () => {
  let state = start();
  current(state).square = 20;
  current(state).skills[3] = 1;
  state.players[1].square = 7;
  state.players[1].materials = [2, 0, 0];
  state.deck = [1];

  state = act(state, 'swap', { index: 1 });
  assert.equal(state.phase, 'chooseMaterial');
  assert.equal(game.publicView(state).landing, 0);
  assert.deepEqual(game.publicView(state).waitingSwap, { player: 1, square: 7 });
  assert.equal(act(state, 'roll'), state);
  state = act(JSON.parse(JSON.stringify(state)), 'material', { index: 1 });
  assert.equal(state.phase, 'station');
  assert.equal(state.active, 0);
  assert.equal(game.publicView(state).landing, 1);
  state = act(state, 'trade', { from: 0, index: 2 });
  assert.deepEqual(state.players.map(p => p.materials), [[0, 1, 0], [1, 0, 1]]);
  assert.deepEqual(state.players.map(p => p.steps), [0, 0]);
  assert.deepEqual(state.reveals.filter(card => card.kind === 'material').map(card => card.player), [0, 1]);
  assert.equal(state.phase, 'roll');
  assert.equal(game.publicView(state).landing, undefined);
  assert(state.proactive);
  assert.equal(state.active, 0);
  assert.deepEqual(game.publicView(state).landings.map(({ player, square, movement }) => [player, square, movement]),
    [[0, 7, 7], [1, 20, -7]]);
});

test('Evil raid samples distinct squares including zero, and jails all eligible occupants once', () => {
  for (let count = 0; count <= 9; count++) {
    let state = game.start(['甲','乙','丙','丁'], 'evil');
    state.players[0].square = 6;
    state.players[1].square = 7;
    state.players[1].jailed = 11;
    state.players[2].protected = true;
    state.players[3].place = 1;
    state.deck = [8];
    let first = true;
    state = move(state, 1, () => {
      if (!first) return 0;
      first = false;
      return (count + .5) / 10;
    });
    const squares = state.reveals[0].squares;
    assert.equal(new Set(squares).size, count);
    assert.equal(squares.length, count);
    assert.deepEqual(state.players.map(p => p.jailed),
      [Number(count >= 7), 11 + Number(count >= 7), 0, 0]);
    assert.equal(game.publicView(state).mode, 'evil');
  }
});

test('Evil nearby lockdown wraps and each jail action serves exactly one term', () => {
  let state = game.start(['甲','乙','丙','丁'], 'evil');
  state.players[0].square = 18;
  state.players[1].square = 2;
  state.players[1].jailed = 3;
  state.players[2].square = 3;
  state.players[3].protected = true;
  state.deck = [9];
  state = move(state, 1);
  assert.equal(state.phase, 'nearby');
  assert.deepEqual(game.nearby(state).map(p => p.id), [1]);
  assert.equal(act(state, 'nearby', { index: 2 }), state);
  state = act(state, 'nearby', { index: 1 });
  state = act(state, 'next');
  current(state).materials[0] = 1;
  current(state).skills[1] = 1;
  for (const [type, options, remaining] of [
    ['bail', { index: 0 }, 3], ['jail', { use: true }, 2], ['jail', {}, 1], ['jail', {}, 0],
  ]) {
    state.phase = 'jail';
    state = act(state, type, options);
    assert.equal(current(state).jailed, remaining);
    assert.equal(current(state).protected, remaining === 0);
    assert.equal(state.phase, 'next');
    assert.equal(act(state, 'roll'), state);
  }
});

test('Evil requires twenty steps and two of each distinct material', () => {
  for (const [steps, materials, win] of [[19,[2,2,2],false],[20,[3,2,1],false],[20,[2,2,2],true]]) {
    let state = game.start(['甲','乙'], 'evil');
    Object.assign(current(state), { steps, materials });
    state.phase = 'trade';
    state = act(state, 'trade');
    assert.equal(Boolean(current(state).place), win);
  }
});

test('Evil former blank squares are jail and jailed players cannot be swapped', () => {
  for (const mode of ['normal', 'evil']) {
    for (const square of [3, 11, 15]) {
      let state = game.start(['甲', '乙'], mode);
      current(state).square = square - 1;
      state = move(state, 1);
      assert.equal(Boolean(current(state).jailed), mode === 'evil');
    }
  }
  const state = game.start(['甲','乙'], 'evil');
  current(state).skills[3] = 1;
  Object.assign(state.players[1], { square: 3, jailed: 2 });
  assert.equal(act(state, 'swap', { index: 1 }), state);
  assert(game.targets(state).includes(state.players[1]));
  state.players[1].jailed = 0;
  const landed = act(state, 'swap', { index: 1 });
  assert.equal(current(landed).jailed, 1);
  assert.equal(landed.phase, 'next');
  for (const type of ['bail', 'jail']) {
    state.phase = 'jail';
    Object.assign(current(state), { jailed: 1, materials: [1,0,0], skills: [0,1,0,0,0] });
    assert.equal(act(state, type, { index: 0, use: true }).phase, 'roll');
  }
});
