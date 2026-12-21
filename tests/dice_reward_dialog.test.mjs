import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(
  new URL("../assets/js/dice_reward_dialog.js", import.meta.url),
  "utf8",
).replace(/export /g, "");

class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.children = [];
    this.attributes = new Map();
    this.listeners = new Map();
    this.className = "";
    this.textContent = "";
  }

  setAttribute(name, value) {
    this.attributes.set(name, value);
  }

  getAttribute(name) {
    return this.attributes.get(name);
  }

  append(...children) {
    this.children.push(...children);
  }

  addEventListener(type, callback, options) {
    this.listeners.set(type, { callback, once: options?.once });
  }

  showModal() {
    this.open = true;
  }

  close() {
    this.open = false;
    const listener = this.listeners.get("close");
    listener?.callback();
    if (listener?.once) this.listeners.delete("close");
  }

  focus() {
    this.focused = true;
  }

  remove() {
    this.removed = true;
  }
}

const findElement = (element, predicate) => {
  if (predicate(element)) return element;
  for (const child of element.children) {
    const result = findElement(child, predicate);
    if (result) return result;
  }
};

test("ログイン報酬の演出は画像と獲得数を表示し、閉じる操作で終了する", () => {
  const body = new Element("body");
  const { showDiceLoginReward } = vm.runInNewContext(`${source}\n({ showDiceLoginReward })`, {
    document: {
      body,
      createElement: (tagName) => new Element(tagName),
    },
  });

  const dialog = showDiceLoginReward();
  const dice = findElement(dialog, (element) => element.className === "dice_reward_dialog__dice");
  const heading = findElement(dialog, (element) => element.id === "dice-reward-title");
  const amount = findElement(
    dialog,
    (element) => element.className === "dice_reward_dialog__amount",
  );
  const dismiss = findElement(
    dialog,
    (element) => element.className === "dice_reward_dialog__dismiss",
  );

  assert.equal(dialog.open, true);
  assert.equal(
    dialog.children[0].children.filter((element) => element.tagName === "button").length,
    1,
  );
  assert.equal(dismiss.textContent, "とじる");
  assert.equal(dialog.getAttribute("aria-labelledby"), "dice-reward-title");
  assert.equal(dice.src, "assets/images/dice.png");
  assert.equal(heading.textContent, "サイコロを獲得しました！");
  assert.equal(amount.children[0].textContent, "＋1");
  assert.equal(dismiss.focused, true);

  dismiss.listeners.get("click").callback();
  assert.equal(dialog.open, false);
  assert.equal(dialog.removed, true);
});
