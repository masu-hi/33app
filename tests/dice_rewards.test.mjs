import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rewardsSource = readFileSync(
  new URL("../assets/js/dice_rewards.js", import.meta.url),
  "utf8",
);
const rewards = await import(`data:text/javascript,${encodeURIComponent(rewardsSource)}`);
const firebaseSource = readFileSync(
  new URL("../assets/js/firebase_dice.js", import.meta.url),
  "utf8",
)
  .replace(/import[\s\S]*?from\s+"[^"]+";/g, "")
  .replace(/import "[^"]+";/g, "")
  .replace(/export /g, "");

const walletFixture = () => {
  const store = new Map();
  const versions = new Map();
  const user = { uid: "alice", email: "alice@example.com" };
  const snapshot = (path) => {
    const data = store.has(path) ? structuredClone(store.get(path)) : undefined;
    return { exists: () => data !== undefined, data: () => data };
  };
  const api = vm.runInNewContext(`${firebaseSource}\n({ claimDailyDiceReward })`, {
    auth: { currentUser: user },
    db: {},
    sessionStorage: { getItem: () => user.uid },
    waitForUser: async () => user,
    japanDateParts: rewards.japanDateParts,
    doc: (db, ...parts) => parts.join("/"),
    serverTimestamp: () => "server-time",
    onSnapshot() {},
    runTransaction: async (db, callback) => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const reads = new Map();
        const writes = new Map();
        const result = await callback({
          get: async (path) => {
            reads.set(path, versions.get(path) || 0);
            return snapshot(path);
          },
          set: (path, data, options = {}) => writes.set(path, { data, options }),
        });
        if ([...reads].some(([path, version]) => version !== (versions.get(path) || 0))) continue;
        for (const [path, { data, options }] of writes) {
          const next = options.merge && store.has(path) ? { ...store.get(path), ...data } : data;
          store.set(path, structuredClone(next));
          versions.set(path, (versions.get(path) || 0) + 1);
        }
        return result;
      }
      throw new Error("Transaction contention");
    },
  });
  return { api, store };
};

test("レンタル報酬は商品種別と数量で計算し、セット内商品分を加算しない", () => {
  assert.equal(rewards.diceRewardForOrder({ productId: "penlight", quantity: 2 }), 2);
  assert.equal(rewards.diceRewardForOrder({ productId: "fan", quantity: 3 }), 6);
  assert.equal(rewards.diceRewardForOrder({ productId: "binoculars", quantity: 2 }), 10);
  assert.equal(rewards.diceRewardForOrder({ productId: "bag", quantity: 1 }), 1);
  assert.equal(rewards.diceRewardForOrder({ productId: "set", quantity: 1 }), 7);
  assert.equal(rewards.diceRewardForOrder({ productId: "set", quantity: 2 }), 14);
  assert.equal(rewards.diceRewardForOrder({ productId: "unknown", quantity: 1 }), 0);
  assert.throws(() => rewards.diceRewardForOrder({ productId: "fan", quantity: 0 }));
});

test("ログイン報酬の日付境界は日本時間で判定する", () => {
  assert.deepEqual(rewards.japanDateParts(new Date("2026-12-20T14:59:59Z")), {
    year: 2026,
    month: 12,
    day: 20,
  });
  assert.deepEqual(rewards.japanDateParts(new Date("2026-12-20T15:00:00Z")), {
    year: 2026,
    month: 12,
    day: 21,
  });
});

test("日本時間の日付でログイン報酬を1日1回だけ付与する", async () => {
  const { api, store } = walletFixture();
  const first = await api.claimDailyDiceReward();
  const second = await api.claimDailyDiceReward();

  assert.equal(first.claimed, true);
  assert.equal(first.balance, 1);
  assert.equal(second.claimed, false);
  assert.equal(second.balance, 1);
  assert.equal(store.get("users/alice/diceWallet/current").balance, 1);
});

test("同時ログインでも同じ日の報酬を重複付与しない", async () => {
  const { api, store } = walletFixture();
  const claims = await Promise.all([api.claimDailyDiceReward(), api.claimDailyDiceReward()]);

  assert.equal(claims.filter((claim) => claim.claimed).length, 1);
  assert.equal(store.get("users/alice/diceWallet/current").balance, 1);
});
