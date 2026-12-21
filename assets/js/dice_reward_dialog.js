const createElement = (tagName, className, text) => {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
};

export const showDiceLoginReward = () => {
  const dialog = createElement("dialog", "dice_reward_dialog");
  dialog.setAttribute("aria-labelledby", "dice-reward-title");
  dialog.setAttribute("aria-describedby", "dice-reward-description");

  const card = createElement("div", "dice_reward_dialog__card");
  const close = createElement("button", "dice_reward_dialog__close", "×");
  close.type = "button";
  close.setAttribute("aria-label", "閉じる");

  const visual = createElement("div", "dice_reward_dialog__visual");
  visual.setAttribute("aria-hidden", "true");
  for (const position of ["top_left", "top_right", "bottom_left", "bottom_right"]) {
    visual.append(
      createElement(
        "span",
        `dice_reward_dialog__sparkle dice_reward_dialog__sparkle--${position}`,
        "✦",
      ),
    );
  }
  const dice = createElement("img", "dice_reward_dialog__dice");
  dice.src = "assets/images/dice.png";
  dice.alt = "";
  visual.append(dice);

  const label = createElement("p", "dice_reward_dialog__label", "DAILY LOGIN BONUS");
  const heading = createElement("h1", "dice_reward_dialog__heading", "サイコロを獲得しました！");
  heading.id = "dice-reward-title";
  const amount = createElement("p", "dice_reward_dialog__amount");
  amount.append(createElement("strong", "", "＋1"), createElement("span", "", "個"));
  const description = createElement(
    "p",
    "dice_reward_dialog__description",
    "毎日ログインすると、1日1回サイコロを1個受け取れます。",
  );
  description.id = "dice-reward-description";
  const dismiss = createElement("button", "dice_reward_dialog__dismiss", "とじる");
  dismiss.type = "button";

  close.addEventListener("click", () => dialog.close());
  dismiss.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });

  card.append(close, visual, label, heading, amount, description, dismiss);
  dialog.append(card);
  document.body.append(dialog);
  dialog.showModal();
  dismiss.focus();
  return dialog;
};
