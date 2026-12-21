// 画面確認用の状態です。ログイン報酬・注文・クーポンとの連携は別途実装します。
const previewTiles = ["normal", "normal", "forward", "back", "normal", "mission", "again", "reset"];
const tileLabels = {
  normal: "通常のマス",
  forward: "進むマス",
  back: "戻るマス",
  mission: "ミッションマス",
  again: "もう一度振るマス",
  reset: "スタートに戻るマス",
};
const tileSymbols = { normal: "", forward: "→", back: "←", mission: "！", again: "↻", reset: "⌂" };
const tileMessages = {
  normal: ["ひと休みしながら、推し活を楽しもう♪"],
  again: [
    "準備が早く終わった！寄り道も楽しもう♪\nもう一度サイコロを振る",
    "推しの新情報で元気いっぱい！\nもう一度サイコロを振る",
    "推し友と合流！おしゃべりしながら出発♪\nもう一度サイコロを振る",
  ],
  back: [
    { text: "ぬいのお洋服を忘れちゃった！\n１マスもどる", move: -1 },
    { text: "推しグッズのお店を通り過ぎちゃった！\n１マスもどる", move: -1 },
    { text: "バッグの中にチケットが見当たらない！ベンチで確認しよう。\n２マスもどる", move: -2 },
    { text: "推し友との待ち合わせ場所を間違えちゃった！\n２マスもどる", move: -2 },
    { text: "反対方向の電車に乗っちゃった！\n３マスもどる", move: -3 },
  ],
  reset: [
    "推しぬいがおうちでお留守番！迎えに帰ろう。\nスタートにもどる",
    "今日の主役のグッズを忘れちゃった！\nスタートにもどる",
    "楽しみすぎて、お出かけの日を１日間違えちゃった！\nスタートにもどる",
  ],
  forward: [
    { text: "信号がちょうど青に！足取りも軽やか♪\n１マス進む", move: 1 },
    { text: "推し色のお花を発見！気分も上がった♪\n１マス進む", move: 1 },
    { text: "推し友が近道を教えてくれた！\n２マス進む", move: 2 },
    { text: "乗り換えがぴったり！スムーズに到着♪\n２マス進む", move: 2 },
    { text: "お目当てのお店がすぐに見つかった！\n３マス進む", move: 3 },
  ],
  mission: [
    "今日は推し色さがし♪\n身の回りの推し色を撮影しよう！",
    "うちの子のお出かけ記念！\nぬいや推しグッズを、好きな景色と撮影しよう！",
    "お気に入りを並べてみよう♪\n推しグッズの集合写真を撮影しよう！",
    "次のお出かけ、準備はばっちり？\nバッグと持っていきたいグッズを撮影しよう！",
  ],
};
const tileTypeAt = (number) =>
  previewTiles[((number % previewTiles.length) + previewTiles.length) % previewTiles.length];
const track = document.querySelector("[data-track]");
const rollButton = document.querySelector("[data-roll]");
const rollLabel = document.querySelector("[data-roll-label]");
const message = document.querySelector("[data-message]");
const messagePanel = document.querySelector(".sugoroku__message");
const positionLabel = document.querySelector("[data-position]");
const stockLabel = document.querySelector("[data-stock]");
const stockCount = document.querySelector("[data-stock-count]");
const diceStage = document.querySelector("[data-dice-stage]");
const dice = document.querySelector("[data-dice]");
const diceShadow = document.querySelector("[data-dice-shadow]");
const controls = document.querySelector(".sugoroku__controls");
const diceResult = document.querySelector("[data-dice-result]");
const character = document.querySelector("[data-character]");
const mapDialog = document.querySelector("[data-map-dialog]");
const mapFrame = document.querySelector("[data-map-frame]");
const missionActions = document.querySelector("[data-mission-actions]");
const missionDialog = document.querySelector("[data-mission-dialog]");
const missionFile = document.querySelector("[data-mission-file]");
const missionPhoto = document.querySelector("[data-mission-photo]");
const missionStatus = document.querySelector("[data-mission-status]");
const completeMission = document.querySelector("[data-complete-mission]");
const missionPhotos = new Map();
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
let position = 0;
let stock = 20;
let rolling = false;
let freeRoll = false;
let missionOffer = null;

const updateRollButton = () => {
  rollButton.disabled = rolling || missionOffer !== null;
  rollLabel.textContent = freeRoll
    ? "もう一度振る"
    : stock === 0
      ? "もう一度お試し"
      : "サイコロを振る";
};

const pause = (duration) => new Promise((resolve) => window.setTimeout(resolve, duration));

const revealMessage = async (text) => {
  if (reducedMotion.matches) {
    message.textContent = text;
    return;
  }
  const letters = Array.from(text, (letter) => {
    if (letter === "\n") return document.createElement("br");
    const span = document.createElement("span");
    span.className = "sugoroku__message_letter";
    span.textContent = letter;
    return span;
  });
  message.setAttribute("aria-busy", "true");
  message.replaceChildren(...letters);
  messagePanel.classList.add("sugoroku__message--revealing");
  const animations = letters
    .filter((letter) => letter.tagName !== "BR")
    .map((letter, index) =>
      letter.animate(
        [
          { opacity: 0, transform: "translateY(3px)" },
          { opacity: 1, transform: "translateY(0)" },
        ],
        { duration: 220, delay: index * 45, fill: "both", easing: "ease-out" },
      ),
    );
  try {
    await Promise.all(animations.map((animation) => animation.finished));
  } finally {
    message.textContent = text;
    animations.forEach((animation) => animation.cancel());
    message.removeAttribute("aria-busy");
    messagePanel.classList.remove("sugoroku__message--revealing");
  }
  await pause(280);
};

const renderTrack = () => {
  const tiles = [];
  for (let offset = -2; offset <= 4; offset += 1) {
    const number = position + offset;
    const tile = document.createElement("li");
    const type = tileTypeAt(number);
    tile.className = `sugoroku__tile sugoroku__tile--${type}`;
    if (number < 0) {
      tile.classList.add("sugoroku__tile--empty");
      tile.setAttribute("aria-hidden", "true");
    } else {
      const label = number === 0 ? "START" : String(number);
      tile.setAttribute(
        "aria-label",
        number === 0 ? "スタート" : `${number}マス目・${tileLabels[type]}`,
      );
      if (offset === 0) tile.setAttribute("aria-current", "step");
      const face = document.createElement("span");
      face.className = "sugoroku__tile_face";
      const symbol = document.createElement("span");
      symbol.className = "sugoroku__tile_symbol";
      symbol.textContent = number === 0 ? "" : tileSymbols[type];
      symbol.setAttribute("aria-hidden", "true");
      const caption = document.createElement("span");
      caption.className = "sugoroku__tile_number";
      caption.textContent = label;
      caption.setAttribute("aria-hidden", "true");
      if (missionPhotos.has(number)) {
        const photo = document.createElement("img");
        photo.src = missionPhotos.get(number);
        photo.alt = "このマスで達成したミッションの写真";
        photo.className = "sugoroku__tile_photo";
        face.append(photo);
      } else {
        face.append(symbol);
      }
      tile.append(face, caption);
    }
    tiles.push(tile);
  }
  track.replaceChildren(...tiles);
  positionLabel.textContent = position === 0 ? "スタート" : `${position}マス目`;
  stockCount.textContent = String(stock);
  stockLabel.setAttribute("aria-label", `サイコロ残り${stock}個`);
};

const moveTo = async (target) => {
  const destination = Math.max(0, target);
  const direction = Math.sign(destination - position);
  rollLabel.textContent = "移動中…";
  while (position !== destination) {
    if (!reducedMotion.matches) {
      const movement = track.animate(
        [
          { transform: "translateX(0)" },
          { transform: `translateX(calc(${-direction} * var(--tile-step)))` },
        ],
        { duration: 600, easing: "ease-in-out" },
      );
      character.animate(
        [
          { transform: "translateY(0)" },
          { transform: "translateY(-12px)" },
          { transform: "translateY(0)" },
        ],
        { duration: 600, easing: "ease-in-out" },
      );
      await movement.finished;
    }
    position += direction;
    renderTrack();
    if (!reducedMotion.matches && position !== destination) await pause(120);
  }
};

const warpToStart = async () => {
  rollLabel.textContent = "ワープ中…";
  if (!reducedMotion.matches) {
    await character.animate(
      [
        { transform: "scale(1)", opacity: 1 },
        { transform: "scale(0) rotate(180deg)", opacity: 0 },
      ],
      { duration: 450, easing: "ease-in" },
    ).finished;
  }
  position = 0;
  renderTrack();
  if (!reducedMotion.matches) {
    await character.animate(
      [
        { transform: "scale(0) rotate(-180deg)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 450, easing: "ease-out" },
    ).finished;
  }
};

const resolveLanding = async () => {
  while (true) {
    const type = tileTypeAt(position);
    const patterns = tileMessages[type];
    const pattern = patterns[Math.floor(Math.random() * patterns.length)];
    const effectMessage = typeof pattern === "string" ? pattern : pattern.text;
    freeRoll = type === "again";
    if (type === "mission") {
      missionOffer = { position, text: effectMessage, photoUrl: null };
      missionFile.value = "";
      missionPhoto.hidden = true;
      missionPhoto.removeAttribute("src");
      missionStatus.textContent = "";
      completeMission.disabled = true;
      document.querySelector("[data-mission-task]").textContent = effectMessage;
    }
    await revealMessage(effectMessage);
    missionActions.hidden = missionOffer === null;

    if (type !== "forward" && type !== "back" && type !== "reset") return;
    const destination = type === "reset" ? 0 : Math.max(0, position + pattern.move);
    await pause(reducedMotion.matches ? 150 : 650);
    if (type === "reset") await warpToStart();
    else await moveTo(destination);
  }
};

// 向かい合う面の合計が7になる配置。結果の面を正面へ向けます。
const resultRotations = [
  [0, 0],
  [0, -90],
  [-90, 0],
  [90, 0],
  [0, 90],
  [0, 180],
];

rollButton.addEventListener("click", async () => {
  if (rolling || missionOffer) return;
  rolling = true;
  rollButton.disabled = true;
  try {
    if (stock === 0 && !freeRoll) {
      stock = 20;
      position = 0;
      renderTrack();
      message.textContent = "もう一度、お出かけしてみよう♪";
      return;
    }
    if (!freeRoll) stock -= 1;
    freeRoll = false;
    renderTrack();
    rollLabel.textContent = "ころころ…";
    message.textContent = "何が出るかな…？";
    diceResult.textContent = "";
    controls.inert = true;
    diceStage.hidden = false;
    dice.setAttribute("aria-label", "サイコロを振っています");
    const result = 1 + Math.floor(Math.random() * 6);
    const [x, y] = resultRotations[result - 1];
    const viewRotation = "rotateX(-18deg) rotateY(25deg)";
    const finalTransform = `rotateX(${x}deg) rotateY(${y}deg)`;
    const duration = reducedMotion.matches ? 0 : 2000;
    const animation = dice.animate(
      [
        // 立体を構成する要素へのopacityアニメーションは、Chromeで面を平面化するため使いません。
        { transform: "translate(-25px, -185px) rotateX(-180deg) rotateY(-200deg)" },
        {
          transform: "translate(-15px, -120px) rotateX(60deg) rotateY(90deg)",
          offset: 0.2,
        },
        {
          transform: `translateY(20px) ${viewRotation} rotateX(${360 + x}deg) rotateY(${360 + y}deg)`,
          offset: 0.52,
        },
        {
          transform: `translateY(-34px) ${viewRotation} rotateX(${560 + x}deg) rotateY(${560 + y}deg)`,
          offset: 0.7,
        },
        {
          transform: `translateY(7px) ${viewRotation} rotateX(${700 + x}deg) rotateY(${700 + y}deg)`,
          offset: 0.86,
        },
        {
          transform: `translateY(-7px) ${viewRotation} rotateX(${720 + x}deg) rotateY(${720 + y}deg)`,
          offset: 0.93,
        },
        {
          transform: `translateY(0) ${viewRotation} rotateX(${720 + x}deg) rotateY(${720 + y}deg)`,
        },
      ],
      { duration, easing: "ease-in-out" },
    );
    diceShadow.animate(
      [
        { transform: "scale(.4)", opacity: 0.1 },
        { transform: "scale(1.15)", opacity: 1, offset: 0.52 },
        { transform: "scale(.7)", opacity: 0.4, offset: 0.7 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration, easing: "ease-in-out" },
    );
    await animation.finished;
    if (!reducedMotion.matches) {
      const settle = dice.animate(
        [{ transform: `${viewRotation} ${finalTransform}` }, { transform: finalTransform }],
        { duration: 450, easing: "ease-out" },
      );
      await settle.finished;
    }
    dice.style.transform = finalTransform;
    dice.setAttribute("aria-label", `サイコロの目は${result}`);
    diceResult.textContent = `${result}が出たよ！`;
    await pause(reducedMotion.matches ? 350 : 1500);
    diceStage.hidden = true;
    await moveTo(position + result);
    await resolveLanding();
  } catch (error) {
    console.error("すごろくの表示を更新できませんでした。", error);
    message.textContent = "表示を更新できませんでした。もう一度お試しください。";
  } finally {
    rolling = false;
    controls.inert = false;
    diceStage.hidden = true;
    updateRollButton();
  }
});

document.querySelector("[data-start-mission]").addEventListener("click", () => {
  if (missionOffer) missionDialog.showModal();
});

document.querySelector("[data-skip-mission]").addEventListener("click", () => {
  if (missionOffer?.photoUrl) URL.revokeObjectURL(missionOffer.photoUrl);
  missionOffer = null;
  missionActions.hidden = true;
  updateRollButton();
});

missionFile.addEventListener("change", async () => {
  if (!missionOffer) return;
  const offer = missionOffer;
  const file = missionFile.files[0];
  completeMission.disabled = true;
  missionPhoto.hidden = true;
  missionPhoto.removeAttribute("src");
  if (offer.photoUrl) URL.revokeObjectURL(offer.photoUrl);
  offer.photoUrl = null;
  missionStatus.textContent = "";
  if (!file) return;
  const url = URL.createObjectURL(file);
  offer.photoUrl = url;
  const image = new Image();
  image.src = url;
  try {
    await image.decode();
    if (missionOffer !== offer || offer.photoUrl !== url) return;
    missionPhoto.src = url;
    missionPhoto.hidden = false;
    completeMission.disabled = false;
  } catch {
    URL.revokeObjectURL(url);
    if (missionOffer === offer && offer.photoUrl === url) {
      offer.photoUrl = null;
      missionStatus.textContent = "写真を読み込めませんでした。別の画像を選んでください。";
    }
  }
});

completeMission.addEventListener("click", async () => {
  if (!missionOffer?.photoUrl || completeMission.disabled) return;
  completeMission.disabled = true;
  const previous = missionPhotos.get(missionOffer.position);
  if (previous) URL.revokeObjectURL(previous);
  missionPhotos.set(missionOffer.position, missionOffer.photoUrl);
  missionOffer = null;
  missionActions.hidden = true;
  missionDialog.close();
  stock += 2;
  renderTrack();
  rolling = true;
  updateRollButton();
  try {
    await revealMessage("写真をこのマスに貼ったよ♪\nサイコロ２個ゲット！");
  } finally {
    rolling = false;
    updateRollButton();
  }
});

const sendMapState = () => {
  // 45マスは表示連携用の仮データです。ゲームのゴール条件は変更しません。
  const tiles = Array.from({ length: Math.max(46, position + 6) }, (_, number) => {
    const type = tileTypeAt(number);
    return {
      number,
      type,
      label: number === 0 ? "スタート" : tileLabels[type],
      symbol: number === 0 ? "" : tileSymbols[type],
    };
  });
  mapFrame.contentWindow?.postMessage(
    { type: "sugoroku:map-state", state: { position, tiles, isPreview: true } },
    window.location.origin,
  );
};
mapFrame.addEventListener("load", sendMapState);
document.querySelector("[data-open-map]").addEventListener("click", () => {
  mapDialog.showModal();
  sendMapState();
});
window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.source !== mapFrame.contentWindow) return;
  if (event.data?.type === "sugoroku:map-close") mapDialog.close();
});
mapDialog.addEventListener("click", (event) => {
  if (event.target !== mapDialog) return;
  const bounds = mapDialog.getBoundingClientRect();
  if (
    event.clientX < bounds.left ||
    event.clientX > bounds.right ||
    event.clientY < bounds.top ||
    event.clientY > bounds.bottom
  ) {
    mapDialog.close();
  }
});
message.textContent = "お出かけの準備はできた？\nサイコロを振って出発しよう♪";
renderTrack();
