const randomCoupons = [
  { type: "discount_200", label: "200円引き" },
  { type: "discount_100", label: "100円引き" },
  { type: "discount_50", label: "50円引き" },
  { type: "free_shipping", label: "送料無料" },
];

export const getGoalReward = (goalCount, random = Math.random) => {
  if (!Number.isInteger(goalCount) || goalCount < 1) {
    throw new RangeError("ゴール回数は1以上の整数で指定してください。");
  }

  const fixedRewards = {
    1: randomCoupons[0],
    2: randomCoupons[1],
    3: randomCoupons[2],
    5: randomCoupons[3],
  };
  if (fixedRewards[goalCount]) return { ...fixedRewards[goalCount] };

  if (goalCount === 7 || (goalCount >= 9 && goalCount % 2 === 1)) {
    const randomValue = random();
    if (!Number.isFinite(randomValue) || randomValue < 0 || randomValue >= 1) {
      throw new RangeError("抽選値は0以上1未満で指定してください。");
    }
    const index = Math.floor(randomValue * randomCoupons.length);
    return { ...randomCoupons[index] };
  }

  return null;
};
