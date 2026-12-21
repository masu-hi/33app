import test from "node:test";
import assert from "node:assert/strict";
import { getGoalReward } from "../assets/js/sugoroku_rewards.js";

test("固定ゴール報酬を指定回数だけ付与する", () => {
  assert.deepEqual(getGoalReward(1), { type: "discount_200", label: "200円引き" });
  assert.deepEqual(getGoalReward(2), { type: "discount_100", label: "100円引き" });
  assert.deepEqual(getGoalReward(3), { type: "discount_50", label: "50円引き" });
  assert.equal(getGoalReward(4), null);
  assert.deepEqual(getGoalReward(5), { type: "free_shipping", label: "送料無料" });
  assert.equal(getGoalReward(6), null);
  assert.equal(getGoalReward(8), null);
  assert.equal(getGoalReward(10), null);
  assert.equal(getGoalReward(12), null);
});

test("7回目と9回目以降の奇数回だけ4種類から均等に抽選する", () => {
  const expected = [
    { type: "discount_200", label: "200円引き" },
    { type: "discount_100", label: "100円引き" },
    { type: "discount_50", label: "50円引き" },
    { type: "free_shipping", label: "送料無料" },
  ];

  for (const goalCount of [7, 9, 11, 13]) {
    expected.forEach((reward, index) => {
      assert.deepEqual(
        getGoalReward(goalCount, () => index / expected.length),
        reward,
      );
    });
  }
});

test("ゴール回数が不正な場合は明示的に拒否する", () => {
  assert.throws(() => getGoalReward(0), RangeError);
  assert.throws(() => getGoalReward(1.5), RangeError);
  assert.throws(() => getGoalReward(7, () => 1), RangeError);
});
