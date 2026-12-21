import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const rewardSource = readFileSync(
  new URL("../assets/js/sugoroku_rewards.js", import.meta.url),
  "utf8",
);
const rewardUrl = `data:text/javascript,${encodeURIComponent(rewardSource)}`;
const progressSource = readFileSync(
  new URL("../assets/js/sugoroku_progress.js", import.meta.url),
  "utf8",
).replace('"./sugoroku_rewards.js"', JSON.stringify(rewardUrl));
const { createProgressService } = await import(
  `data:text/javascript,${encodeURIComponent(progressSource)}`
);
const firebaseSource = readFileSync(
  new URL("../assets/js/firebase_sugoroku_progress.js", import.meta.url),
  "utf8",
)
  .replace(/import[\s\S]*?from\s+"[^"]+";/g, "")
  .replace(/export /g, "");

const backend = () => {
  const documents = new Map();
  const versions = new Map();
  let failWrites = false;
  const snapshot = (path) => {
    const value = structuredClone(documents.get(path));
    return { exists: () => value !== undefined, data: () => value };
  };
  const device = (uid) => {
    const auth = { currentUser: { uid } };
    const session = new Map([["activeUserId", uid]]);
    const api = vm.runInNewContext(`${firebaseSource}\n({ openSugorokuProgress })`, {
      createProgressService,
      auth,
      db: {},
      sessionStorage: { getItem: (key) => session.get(key) },
      waitForUser: async () => auth.currentUser,
      doc: (db, ...parts) => parts.join("/"),
      getDoc: async (path) => snapshot(path),
      runTransaction: async (db, update) => {
        for (let retry = 0; retry < 10; retry += 1) {
          const reads = new Map();
          const writes = new Map();
          const result = await update({
            get: async (path) => {
              assert.equal(writes.size, 0);
              reads.set(path, versions.get(path) || 0);
              return snapshot(path);
            },
            set: (path, value) => writes.set(path, structuredClone(value)),
          });
          if ([...reads].some(([path, revision]) => revision !== (versions.get(path) || 0)))
            continue;
          if (failWrites && writes.size) throw new Error("通信失敗");
          for (const [path, value] of writes) {
            documents.set(path, value);
            versions.set(path, (versions.get(path) || 0) + 1);
          }
          return result;
        }
        throw new Error("再試行が上限に達しました。");
      },
    });
    return {
      open: (options) => api.openSugorokuProgress(options),
      switchUser: (next) => {
        auth.currentUser = next ? { uid: next } : null;
        session.set("activeUserId", next);
      },
    };
  };
  return {
    documents,
    device,
    fail: () => {
      failWrites = true;
    },
  };
};
const course = { id: "test_course", goalPosition: 12 };

test("Firebaseで同じ会員の進行を復元し、別の会員の保存先と分離する", async () => {
  const server = backend();
  const first = await server.device("alice").open();
  const second = await server.device("alice").open();
  const bob = await server.device("bob").open();
  await Promise.all([first.initialize(course), second.initialize(course)]);
  await first.savePosition({ position: 4, freeRoll: true }, 0);
  assert.equal((await second.load()).position, 4);
  assert.equal((await second.load()).freeRoll, true);
  assert.equal(await bob.load(), null);
  await bob.initialize(course);
  assert.equal((await bob.load()).position, 0);
});

test("Firebaseの競合再試行でもゴール数と報酬履歴は1件だけ増える", async () => {
  const server = backend();
  const first = await server.device("alice").open();
  const second = await server.device("alice").open();
  await first.initialize(course);
  const arrived = await first.savePosition({ position: 15, freeRoll: false }, 0);
  const [one, two] = await Promise.all([
    first.completeGoal(1, arrived.revision),
    second.completeGoal(1, arrived.revision),
  ]);
  assert.deepEqual(one, two);
  assert.equal((await first.load()).goalCount, 1);
  const history = [...server.documents.keys()].filter((key) => key.includes("/sugorokuGoals/"));
  assert.equal(history.length, 1);
  assert.equal(server.documents.get(history[0]).couponType, "discount_200");
});

test("別端末の古い位置更新を拒否し、通信失敗ではゴール数も履歴も増やさない", async () => {
  const server = backend();
  const game = await server.device("alice").open();
  await game.initialize(course);
  await game.savePosition({ position: 12, freeRoll: false }, 0);
  await assert.rejects(game.savePosition({ position: 1, freeRoll: false }, 0), {
    code: "sugoroku/conflict",
  });
  server.fail();
  await assert.rejects(game.completeGoal(1, 1), /通信失敗/);
  assert.equal((await game.load()).goalCount, 0);
  assert.equal(
    [...server.documents.keys()].some((key) => key.includes("/sugorokuGoals/")),
    false,
  );
});

test("ログアウト・会員切替後の古い保存オブジェクトは読み書きしない", async () => {
  const server = backend();
  const device = server.device("alice");
  const game = await device.open();
  await game.initialize(course);
  device.switchUser("bob");
  await assert.rejects(game.load(), /ログイン状態/);
  await assert.rejects(game.savePosition({ position: 2, freeRoll: false }, 0), /ログイン状態/);
  assert.equal(server.documents.get("users/alice/sugorokuProgress/current").position, 0);
  device.switchUser(null);
  await assert.rejects(device.open(), /ログイン状態/);
});
