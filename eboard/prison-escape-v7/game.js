(function (root) {
  'use strict';

  const materials = [
    ['鑰匙', '🔑'], ['路線圖', '🗺️'], ['通行證', '🎫'],
  ];
  const skills = [
    ['加速前進', '⚡', '額外前進 1–3 格'],
    ['逃離禁閉', '🔓', '取消本次停一回合'],
    ['保護物資', '🛡️', '阻止這次物資損失'],
    ['位置交換', '🔀', '交換後，兩人各自觸發新格'],
    ['拘捕令', '🔒', '擲骰前指定一名對手入獄'],
  ];
  const tiles = {
    post: ['哨站', '⚑'], start: ['起點', '⚑'], material: ['物資', '📦'], blank: ['空白', '·'],
    skill: ['技能', '⚡'], jail: ['禁閉', '🔒'], event: ['事件', '❔'], exchange: ['交換站', '⇄'],
  };
  const board = ['start', 'material', 'blank', 'skill', 'jail', 'material', 'event', 'post',
    'material', 'skill', 'blank', 'jail', 'material', 'event', 'blank', 'skill', 'material',
    'post', 'event', 'exchange'];
  const evilBoard = board.map(tile => tile === 'blank' ? 'jail' : tile);
  const boardFor = mode => mode === 'evil' ? evilBoard : board;
  const confined = (state, player) => state.mode === 'evil' && player.jailed > 0;
  // Older saves can be waiting for a roll after serving a partial term.
  const turnPhase = state => ['roll', 'move'].includes(state.phase) && confined(state, state.players[state.active])
    ? 'next' : state.phase;

  const events = ['神秘包裹', '意外發現', '秘密走廊', '臨時封鎖', '突擊搜查', '懸紅通告', '走錯通道', '巡邏阻截', '隨機封鎖', '就地封鎖'];
  const eventEffects = ['隨機獲得 1 件物資', '選擇 1 件物資', '前進 2 格並觸發新格',
    '下回合停一次', '可能失去 1 件物資', '可交一把鑰匙拘捕對手', '退後 2 格', '退後 2 格', '抽查 0–9 格', '可拘捕前方 1–3 格的一名對手'];

  function start(names, mode = 'normal') {
    if (names.length < 2 || names.length > 11) throw new RangeError('玩家人數須為 2–11');
    const state = {
      mode: mode === 'evil' ? 'evil' : 'normal',
      players: names.map((name, id) => ({
        id, name: String(name).trim().slice(0, 20) || '玩家' + String(id + 1).padStart(2, '0'),
        square: 1, steps: 0, materials: [0, 0, 0], skills: [0, 0, 0, 0, 0],
        jailed: mode === 'evil' ? 0 : false, place: 0, log: [],
      })),
      round: 1, active: 0, winners: [], deck: [], phase: 'roll', die: 0, bonus: 0,
      proactive: false, paused: false, championRound: 0, notice: '遊戲開始',
    };
    beginTurn(state, 0);
    state.notice = '遊戲開始';
    return state;
  }

  const total = counts => counts.reduce((sum, count) => sum + count, 0);
  const required = state => state.mode === 'evil' ? 2 : 1;
  const eligible = (state, player) => player.steps >= 20 && player.materials.every(n => n >= required(state));
  const playable = state => state.players.filter(player => !player.place);
  const surplus = (player, cost) => player.materials.flatMap((quantity, index) => quantity >= cost ? [index] : []);
  const whole = (number, min, max) => Number.isInteger(number) && number >= min && number <= max;
  const pick = (items, random) => items[Math.floor(random() * items.length)];

  function record(state, player, message, publicNotice = true) {
    player.log.push({ round: state.round, message });
    if (publicNotice) state.notice = player.name + ' · ' + message;
  }

  function reveal(state, kind, index, detail) {
    const card = { kind, index, detail };
    if (state.swapLanding) card.player = state.swapLanding.player;
    (state.reveals ??= []).push(card);
  }

  function checkWinner(state, player) {
    if (player.place || !eligible(state, player)) return;
    state.winners.push(player.id);
    player.place = state.winners.length;
    if (player.place === 1) state.championRound = state.round;
    record(state, player, player.place === 1 ? '🏆 冠軍！成功逃出' : '🏅 第 ' + player.place + ' 名');
  }

  const landingPlayer = state => state.swapLanding?.player ?? state.active;

  function finish(state, random) {
    state.phase = 'next';
    checkWinner(state, state.players[landingPlayer(state)]);
    if (!state.swapLanding) return;

    const { next, distance } = state.swapLanding;
    if (next !== undefined) {
      state.swapLanding = { player: next };
      resolveLanding(state, state.players[next], random, 0, -distance);
    } else {
      delete state.swapLanding;
      if (!state.players[state.active].place && !confined(state, state.players[state.active])) state.phase = 'roll';
    }
  }

  function offerRegularTrade(state, player, random) {
    if (surplus(player, 3).length) state.phase = 'trade';
    else finish(state, random);
  }

  function gainMaterial(state, player, index, log = true) {
    player.materials[index]++;
    reveal(state, 'material', index);
    if (log) record(state, player, '+1 ' + materials[index][0]);
  }

  function move(state, player, distance) {
    player.square = ((player.square - 1 + distance + 20) % 20) + 1;
    player.steps += Math.max(0, distance);
    record(state, player, (distance > 0 ? '+' : '') + distance + ' 格 → ' + player.square, false);
  }

  function draw(state, random) {
    if (!state.deck.length) {
      state.deck = state.mode === 'evil' ? [0, 1, 2, 3, 4, 5, 7, 8, 9] : [0, 1, 2, 3, 4, 5, 6, 7];
      for (let i = state.deck.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [state.deck[i], state.deck[j]] = [state.deck[j], state.deck[i]];
      }
    }
    return state.deck.pop();
  }

  function jail(state, player) {
    if (player.protected) return;
    const before = Number(player.jailed);
    player.jailed = state.mode === 'evil' ? before + 1 : true;
    recordJailChange(state, player, before);
  }

  function recordJailChange(state, player, before) {
    const terms = Number(player.jailed);
    if (terms === before) return;
    (state.jailChanges ??= []).push({
      after: state.landings?.length ?? 0, player: player.id, terms,
      status: terms > before ? '入獄' : terms === 0 ? '出獄' : '刑期減少',
    });
  }

  function serve(state, player) {
    const before = Number(player.jailed);
    player.jailed = state.mode === 'evil' ? Number(player.jailed) - 1 : false;
    player.protected = !player.jailed;
    recordJailChange(state, player, before);
  }

  function raid(state, random) {
    const count = Math.floor(random() * 10);
    const pool = board.map((_, index) => index + 1);
    const squares = [];
    while (squares.length < count) squares.push(pool.splice(Math.floor(random() * pool.length), 1)[0]);
    const caught = playable(state).filter(p => !p.protected && squares.includes(p.square));
    for (const p of caught) {
      jail(state, p);
      record(state, p, '隨機封鎖 · 禁閉累計 ' + p.jailed + ' 次', false);
    }
    const card = state.reveals.at(-1);
    card.squares = squares.sort((a, b) => a - b);
    card.detail = (count ? '抽中 ' + squares.join('、') + ' 格' : '抽中 0 格') +
      ' · ' + (caught.length ? caught.map(p => p.name).join('、') + ' 各加一次禁閉' : '無人入獄');
  }

  function nearby(state) {
    const square = state.players[landingPlayer(state)].square;
    return targets(state).filter(p => {
      const distance = (p.square - square + board.length) % board.length;
      return distance >= 1 && distance <= 3;
    });
  }

  function targets(state) {
    return playable(state).filter(p => p.id !== landingPlayer(state) && (state.mode === 'evil' || !p.jailed) && !p.protected);
  }

  function offerArrest(state, player) {
    if (player.materials[0] && targets(state).length) {
      state.phase = 'arrestOffer';
      return true;
    }
    const detail = player.materials[0] ? '沒有可拘捕的對手' : '缺少鑰匙，本次略過';
    record(state, player, detail);
    if (state.reveals.at(-1)?.index === 5 && state.reveals.at(-1)?.kind === 'event') state.reveals.at(-1).detail = detail;
    return false;
  }

  function resolveLanding(state, player, random, depth = 0, movement) {
    const landings = state.landings ??= [];
    if (depth) landings.at(-1).play = true;
    const landing = {
      player: player.id, square: player.square, from: state.reveals.length,
      play: Boolean(depth || state.swapLanding),
    };
    if (movement) landing.movement = movement;
    landings.push(landing);
    if (depth >= 8) {
      landing.detail = '連續事件已達上限';
      landing.to = landing.from;
      record(state, player, landing.detail);
      offerRegularTrade(state, player, random);
      return;
    }
    const distance = applyLanding(state, player, random, landing);
    landing.to = state.reveals.length;
    if (typeof distance === 'number') {
      move(state, player, distance);
      resolveLanding(state, player, random, depth + 1, distance);
    } else if (!distance) {
      offerRegularTrade(state, player, random);
    }
  }

  function applyLanding(state, player, random, landing) {
    const tile = boardFor(state.mode)[player.square - 1];
    if (tile === 'event') {
      const event = draw(state, random);
      state.turnEvents.push(events[event]);
      reveal(state, 'event', event);
      record(state, player, events[event]);
      switch (event) {
        case 0:
          gainMaterial(state, player, pick([0, 1, 2], random));
          break;
        case 1:
          state.phase = 'chooseMaterial';
          return true;
        case 2:
          return 2;
        case 3:
          jail(state, player);
          if (player.protected) state.reveals.at(-1).detail = '出獄保護生效';
          break;
        case 4: {
          const owned = [0, 1, 2].filter(i => player.materials[i]);
          if (!owned.length) break;
          const target = pick(owned, random);
          if (player.skills[2]) {
            state.pending = target;
            state.phase = 'protect';
            return true;
          }
          loseMaterial(state, player, target);
          break;
        }
        case 5:
          if (offerArrest(state, player)) return true;
          break;
        case 8:
          raid(state, random);
          break;
        case 9:
          if (nearby(state).length) {
            state.phase = 'nearby';
            return true;
          }
          state.reveals.at(-1).detail = '前方沒有可拘捕的對手';
          break;
        case 6:
        case 7:
          return -2;
      }
    }
    if (tile === 'material') gainMaterial(state, player, pick([0, 1, 2], random));
    if (tile === 'skill') {
      const skill = pick([0, 1, 2, 3, 4], random);
      if (total(player.skills) === 2) {
        reveal(state, 'draw', skill);
        state.pending = skill;
        state.phase = 'replace';
        record(state, player, '抽到 ' + skills[skill][0] + ' · 技能已滿');
        return true;
      }
      player.skills[skill]++;
      reveal(state, 'gainSkill', skill);
      record(state, player, '+1 ' + skills[skill][0]);
    }
    if (tile === 'post') {
      const offered = offerArrest(state, player);
      landing.detail = offered ? '可交一把鑰匙拘捕對手' :
        player.materials[0] ? '沒有可拘捕的對手' : '缺少鑰匙，本次略過';
      if (offered) return true;
    }
    if (tile === 'jail') {
      jail(state, player);
      const detail = player.protected ? '出獄保護生效' : '下回合禁閉';
      if (landing.play) reveal(state, 'jail', 0, detail);
      record(state, player, '🔒 ' + detail);
    }
    if (tile === 'exchange') {
      if (surplus(player, 2).length) {
        landing.detail = '可用多餘物資交換';
        state.phase = 'station';
        return true;
      }
      landing.detail = '沒有多餘物資';
      record(state, player, '交換站 · ' + landing.detail);
    }
  }

  function roll(state, player, random) {
    state.die = pick([1, 2, 3, 4, 5, 6], random);
    state.notice = '';
    record(state, player, '擲骰 · ' + state.die, false);
  }

  function settleMove(state, player, random) {
    const distance = state.die + state.bonus;
    move(state, player, distance);
    resolveLanding(state, player, random, 0, distance);
  }

  function loseMaterial(state, player, index) {
    player.materials[index]--;
    record(state, player, '−1 ' + materials[index][0]);
  }

  function beginTurn(state, active) {
    state.active = active;
    state.recoveryTurn = Boolean(state.players[active].protected && !state.players[active].jailed);
    state.die = 0;
    state.bonus = 0;
    state.proactive = false;
    state.turnEvents = [];
    state.reveals = [];
    state.landings = [];
    state.jailChanges = [];
    state.phase = state.players[active].jailed ? 'jail' : 'roll';
    state.notice = state.phase === 'jail' ? '🔒 本回合禁閉' : '';
  }

  function nextPlayer(state) {
    return playable(state).find(player => player.id > state.active) || playable(state)[0];
  }

  function canEnd(state) {
    if (!['roll', 'jail', 'next', 'roundEnd'].includes(state.phase) || state.paused) return false;
    const next = nextPlayer(state);
    return state.championRound !== state.round || state.phase === 'roundEnd' ||
      (state.phase === 'next' && (!next || next.id <= state.active));
  }

  function rankings(state) {
    const score = player => [total(player.materials.map(n => Math.min(n, required(state)))), Number(player.steps >= 20), total(player.skills), player.steps];
    return state.players.slice().sort((a, b) => {
      if (a.place || b.place) return (a.place || Infinity) - (b.place || Infinity);
      const first = score(a);
      const second = score(b);
      for (let i = 0; i < first.length; i++) {
        if (first[i] !== second[i]) return second[i] - first[i];
      }
      return a.id - b.id;
    });
  }

  function apply(previous, action, random = Math.random) {
    if (!previous) return previous;
    const state = JSON.parse(JSON.stringify(previous));
    const player = state.players[landingPlayer(state)];
    const phase = state.phase = turnPhase(state);
    const index = action.index;
    if (phase === 'ended') return previous;
    if (action.type === 'pause') {
      state.paused = !state.paused;
      return state;
    }
    if (state.paused) return previous;
    switch (action.type) {
      case 'roll':
        if (phase !== 'roll') return previous;
        roll(state, player, random);
        settleMove(state, player, random);
        break;
      case 'nearby': {
        if (phase !== 'nearby') return previous;
        const target = nearby(state).find(p => p.id === index);
        if (index !== -1 && !target) return previous;
        const detail = target ? target.name + ' 增加一次禁閉' : '略過拘捕';
        if (target) {
          jail(state, target);
          record(state, target, '被 ' + player.name + ' 就地封鎖', false);
        }
        reveal(state, 'nearbyResult', 9, detail);
        record(state, player, detail);
        offerRegularTrade(state, player, random);
        break;
      }
      case 'arrest': {
        const offer = phase === 'arrestOffer';
        if (!offer && (phase !== 'roll' || state.proactive || !player.skills[4])) return previous;
        if (offer && index === -1) {
          record(state, player, '略過拘捕');
          offerRegularTrade(state, player, random);
          break;
        }
        const target = targets(state).find(p => p.id === index);
        if (!target || (offer && !player.materials[0])) return previous;
        jail(state, target);
        const detail = target.name + ' 下回合禁閉';
        if (offer) {
          player.materials[0]--;
          reveal(state, 'arrest', 4, '交出鑰匙 · ' + detail);
        } else {
          player.skills[4]--;
          state.proactive = true;
          reveal(state, 'skill', 4, detail);
        }
        record(state, player, (offer ? '交出鑰匙 · ' : '使用拘捕令 · ') + detail);
        record(state, target, '被 ' + player.name + ' 拘捕', false);
        if (offer) offerRegularTrade(state, player, random);
        break;
      }
      case 'bonus':
        if (!['roll', 'move'].includes(phase) || state.proactive || !player.skills[0] || !whole(index, 1, 3)) return previous;
        if (phase === 'roll') roll(state, player, random);
        state.proactive = true;
        state.bonus = index;
        player.skills[0]--;
        reveal(state, 'skill', 0, '額外前進 ' + index + ' 格');
        record(state, player, '加速前進 +' + index, false);
        settleMove(state, player, random);
        break;
      case 'swap': {
        const target = state.players[index];
        if (phase !== 'roll' || state.proactive || !player.skills[3] || !target || target === player || target.place || confined(state, target) || target.square === player.square) return previous;
        const forward = (target.square - player.square + board.length) % board.length;
        const distance = forward <= board.length / 2 ? forward : forward - board.length;
        [player.square, target.square] = [target.square, player.square];
        state.proactive = true;
        player.skills[3]--;
        reveal(state, 'skill', 3, '與 ' + target.name + ' 交換位置');
        record(state, player, '位置交換 ↔ ' + target.name);
        record(state, target, '與 ' + player.name + ' 交換位置', false);
        state.swapLanding = { player: player.id, next: target.id, distance };
        resolveLanding(state, player, random, 0, distance);
        break;
      }
      case 'move':
        if (phase !== 'move') return previous;
        settleMove(state, player, random);
        break;
      case 'bail':
        if (phase !== 'jail' || !whole(index, 0, 2) || !player.materials[index]) return previous;
        player.materials[index]--;
        serve(state, player);
        state.phase = player.jailed ? 'next' : 'roll';
        record(state, player, '交出' + materials[index][0] + (player.jailed ? '保釋 · 本回合留在原格' : '保釋 · 可前進'));
        break;
      case 'jail':
        if (phase !== 'jail' || (action.use && !player.skills[1])) return previous;
        serve(state, player);
        if (action.use) {
          player.skills[1]--;
          state.phase = player.jailed ? 'next' : 'roll';
          reveal(state, 'skill', 1, player.jailed ? '尚有刑期，本回合留在原格' : '清除最後一次禁閉，可前進');
          record(state, player, '使用逃離禁閉');
        } else {
          record(state, player, '🔒 停一回合');
          finish(state, random);
        }
        break;
      case 'material':
        if (phase !== 'chooseMaterial' || !whole(index, 0, 2)) return previous;
        gainMaterial(state, player, index);
        offerRegularTrade(state, player, random);
        break;
      case 'protect':
        if (phase !== 'protect') return previous;
        if (action.use) {
          player.skills[2]--;
          reveal(state, 'skill', 2, '保住 ' + materials[state.pending][0]);
          record(state, player, '使用保護物資');
        } else {
          loseMaterial(state, player, state.pending);
        }
        offerRegularTrade(state, player, random);
        break;
      case 'replace':
        if (phase !== 'replace') return previous;
        if (index === -1) {
          record(state, player, '放棄 ' + skills[state.pending][0]);
        } else {
          if (!whole(index, 0, 4) || !player.skills[index]) return previous;
          player.skills[index]--;
          player.skills[state.pending]++;
          const draw = state.reveals?.at(-1);
          if (draw?.kind === 'draw') draw.kind = 'gainSkill';
          else reveal(state, 'gainSkill', state.pending);
          record(state, player, skills[index][0] + ' → ' + skills[state.pending][0]);
        }
        offerRegularTrade(state, player, random);
        break;
      case 'trade': {
        if (phase !== 'trade' && phase !== 'station') return previous;
        const cost = phase === 'trade' ? 3 : 1;
        if (action.from !== undefined) {
          if (!surplus(player, phase === 'trade' ? cost : 2).includes(action.from) || !whole(index, 0, 2) || action.from === index) return previous;
          player.materials[action.from] -= cost;
          gainMaterial(state, player, index, false);
          record(state, player, cost + ' ' + materials[action.from][0] + ' → 1 ' + materials[index][0]);
        }
        if (phase === 'station') offerRegularTrade(state, player, random);
        else finish(state, random);
        break;
      }
      case 'next': {
        if (phase !== 'next' && phase !== 'roundEnd') return previous;
        const next = nextPlayer(state);
        if (!next || (state.winners.length >= 3 && next.id <= state.active)) {
          state.phase = 'ended';
          break;
        }
        if (next.id <= state.active) {
          if (state.championRound === state.round && phase !== 'roundEnd') {
            state.phase = 'roundEnd';
            break;
          }
          state.round++;
        }
        if (state.recoveryTurn) player.protected = false;
        beginTurn(state, next.id);
        break;
      }
      case 'edit': {
        const target = state.players[index];
        const data = action.data;
        if (!target || !['roll', 'jail', 'next', 'roundEnd'].includes(phase)
          || !whole(data.square, 1, 20) || !whole(data.steps, 0, 100000)
          || (state.mode === 'evil' ? !whole(data.jailed, 0, Number.MAX_SAFE_INTEGER) : typeof data.jailed !== 'boolean')
          || data.materials.length !== 3 || !data.materials.every(n => whole(n, 0, 1000))
          || data.skills.length !== 5 || !data.skills.every(n => whole(n, 0, 2)) || total(data.skills) > 2) return previous;
        const before = target.square + '格／' + target.steps + '步／物資 ' + target.materials.join('/') +
          '／技能 ' + target.skills.join('/') + '／禁閉 ' + Number(target.jailed);
        const oldTerms = Number(target.jailed);
        Object.assign(target, data);
        recordJailChange(state, target, oldTerms);
        if (state.mode === 'evil' && target.jailed) target.protected = false;
        const after = target.square + '格／' + target.steps + '步／物資 ' + target.materials.join('/') +
          '／技能 ' + target.skills.join('/') + '／禁閉 ' + Number(target.jailed);
        record(state, target, '主持修正 · ' + before + ' → ' + after, false);
        checkWinner(state, target);
        if (index === state.active && (phase === 'jail' || phase === 'roll')) {
          state.phase = target.place ? 'next' : target.jailed ? 'jail' : 'roll';
        }
        break;
      }
      case 'end':
        if (!canEnd(state)) return previous;
        state.phase = 'ended';
        break;
      default:
        return previous;
    }
    return state;
  }

  function publicView(state) {
    if (!state) return null;
    const { round, active, phase, paused, notice, winners, turnEvents, reveals = [], landings = [] } = state;
    const players = state.players.map(({ id, name, square, steps, materials, jailed, place }) =>
      ({ id, name, square, steps, materials, jailed, place }));
    const ranks = phase === 'ended' ? rankings(state).map(player => player.id) : [];
    const waitingSwap = state.swapLanding?.next === undefined ? undefined : {
      player: state.swapLanding.next,
      square: landings.find(landing => landing.player === active)?.square ?? players[state.swapLanding.next].square,
    };
    return { mode: state.mode, jailChanges: state.jailChanges ?? [], round, active, phase, paused, notice, winners, turnEvents, reveals, landings, players, ranks,
      landing: state.swapLanding?.player, waitingSwap };

  }

  const game = { materials, skills, tiles, board, boardFor, confined, turnPhase, events, eventEffects, start, apply, total, surplus, targets, nearby, rankings, nextPlayer, canEnd, publicView };
  if (typeof module === 'object' && module.exports) module.exports = game;
  else root.PrisonGame = game;
})(globalThis);
