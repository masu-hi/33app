import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rewardsSource = readFileSync(
  new URL("../assets/js/sugoroku_rewards.js", import.meta.url),
  "utf8",
);
const rewardsUrl = `data:text/javascript,${encodeURIComponent(rewardsSource)}`;
const rewards = await import(rewardsUrl);
const progressSource = readFileSync(
  new URL("../assets/js/sugoroku_progress.js", import.meta.url),
  "utf8",
).replace('"./sugoroku_rewards.js"', JSON.stringify(rewardsUrl));
const { createProgressService } = await import(
  `data:text/javascript,${encodeURIComponent(progressSource)}`
);

const backend = () => {
  const accounts = new Map();
  let failWrites = false;
  let queue = Promise.resolve();
  const repository = (uid) => ({
    read: async () => structuredClone(accounts.get(uid)?.state ?? null),
    transact(update) {
      const operation = queue.then(() => {
        const saved = accounts.get(uid) || { state: null, receipts: [] };
        const change = update(structuredClone(saved.state));
        if (change.state) {
          if (failWrites) throw new Error("通信失敗");
          accounts.set(uid, {
            state: structuredClone(change.state),
            receipts: [...saved.receipts, ...(change.receipt ? [change.receipt] : [])],
          });
        }
        return structuredClone(change.result);
      });
      queue = operation.catch(() => {});
      return operation;
    },
  });
  return {
    accounts,
    repository,
    fail: () => {
      failWrites = true;
    },
  };
};
const course = { id: "test_course", goalPosition: 12 };
const options = {
  weights: [1, 1, 1, 1],
  random: () => 0,
  now: () => new Date("2026-12-21T01:00:00Z"),
};

test("1〜15回の報酬は200・100・50円、その後2回ごとに送料無料・ランダム", () => {
  assert.deepEqual(
    Array.from({ length: 15 }, (_, index) => rewards.goalRewardPlan(index + 1)),
    [
      { mode: "fixed", couponType: "discount_200" },
      { mode: "fixed", couponType: "discount_100" },
      { mode: "fixed", couponType: "discount_50" },
      { mode: "none", couponType: null },
      { mode: "fixed", couponType: "free_shipping" },
      { mode: "none", couponType: null },
      { mode: "random", couponType: null },
      { mode: "none", couponType: null },
      { mode: "random", couponType: null },
      { mode: "none", couponType: null },
      { mode: "random", couponType: null },
      { mode: "none", couponType: null },
      { mode: "random", couponType: null },
      { mode: "none", couponType: null },
      { mode: "random", couponType: null },
    ],
  );
});

test("確率未設定では勝手に抽選せず、指定された重みと境界で4種類を選ぶ", () => {
  assert.throws(() => rewards.createGoalReceipt(7, options.now()), /抽選確率/);
  for (const [random, expected] of [
    [0, "discount_200"],
    [0.25, "discount_100"],
    [0.5, "discount_50"],
    [0.75, "free_shipping"],
  ]) {
    assert.equal(
      rewards.drawCoupon([1, 1, 1, 1], () => random),
      expected,
    );
  }
  assert.equal(
    rewards.drawCoupon([0, 0, 0, 10], () => 0),
    "free_shipping",
  );
  assert.throws(() => rewards.drawCoupon([0, 0, 0, 0]), /抽選確率/);
  assert.throws(() => rewards.drawCoupon([1, -1, 1, 1]), /抽選確率/);
  assert.throws(() => rewards.drawCoupon([1, 1, 1, 1], () => 1), /抽選結果/);
});

test("期限は日本時間で獲得から2年、閏日なら2月28日", () => {
  assert.equal(rewards.couponExpiry("2026-12-21T01:02:03.004Z"), "2028-12-21T01:02:03.004Z");
  assert.equal(rewards.couponExpiry("2024-02-28T16:00:00Z"), "2026-02-27T16:00:00.000Z");
});

test("再読み込み・別端末でも同じ会員の現在地と無料振り状態を復元し、他会員と分ける", async () => {
  const server = backend();
  const first = createProgressService(server.repository("alice"), options);
  assert.equal(await first.load(), null);
  let state = await first.initialize(course);
  state = await first.savePosition({ position: 4, freeRoll: true }, state.revision);
  const second = createProgressService(server.repository("alice"), options);
  assert.deepEqual(await second.initialize({ id: "ignored", goalPosition: 100 }), state);
  assert.deepEqual(await second.load(), state);
  const other = createProgressService(server.repository("bob"), options);
  assert.equal(await other.load(), null);
});

test("古い画面の上書きを拒否し、通信失敗で保存済みの進行を消さない", async () => {
  const server = backend();
  const game = createProgressService(server.repository("alice"), options);
  await game.initialize(course);
  await game.savePosition({ position: 4, freeRoll: false }, 0);
  await assert.rejects(game.savePosition({ position: 5, freeRoll: false }, 0), {
    code: "sugoroku/conflict",
  });
  server.fail();
  await assert.rejects(game.savePosition({ position: 5, freeRoll: false }, 1), /通信失敗/);
  assert.equal((await game.load()).position, 4);
});

test("超過の目はゴールで止まり、同時受取・再読み込みでも報酬は1回だけ保存する", async () => {
  const server = backend();
  const game = createProgressService(server.repository("alice"), options);
  let state = await game.initialize(course);
  await assert.rejects(game.completeGoal(state.round, state.revision), /まだゴール/);
  state = await game.savePosition({ position: 15, freeRoll: false }, state.revision);
  assert.equal(state.position, 12);
  const [first, second] = await Promise.all([
    game.completeGoal(state.round, state.revision),
    game.completeGoal(state.round, state.revision),
  ]);
  assert.deepEqual(first, second);
  assert.equal(first.receipt.couponType, "discount_200");
  assert.equal(server.accounts.get("alice").receipts.length, 1);
  const reloaded = createProgressService(server.repository("alice"), options);
  assert.deepEqual(await reloaded.completeGoal(state.round, state.revision), first);
  state = await game.startNextRound(first.state.revision);
  assert.equal(state.position, 0);
  assert.equal(state.goalCount, 1);
  assert.equal(state.round, 2);
  await assert.rejects(game.completeGoal(1, first.state.revision), { code: "sugoroku/conflict" });
});

test("報酬のない回もゴール数を保存し、次の周回へ進める", async () => {
  const server = backend();
  const game = createProgressService(server.repository("alice"), options);
  let state = await game.initialize(course);
  const actual = [];
  for (let count = 1; count <= 9; count += 1) {
    state = await game.savePosition({ position: 12, freeRoll: false }, state.revision);
    const result = await game.completeGoal(state.round, state.revision);
    actual.push(result.receipt.couponType);
    state = await game.startNextRound(result.state.revision);
  }
  assert.deepEqual(actual, [
    "discount_200",
    "discount_100",
    "discount_50",
    null,
    "free_shipping",
    null,
    "discount_200",
    null,
    "discount_200",
  ]);
  assert.equal(state.goalCount, 9);
});

test("確率未確定のゴールで失敗しても回数や報酬を失わず、設定後に再試行できる", async () => {
  const server = backend();
  const prepared = createProgressService(server.repository("alice"), options);
  let state = await prepared.initialize(course);
  for (let count = 1; count <= 6; count += 1) {
    state = await prepared.savePosition({ position: 12, freeRoll: false }, state.revision);
    const result = await prepared.completeGoal(state.round, state.revision);
    state = await prepared.startNextRound(result.state.revision);
  }
  state = await prepared.savePosition({ position: 12, freeRoll: false }, state.revision);
  const unconfigured = createProgressService(server.repository("alice"));
  await assert.rejects(unconfigured.completeGoal(state.round, state.revision), /抽選確率/);
  assert.equal((await prepared.load()).goalCount, 6);
  assert.equal((await prepared.completeGoal(state.round, state.revision)).state.goalCount, 7);
});

test("不正な進行・未ゴールでの周回変更は保存しない", async () => {
  const server = backend();
  const game = createProgressService(server.repository("alice"), options);
  await assert.rejects(game.initialize({ id: "no_length" }), /ゴールの位置/);
  await game.initialize(course);
  await assert.rejects(game.savePosition({ position: -1, freeRoll: false }, 0), /現在地/);
  await assert.rejects(game.startNextRound(0), /まだ完了/);
  server.accounts.get("alice").state.goalCount = 100;
  await assert.rejects(game.load(), /一致しません/);
  assert.equal(server.accounts.get("alice").state.goalCount, 100);
});
