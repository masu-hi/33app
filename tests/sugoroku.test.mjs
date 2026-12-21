import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { getGoalReward } from "../assets/js/sugoroku_rewards.js";

const source = readFileSync(new URL("../assets/js/sugoroku.js", import.meta.url), "utf8").replace(
  'import { getGoalReward } from "./sugoroku_rewards.js";\n',
  "",
);

const fixture = (randomValues, initialProgress = { goalCount: 0, coupons: [] }) => {
  const elements = new Map();
  const events = [];
  const errors = [];
  const windowListeners = {};
  const mapMessages = [];
  const storage = new Map([["sugorokuProgress", JSON.stringify(initialProgress)]]);

  class Element {
    constructor(tagName = "div", selector = "") {
      this.tagName = tagName.toUpperCase();
      this.selector = selector;
      this.listeners = {};
      this.style = {};
      this.hidden = false;
      this.disabled = false;
      this.attributes = new Map();
      const classes = new Set();
      this.classList = {
        add: (name) => classes.add(name),
        remove: (name) => classes.delete(name),
      };
    }
    set textContent(value) {
      this.text = String(value);
      if (this.selector === "[data-message]" || this.selector === "[data-position]") {
        events.push({ selector: this.selector, text: this.text });
      }
    }
    get textContent() {
      return this.text || "";
    }
    addEventListener(name, handler) {
      this.listeners[name] = handler;
    }
    setAttribute(name, value) {
      this.attributes.set(name, value);
    }
    removeAttribute(name) {
      this.attributes.delete(name);
    }
    showModal() {
      this.open = true;
    }
    close() {
      this.open = false;
    }
    focus() {}
    append() {}
    replaceChildren() {}
    animate(frames) {
      if (this.selector === "[data-track]") {
        events.push({ selector: this.selector, transform: frames.at(-1).transform });
      }
      return { finished: Promise.resolve(), cancel() {} };
    }
  }

  const get = (selector) => {
    if (!elements.has(selector)) elements.set(selector, new Element("div", selector));
    return elements.get(selector);
  };
  const random = Object.create(Math);
  const values = [...randomValues];
  random.random = () => {
    assert.ok(values.length, "想定外の抽選が発生していない");
    return values.shift();
  };
  get("[data-map-frame]").contentWindow = {
    postMessage: (data, origin) => mapMessages.push({ data, origin }),
  };
  vm.runInNewContext(source, {
    document: { querySelector: get, createElement: (tag) => new Element(tag) },
    window: {
      matchMedia: () => ({ matches: false }),
      setTimeout: (handler) => queueMicrotask(handler),
      addEventListener: (name, handler) => {
        windowListeners[name] = handler;
      },
      dispatchEvent: () => true,
      location: { origin: "https://example.test" },
      userStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
    },
    CustomEvent: class CustomEvent {
      constructor(type) {
        this.type = type;
      }
    },
    Math: random,
    getGoalReward,
    console: { error: (...args) => errors.push(args) },
  });
  events.length = 0;
  return {
    get,
    events,
    errors,
    mapMessages,
    storage,
    windowListeners,
    roll: () => get("[data-roll]").listeners.click(),
    messages: () =>
      events.filter((event) => event.selector === "[data-message]").map((event) => event.text),
    positions: () =>
      events.filter((event) => event.selector === "[data-position]").map((event) => event.text),
  };
};

const reachGoal = async (game) => {
  await game.roll();
  await game.roll();
  await game.roll();
  game.get("[data-skip-mission]").listeners.click();
  await game.roll();
  await game.roll();
  await game.roll();
  await game.roll();
};

test("独立した全体マップに現在地を渡し、マップ自身からの終了要求だけを受け付ける", async () => {
  const game = fixture([0.6, 0]);
  await game.roll();
  game.get("[data-open-map]").listeners.click();
  const snapshot = game.mapMessages.at(-1);
  assert.equal(snapshot.origin, "https://example.test");
  assert.equal(snapshot.data.state.position, 4);
  assert.equal(snapshot.data.state.tiles[5].type, "mission");
  assert.equal(game.get("[data-map-dialog]").open, true);
  game.windowListeners.message({
    origin: "https://other.test",
    source: game.get("[data-map-frame]").contentWindow,
    data: { type: "sugoroku:map-close" },
  });
  assert.equal(game.get("[data-map-dialog]").open, true);
  game.windowListeners.message({
    origin: "https://example.test",
    source: game.get("[data-map-frame]").contentWindow,
    data: { type: "sugoroku:map-close" },
  });
  assert.equal(game.get("[data-map-dialog]").open, false);
  assert.equal(game.get("[data-position]").textContent, "4マス目");
  assert.equal(game.get("[data-stock-count]").textContent, "19");
});

test("全文表示後に指定数だけ進み・戻り、再訪した移動先の効果も順に発生する", async () => {
  // 2へ到着 → 1進んで3 → 1戻って2 → 2進んで4。
  const game = fixture([0.2, 0, 0, 0.4, 0]);
  await game.roll();
  assert.deepEqual(game.errors, []);
  assert.equal(game.get("[data-position]").textContent, "4マス目");
  assert.equal(game.get("[data-stock-count]").textContent, "19");
  assert.deepEqual(game.messages(), [
    "何が出るかな…？",
    "信号がちょうど青に！足取りも軽やか♪\n１マス進む",
    "ぬいのお洋服を忘れちゃった！\n１マスもどる",
    "推し友が近道を教えてくれた！\n２マス進む",
    "ひと休みしながら、推し活を楽しもう♪",
  ]);
  const fullText = game.events.findIndex((event) => event.text?.endsWith("１マス進む"));
  const followingMovement = game.events.findIndex((event) => event.text === "3マス目");
  assert.ok(fullText < followingMovement);
  assert.ok(
    game.events.some((event) => event.transform === "translateX(calc(1 * var(--tile-step)))"),
  );
  assert.ok(
    game.events.some((event) => event.transform === "translateX(calc(-1 * var(--tile-step)))"),
  );
});

test("3マス戻る文章なら実際に3マス戻り、スタートより前へ進まない", async () => {
  const game = fixture([0.4, 0.99, 0]);
  await game.roll();
  assert.deepEqual(game.errors, []);
  assert.deepEqual(game.positions(), [
    "スタート",
    "1マス目",
    "2マス目",
    "3マス目",
    "2マス目",
    "1マス目",
    "スタート",
  ]);
  assert.ok(game.messages().includes("反対方向の電車に乗っちゃった！\n３マスもどる"));
});

test("スタートへは1マスずつ戻り、通過した無料マスの効果を発生させない", async () => {
  const game = fixture([0.99, 0, 0, 0, 0]);
  await game.roll();
  assert.equal(game.get("[data-roll-label]").textContent, "もう一度振る");
  await game.roll();
  assert.deepEqual(game.errors, []);
  assert.equal(game.get("[data-stock-count]").textContent, "19");
  assert.equal(game.get("[data-position]").textContent, "スタート");
  assert.deepEqual(game.positions().slice(-8), [
    "7マス目",
    "6マス目",
    "5マス目",
    "4マス目",
    "3マス目",
    "2マス目",
    "1マス目",
    "スタート",
  ]);
  assert.equal(
    game.messages().filter((message) => message.includes("もう一度サイコロを振る")).length,
    1,
  );
});

test("効果で移動した先がミッションなら選択ボタンを出し、選択まで追加操作を防ぐ", async () => {
  const game = fixture([0.2, 0.99, 0]);
  await game.roll();
  assert.deepEqual(game.errors, []);
  assert.equal(game.get("[data-position]").textContent, "5マス目");
  assert.equal(game.get("[data-mission-actions]").hidden, false);
  assert.equal(game.get("[data-roll]").disabled, true);
  assert.equal(
    game.get("[data-mission-task]").textContent,
    "今日は推し色さがし♪\n身の回りの推し色を撮影しよう！",
  );
  await game.roll();
  assert.equal(game.get("[data-stock-count]").textContent, "19");
  game.get("[data-skip-mission]").listeners.click();
  assert.equal(game.get("[data-roll]").disabled, false);
});

test("移動と効果が終わるまで連打してもサイコロ消費と移動が重複しない", async () => {
  const game = fixture([0.6, 0]);
  const first = game.roll();
  await game.roll();
  await first;
  assert.deepEqual(game.errors, []);
  assert.equal(game.get("[data-stock-count]").textContent, "19");
  assert.equal(game.get("[data-position]").textContent, "4マス目");
});

test("45マス目に到着すると累計1回目のクーポンを一度だけ保存して獲得演出を表示する", async () => {
  const game = fixture(Array(16).fill(0.99));

  await reachGoal(game);

  assert.deepEqual(game.errors, []);
  assert.equal(game.get("[data-goal-reward-dialog]").open, true);
  assert.equal(game.get("[data-goal-label]").textContent, "1回目のゴール報酬");
  assert.equal(game.get("[data-goal-reward]").textContent, "200円引きクーポン");
  assert.equal(game.get("[data-coupon-count]").textContent, "1");
  assert.equal(game.get("[data-position]").textContent, "スタート");
  game.get("[data-open-coupons]").listeners.click();
  assert.equal(game.get("[data-coupon-dialog]").open, true);
  assert.equal(game.get("[data-goal-count-summary]").textContent, "累計ゴール回数：1回");
  assert.deepEqual(JSON.parse(game.storage.get("sugorokuProgress")), {
    goalCount: 1,
    coupons: [{ type: "discount_200", label: "200円引き", goalCount: 1 }],
  });
  assert.deepEqual(JSON.parse(game.storage.get("appNotifications")), [
    {
      id: "sugoroku-coupon-1",
      source: "local",
      category: "info",
      isRead: false,
      title: "クーポンを獲得しました",
      message:
        "すごろくのゴール報酬として、200円引きクーポンを獲得しました。クーポンBOXでご確認ください。",
      createdAt: JSON.parse(game.storage.get("appNotifications"))[0].createdAt,
      sugorokuGoalCount: 1,
    },
  ]);
  game.get("[data-goal-reward-close]").listeners.click();
  assert.equal(game.get("[data-goal-reward-dialog]").open, false);
});

test("クーポンなしのゴールでも累計回数を保存し、獲得演出は表示しない", async () => {
  const game = fixture(Array(16).fill(0.99), {
    goalCount: 3,
    coupons: [{ type: "discount_200", label: "200円引き", goalCount: 1 }],
  });

  await reachGoal(game);

  assert.deepEqual(game.errors, []);
  assert.equal(game.get("[data-goal-reward-dialog]").open, undefined);
  assert.equal(game.get("[data-coupon-count]").textContent, "1");
  assert.deepEqual(JSON.parse(game.storage.get("sugorokuProgress")), {
    goalCount: 4,
    coupons: [{ type: "discount_200", label: "200円引き", goalCount: 1 }],
  });
  assert.equal(game.storage.get("appNotifications"), undefined);
  assert.ok(game.messages().includes("ゴール！累計4回目\n今回はクーポンなしです。また挑戦しよう♪"));
  assert.equal(game.get("[data-roll]").disabled, false);
});
