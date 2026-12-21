const dicePerItem = Object.freeze({
  penlight: 1,
  fan: 2,
  binoculars: 5,
  bag: 1,
  set: 7,
});

export const shippedOrderStatuses = Object.freeze(["配送中", "配送完了", "返品待ち", "返品完了"]);

export const japanDateParts = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(date);
  return Object.fromEntries(
    parts
      .filter(({ type }) => ["year", "month", "day"].includes(type))
      .map(({ type, value }) => [type, Number(value)]),
  );
};

export const diceRewardForOrder = (order) => {
  const rewardPerItem = dicePerItem[order?.productId];
  if (!rewardPerItem) return 0;
  const quantity = Number(order.quantity);
  if (!Number.isInteger(quantity) || quantity < 1)
    throw new Error("レンタル商品の数量を確認できません。");
  return rewardPerItem * quantity;
};

export const hasShipmentStarted = (order) =>
  order?.diceRewardGranted === true || shippedOrderStatuses.includes(order?.status);
