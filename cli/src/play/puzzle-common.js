'use strict';

/**
 * Peças comuns dos puzzles diários (Faróis, Equilíbrio, Trilha): número do dia,
 * relógio m:ss, nota em emoji e a mensagem para compartilhar. Puro e determinístico:
 * nada aqui lê relógio, rede ou conteúdo do usuário.
 */

const EPOCH = Date.UTC(2026, 0, 1); // #1 = 2026-01-01

/** Número do puzzle do dia (1 = 2026-01-01). */
function puzzleNumber(date) {
  const [y, m, d] = String(date).split('-').map(Number);
  return Math.max(1, Math.round((Date.UTC(y, m - 1, d) - EPOCH) / 86_400_000) + 1);
}

/** 72_000 → "1:12" */
function clock(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * Três quadradinhos: 🟩 cumprido, 🟨 não. Sem dicas · sem erros · dentro do tempo-alvo.
 * @param {{hints:number, mistakes:number, ms:number, parMs:number}} o
 */
function rating({ hints, mistakes, ms, parMs }) {
  return [hints === 0, mistakes === 0, ms <= parMs].map((ok) => (ok ? '🟩' : '🟨')).join('');
}

/** "MeshAd Faróis #37 · 1:12 🟩🟩🟨" — texto puro, sem link nem id. */
function shareLine(name, date, o) {
  return `MeshAd ${name} #${puzzleNumber(date)} · ${clock(o.ms)} ${rating(o)}`;
}

/** Pontos locais (nunca viram dinheiro): 1000 menos tempo, dicas e erros; mínimo 100. */
function pointsFor({ ms, hints, mistakes }) {
  return Math.max(100, 1000 - Math.floor(ms / 1000) * 3 - hints * 120 - mistakes * 40);
}

module.exports = { puzzleNumber, clock, rating, shareLine, pointsFor };

/** Fisher–Yates com o rng da seed: mesma ordem em qualquer máquina/versão do Node (sort com comparador aleatório não garante). */
function shuffle(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = rng.int(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

module.exports.shuffle = shuffle;
