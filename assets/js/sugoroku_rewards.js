// 画面・保存先に依存しないゴール報酬のルール。
export const randomCouponTypes = Object.freeze([
  "discount_200",
  "discount_100",
  "discount_50",
  "free_shipping",
]);

export const goalRewardPlan = (goalCount) => {
  if (!Number.isSafeInteger(goalCount) || goalCount < 1)
    throw new Error("ゴール回数を確認してください。");
  if (goalCount <= 3) return { mode: "fixed", couponType: randomCouponTypes[goalCount - 1] };
  if (goalCount % 2 === 0) return { mode: "none", couponType: null };
  if (goalCount === 5) return { mode: "fixed", couponType: "free_shipping" };
  return { mode: "random", couponType: null };
};

// 確率が未確定なので既定値は設けず、決定後に4種類の重みを渡します。
export const drawCoupon = (weights, random = Math.random) => {
  if (
    !Array.isArray(weights) ||
    weights.length !== randomCouponTypes.length ||
    weights.some((weight) => !Number.isFinite(weight) || weight < 0)
  )
    throw new Error("ランダムクーポンの抽選確率を設定してください。");
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (!Number.isFinite(total) || total <= 0) throw new Error("抽選確率を確認してください。");
  const value = random();
  if (!Number.isFinite(value) || value < 0 || value >= 1)
    throw new Error("抽選結果を確認できません。");
  let boundary = value * total;
  for (let index = 0; index < weights.length; index += 1) {
    boundary -= weights[index];
    if (boundary < 0) return randomCouponTypes[index];
  }
  return randomCouponTypes[weights.findLastIndex((weight) => weight > 0)];
};

export const couponExpiry = (acquiredAt) => {
  const acquired = new Date(acquiredAt);
  if (!Number.isFinite(acquired.getTime())) throw new Error("獲得日時を確認してください。");
  // 日本時間で2年後。同じ日が存在しない2月29日は2月28日に合わせます。
  const japan = new Date(acquired.getTime() + 9 * 60 * 60 * 1000);
  const year = japan.getUTCFullYear() + 2;
  const month = japan.getUTCMonth();
  const day = Math.min(japan.getUTCDate(), new Date(Date.UTC(year, month + 1, 0)).getUTCDate());
  japan.setUTCDate(1);
  japan.setUTCFullYear(year, month, day);
  return new Date(japan.getTime() - 9 * 60 * 60 * 1000).toISOString();
};

export const createGoalReceipt = (goalCount, acquiredAt, options = {}) => {
  const plan = goalRewardPlan(goalCount);
  const couponType =
    plan.mode === "random" ? drawCoupon(options.weights, options.random) : plan.couponType;
  const timestamp = new Date(acquiredAt).toISOString();
  return {
    id: `sugoroku_goal_${goalCount}`,
    goalCount,
    couponType,
    discountYen: couponType?.startsWith("discount_") ? Number(couponType.split("_")[1]) : 0,
    acquiredAt: timestamp,
    expiresAt: couponType ? couponExpiry(timestamp) : null,
  };
};
