// 全体マップ担当のファイル。受信するstateの仕様はdocs/sugoroku_map_handoff.mdに記載。
const currentPosition = document.querySelector("[data-map-position]");
const mapBoard = document.querySelector("[data-map-board]");
const jumpButton = document.querySelector("[data-map-jump]");
const detailPanel = document.querySelector("[data-map-detail]");
const detailBadge = document.querySelector("[data-map-detail-badge]");
const detailTitle = document.querySelector("[data-map-detail-title]");
const detailText = document.querySelector("[data-map-detail-text]");
const detailClose = document.querySelector("[data-map-detail-close]");

const SVG_NS = "http://www.w3.org/2000/svg";
const CANVAS_TOP_PADDING = 66;
const CANVAS_BOTTOM_PADDING = 52;
const REFERENCE_WIDTH = 380;

// 文字列から安定した32bit整数シードを作る（ゴール後の配置変更を検知するため）
const hashSeed = (input) => {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

// シード付き疑似乱数（Mulberry32）
const createRng = (seed) => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// 同じ周回中は同じ形を保ち、ゴール回数・シード・マス配置が変わったら新しい形になるシードを返す
const deriveLayoutSeed = (state, mainTiles) => {
  if (Number.isFinite(state.mapSeed)) return hashSeed(`seed:${state.mapSeed}`);
  if (Number.isFinite(state.layoutSeed)) return hashSeed(`layout:${state.layoutSeed}`);
  if (Number.isFinite(state.goalCount)) return hashSeed(`goal:${state.goalCount}`);
  const signature = mainTiles
    .slice(0, 45)
    .map((tile) => `${tile.number}:${tile.type}:${tile.symbol}`)
    .join("|");
  return hashSeed(signature || "default");
};

// ランダムに狭い箇所・広い箇所・折り返し幅が変化する複雑なコース座標を生成する
const generateCourseLayout = (mainTiles, hasStart, seed) => {
  const rng = createRng(seed);
  const randRange = (min, max) => min + rng() * (max - min);
  const minCenterDist = 66;
  const xMin = 15;
  const xMax = 85;
  const positions = [];
  const placed = [];

  const toPxX = (xPct) => (xPct / 100) * REFERENCE_WIDTH;
  const hasClearance = (xPct, yPx) => {
    const px = toPxX(xPct);
    for (let i = 0; i < placed.length; i += 1) {
      const other = placed[i];
      if (Math.hypot(px - other.px, yPx - other.py) < minCenterDist) return false;
    }
    return true;
  };

  let direction = rng() < 0.5 ? 1 : -1;
  let currentX = direction === 1 ? randRange(16, 26) : randRange(74, 84);
  let currentY = 0;

  if (hasStart) {
    positions.push({ kind: "start", tile: null, x: currentX, y: 0, tilt: 0 });
    placed.push({ px: toPxX(currentX), py: 0 });
  }

  let runLength = 2 + Math.floor(rng() * 3); // 2〜4マスの短い段・長い段をランダムに切り替え
  let runIndex = 0;

  mainTiles.forEach((tile, index) => {
    let nextX = currentX;
    let nextY = currentY;
    const isStartStep = index === 0 && !hasStart;

    if (!isStartStep) {
      const isTurn = (index === 0 && hasStart) || runIndex >= runLength;
      if (isTurn) {
        if (index > 0) {
          direction *= -1;
          runLength = 2 + Math.floor(rng() * 4); // 2〜5マス
          runIndex = 0;
        }
        const turnLift = index === 0 ? randRange(70, 88) : randRange(70, 112);
        const turnDrift = randRange(-6, 12) * direction;
        nextX = Math.min(xMax, Math.max(xMin, currentX + turnDrift));
        nextY = currentY + turnLift;
      } else {
        // 狭い区間（キュッと近い）と広い区間（ぐーんと離れる）をまばらに混ぜる
        const isWide = rng() < 0.48;
        const stepX = isWide ? randRange(24, 34) : randRange(17, 23);
        const waveY = isWide ? randRange(-14, 52) : randRange(-16, 28);
        nextX = currentX + direction * stepX;
        nextY = currentY + waveY;

        // 端に届いたら自然に折り返す
        if (nextX < xMin || nextX > xMax) {
          direction *= -1;
          runLength = 2 + Math.floor(rng() * 4);
          runIndex = 0;
          nextX = Math.min(xMax, Math.max(xMin, currentX + randRange(-8, 12) * direction));
          nextY = currentY + randRange(72, 110);
        }
      }

      // 他のマスと近すぎる場合は上へ少しずつずらして重なりを確実に防ぐ
      let safety = 0;
      while (!hasClearance(nextX, nextY) && safety < 24) {
        nextY += 14;
        safety += 1;
      }
    }

    const tilt = Number(randRange(-8, 8).toFixed(1));
    positions.push({ kind: "tile", tile, x: Number(nextX.toFixed(1)), y: Math.round(nextY), tilt });
    placed.push({ px: toPxX(nextX), py: nextY });
    currentX = nextX;
    currentY = nextY;
    runIndex += 1;
  });

  return positions;
};
const TILE_TYPES = new Set(["normal", "reset", "back", "forward", "again", "mission"]);
const DEFAULT_LABELS = {
  normal: "通常のマス",
  forward: "進むマス",
  back: "戻るマス",
  mission: "ミッションマス",
  again: "もう一度振るマス",
  reset: "スタートに戻るマス",
};
const DEFAULT_SYMBOLS = {
  normal: "",
  forward: "→",
  back: "←",
  mission: "！",
  again: "↻",
  reset: "⌂",
};
const TILE_DESCRIPTIONS = {
  start: "ここから推し活すごろくが出発！サイコロを振って進んでいこう♪",
  normal: "ひと休みしながら、推し活を楽しめる通常のマスです。",
  forward: "ラッキーな出来事で、さらに前へ進めるマスです。",
  back: "ちょっとハプニング！指定された数だけもどるマスです。",
  mission: "写真を選ぶとクリア！達成するとサイコロを2個ゲットできるマスです。",
  again: "サイコロを減らさず、もう一度振れるラッキーなマスです。",
  reset: "忘れ物に気がついた…！スタートまでもどるマスです。",
};

let selectedButton = null;
let pathResizeObserver = null;
let activeCourse = null;
let activePathSvg = null;

const normalizeType = (type) => (TILE_TYPES.has(type) ? type : "normal");

const createSvgElement = (tag, attrs = {}) => {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, String(value));
  }
  return el;
};

const createHeartSvg = (className) => {
  const svg = createSvgElement("svg", {
    class: className,
    viewBox: "0 0 28 26",
    "aria-hidden": "true",
  });
  svg.append(
    createSvgElement("path", {
      d: "M14 23C14 23 3 16 3 8.8C3 4.8 6.2 2 9.8 2C11.9 2 13.4 3.4 14 4.4C14.6 3.4 16.1 2 18.2 2C21.8 2 25 4.8 25 8.8C25 16 14 23 14 23Z",
      fill: "#FFB3DC",
      stroke: "#D84F97",
      "stroke-width": 2.2,
      "stroke-linejoin": "round",
    }),
    createSvgElement("ellipse", {
      cx: 9,
      cy: 7.5,
      rx: 2.3,
      ry: 1.4,
      fill: "#FFFFFF",
      opacity: 0.9,
      transform: "rotate(-28 9 7.5)",
    }),
  );
  return svg;
};

const createCloudSvg = (variant = "start") => {
  const isStart = variant === "start";
  const svg = createSvgElement("svg", {
    viewBox: isStart ? "0 0 112 58" : "0 0 92 48",
    preserveAspectRatio: "none",
    "aria-hidden": "true",
  });
  svg.append(
    createSvgElement("path", {
      d: isStart
        ? "M18 15C24 6 38 3 52 8C64 3 82 5 90 15C102 17 109 24 108 33C107 42 97 48 84 48C74 55 56 56 44 50C31 55 15 51 10 42C2 37 2 24 12 19C14 17 16 16 18 15Z"
        : "M16 13C22 5 36 3 46 7C57 3 72 5 78 13C86 15 90 21 89 28C88 35 80 40 69 40C60 45 45 46 35 41C25 45 12 42 8 34C2 30 3 19 11 15Z",
      fill: "#FFFFFF",
      stroke: isStart ? "#8D58CA" : "#A171DC",
      "stroke-width": 2.6,
      "stroke-linejoin": "round",
    }),
  );
  return svg;
};

// すごろく本体の記号（！・→・←・↻・⌂）をFigma風の可愛いSVGで描画する
const createTileIcon = (type, fallbackSymbol) => {
  const wrapper = document.createElement("span");
  wrapper.className = "sugoroku_map__tile_icon";
  wrapper.setAttribute("aria-hidden", "true");

  if (type === "reset") {
    const svg = createSvgElement("svg", { viewBox: "0 0 28 24" });
    svg.append(
      createSvgElement("path", {
        d: "M4 12L14 3.5L24 12",
        fill: "#FFFFFF",
        stroke: "#5E58B5",
        "stroke-width": 2.6,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
      createSvgElement("path", {
        d: "M7.5 11.5V20.5H20.5V11.5Z",
        fill: "#FFFFFF",
        stroke: "#5E58B5",
        "stroke-width": 2.4,
        "stroke-linejoin": "round",
      }),
      createSvgElement("rect", {
        x: 11.8,
        y: 14.5,
        width: 4.4,
        height: 6,
        rx: 1,
        fill: "#B8BCFD",
        stroke: "#5E58B5",
        "stroke-width": 1.6,
      }),
    );
    wrapper.append(svg);
    return wrapper;
  }

  if (type === "forward") {
    const svg = createSvgElement("svg", { viewBox: "0 0 28 22" });
    svg.append(
      createSvgElement("path", {
        d: "M4 11H22",
        stroke: "#488A6A",
        "stroke-width": 3.4,
        "stroke-linecap": "round",
      }),
      createSvgElement("path", {
        d: "M15 4.5L22.5 11L15 17.5",
        fill: "none",
        stroke: "#488A6A",
        "stroke-width": 3.4,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    wrapper.append(svg);
    return wrapper;
  }

  if (type === "back") {
    const svg = createSvgElement("svg", { viewBox: "0 0 28 22" });
    svg.append(
      createSvgElement("path", {
        d: "M24 11H6",
        stroke: "#9B4677",
        "stroke-width": 3.4,
        "stroke-linecap": "round",
      }),
      createSvgElement("path", {
        d: "M13 4.5L5.5 11L13 17.5",
        fill: "none",
        stroke: "#9B4677",
        "stroke-width": 3.4,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    wrapper.append(svg);
    return wrapper;
  }

  if (type === "mission") {
    const svg = createSvgElement("svg", { viewBox: "0 0 20 26" });
    svg.append(
      createSvgElement("path", {
        d: "M10 3V15.5",
        stroke: "#5E3D94",
        "stroke-width": 4.2,
        "stroke-linecap": "round",
      }),
      createSvgElement("circle", {
        cx: 10,
        cy: 21.5,
        r: 2.6,
        fill: "#5E3D94",
      }),
    );
    wrapper.append(svg);
    return wrapper;
  }

  if (type === "again") {
    const svg = createSvgElement("svg", { viewBox: "0 0 26 24" });
    svg.append(
      createSvgElement("path", {
        d: "M19.5 10A7 7 0 1 1 13 5C15.5 5 17.6 6.1 19 7.8",
        fill: "none",
        stroke: "#8F6A2B",
        "stroke-width": 3,
        "stroke-linecap": "round",
      }),
      createSvgElement("path", {
        d: "M19.8 3.6L19.8 8.6L14.8 8.4",
        fill: "none",
        stroke: "#8F6A2B",
        "stroke-width": 2.8,
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    wrapper.append(svg);
    return wrapper;
  }

  if (fallbackSymbol) {
    wrapper.textContent = fallbackSymbol;
    return wrapper;
  }
  return null;
};

const closeDetail = () => {
  if (selectedButton) {
    selectedButton.classList.remove("sugoroku_map__tile--selected");
    selectedButton = null;
  }
  if (detailPanel) detailPanel.hidden = true;
};

const openDetail = (tile, button, isCurrent) => {
  if (!detailPanel || !detailBadge || !detailTitle || !detailText) return;
  if (selectedButton) selectedButton.classList.remove("sugoroku_map__tile--selected");
  selectedButton = button;
  selectedButton.classList.add("sugoroku_map__tile--selected");

  const isStart = tile.number === 0;
  const type = normalizeType(tile.type);
  const badgeKey = isStart ? "start" : type;
  const symbol = isStart ? "START" : tile.symbol || DEFAULT_SYMBOLS[type];
  const label = tile.label || (isStart ? "スタート" : DEFAULT_LABELS[type]);
  const titlePrefix = isStart ? "スタート" : `${tile.number}マス目：${label}`;

  detailBadge.className = `sugoroku_map__detail_badge sugoroku_map__detail_badge--${badgeKey}`;
  detailBadge.textContent = symbol;
  detailTitle.textContent = isCurrent ? `${titlePrefix}（現在地）` : titlePrefix;
  detailText.textContent = TILE_DESCRIPTIONS[badgeKey];
  detailPanel.hidden = false;
};

const normalizeTile = (rawTile, fallbackNumber) => {
  const number = Number.isInteger(rawTile?.number) ? rawTile.number : fallbackNumber;
  const type = normalizeType(rawTile?.type);
  const isStart = number === 0;
  const label = rawTile?.label || (isStart ? "スタート" : DEFAULT_LABELS[type]);
  const symbol = isStart ? "" : (rawTile?.symbol ?? DEFAULT_SYMBOLS[type]);
  return { number, type, label, symbol };
};

// 複雑な自由座標をなめらかな曲線でつなぐ（テンション控えめのCatmull-Rom → 3次ベジェ変換）
const buildSmoothSpline = (points) => {
  if (points.length === 0) return "";
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  const tension = 0.24;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i - 1] || points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] || p2;
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
};

const updateCoursePath = () => {
  if (!activeCourse || !activePathSvg) return;
  const courseRect = activeCourse.getBoundingClientRect();
  if (courseRect.width === 0 || courseRect.height === 0) return;

  const nodes = Array.from(activeCourse.querySelectorAll("[data-path-order]"));
  nodes.sort((a, b) => Number(a.dataset.pathOrder) - Number(b.dataset.pathOrder));
  const points = nodes.map((node) => {
    const rect = node.getBoundingClientRect();
    return {
      x: rect.left - courseRect.left + rect.width / 2,
      y: rect.top - courseRect.top + rect.height / 2,
    };
  });

  const pathData = buildSmoothSpline(points);
  activePathSvg.setAttribute("viewBox", `0 0 ${courseRect.width} ${courseRect.height}`);
  activePathSvg.querySelectorAll("path").forEach((path) => {
    path.setAttribute("d", pathData);
  });
};

const scrollToCurrentTile = (behavior = "smooth") => {
  const currentTile = mapBoard?.querySelector('[aria-current="step"]');
  if (!currentTile) return;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  currentTile.scrollIntoView({
    behavior: reducedMotion ? "auto" : behavior,
    block: "center",
    inline: "nearest",
  });
};

const createPathSvg = () => {
  const svg = createSvgElement("svg", {
    class: "sugoroku_map__path",
    "aria-hidden": "true",
  });
  for (const className of [
    "sugoroku_map__path_edge",
    "sugoroku_map__path_fill",
    "sugoroku_map__path_shine",
  ]) {
    svg.append(createSvgElement("path", { class: className }));
  }
  return svg;
};

const renderMap = (state) => {
  currentPosition.textContent =
    state.position === 0 ? "現在地：スタート" : `現在地：${state.position}マス目`;

  closeDetail();
  if (!mapBoard) return;

  // 毎回届くstate.tilesを正として描画するため、ゴール後の配置変更やマス数変更にもそのまま追従する
  const normalizedTiles = state.tiles.map((rawTile, index) => normalizeTile(rawTile, index));
  const sortedTiles = [...normalizedTiles].sort((a, b) => a.number - b.number);
  const startTileData = sortedTiles.find((tile) => tile.number === 0) || null;
  const mainTiles = sortedTiles.filter((tile) => tile.number > 0);

  // ゴールごとに配置やシードが変わると、マップの形もランダムに新しく生成される
  const layoutSeed = deriveLayoutSeed(state, mainTiles);
  const generated = generateCourseLayout(mainTiles, Boolean(startTileData), layoutSeed);
  const rawPositions = generated.map((node) =>
    node.kind === "start" ? { ...node, tile: startTileData } : node,
  );
  let maxRawY = 0;
  let minRawY = 0;
  rawPositions.forEach((node) => {
    if (node.y > maxRawY) maxRawY = node.y;
    if (node.y < minRawY) minRawY = node.y;
  });

  if (mainTiles.length > 0) {
    const last = rawPositions[rawPositions.length - 1];
    const endX = last.x >= 50 ? Math.max(22, last.x - 16) : Math.min(82, last.x + 20);
    const endY = Math.max(maxRawY + 62, last.y + 66);
    maxRawY = Math.max(maxRawY, endY);
    rawPositions.push({ kind: "end", tile: null, x: endX, y: endY, tilt: -3 });
  }

  const courseHeight = Math.max(
    320,
    maxRawY - minRawY + CANVAS_TOP_PADDING + CANVAS_BOTTOM_PADDING,
  );
  const toTopPx = (rawY) => CANVAS_TOP_PADDING + (maxRawY - rawY);

  const course = document.createElement("div");
  course.className = "sugoroku_map__course";
  course.style.height = `${courseHeight}px`;

  const pathSvg = createPathSvg();
  course.append(pathSvg);

  const list = document.createElement("ol");
  list.className = "sugoroku_map__list";
  list.setAttribute("aria-label", "スタートから続くすごろくのコース");

  let hasCurrentTile = false;

  rawPositions.forEach((node, orderIndex) => {
    const cell = document.createElement("li");
    cell.style.left = `${node.x}%`;
    cell.style.top = `${toTopPx(node.y)}px`;

    if (node.kind === "start") {
      const isCurrent = state.position === 0;
      cell.className = isCurrent
        ? "sugoroku_map__cell sugoroku_map__cell--start sugoroku_map__cell--current"
        : "sugoroku_map__cell sugoroku_map__cell--start";

      const startButton = document.createElement("button");
      startButton.type = "button";
      startButton.className = "sugoroku_map__start_cloud";
      startButton.dataset.tileNumber = "0";
      startButton.dataset.pathOrder = String(orderIndex);
      startButton.setAttribute("aria-label", isCurrent ? "スタート（現在地）" : "スタート");
      if (isCurrent) {
        hasCurrentTile = true;
        startButton.setAttribute("aria-current", "step");
      }
      startButton.append(createCloudSvg("start"));
      const startText = document.createElement("span");
      startText.textContent = "START";
      startButton.append(startText);
      if (isCurrent) {
        startButton.append(createHeartSvg("sugoroku_map__current_heart"));
      }
      startButton.addEventListener("click", () => openDetail(node.tile, startButton, isCurrent));
      cell.append(startButton);
    } else if (node.kind === "end") {
      cell.className = "sugoroku_map__cell sugoroku_map__cell--end";
      const endBadge = document.createElement("div");
      endBadge.className = "sugoroku_map__end_badge";
      endBadge.dataset.pathOrder = String(orderIndex);
      endBadge.append(createCloudSvg("end"));
      const rays = createSvgElement("svg", {
        class: "sugoroku_map__end_rays",
        viewBox: "0 0 24 20",
        "aria-hidden": "true",
      });
      rays.append(
        createSvgElement("path", {
          d: "M6 16L2 10M12 13L11 4M18 14L22 8",
          stroke: "#6E46B8",
          "stroke-width": 2.4,
          "stroke-linecap": "round",
        }),
      );
      const endText = document.createElement("span");
      endText.textContent = state.isPreview ? "つづく…" : "GOAL";
      endBadge.append(rays, endText);
      cell.append(endBadge);
    } else {
      const { tile, tilt } = node;
      const { number, type, label, symbol } = tile;
      const isCurrent = number === state.position;
      cell.className = isCurrent
        ? "sugoroku_map__cell sugoroku_map__cell--current"
        : "sugoroku_map__cell";
      cell.style.setProperty("--tile-tilt", `${tilt}deg`);

      const button = document.createElement("button");
      button.type = "button";
      button.className = `sugoroku_map__tile sugoroku_map__tile--${type}`;
      button.dataset.tileNumber = String(number);
      button.dataset.pathOrder = String(orderIndex);
      button.setAttribute(
        "aria-label",
        isCurrent ? `${number}マス目・${label}（現在地）` : `${number}マス目・${label}`,
      );

      if (isCurrent) {
        hasCurrentTile = true;
        button.setAttribute("aria-current", "step");
      }

      const face = document.createElement("span");
      face.className = "sugoroku_map__tile_face";
      face.setAttribute("aria-hidden", "true");

      const numberEl = document.createElement("span");
      numberEl.className =
        type === "normal"
          ? "sugoroku_map__tile_number sugoroku_map__tile_number--solo"
          : "sugoroku_map__tile_number";
      numberEl.textContent = String(number);
      face.append(numberEl);

      if (type !== "normal") {
        const iconEl = createTileIcon(type, symbol);
        if (iconEl) face.append(iconEl);
      }

      button.append(face);
      if (isCurrent) {
        button.append(createHeartSvg("sugoroku_map__current_heart"));
      }
      button.addEventListener("click", () => openDetail(tile, button, isCurrent));
      cell.append(button);
    }

    list.append(cell);
  });

  course.append(list);

  mapBoard.replaceChildren(course);
  activeCourse = course;
  activePathSvg = pathSvg;

  if (jumpButton) jumpButton.hidden = !hasCurrentTile;

  if (pathResizeObserver) pathResizeObserver.disconnect();
  if (typeof ResizeObserver === "function") {
    pathResizeObserver = new ResizeObserver(updateCoursePath);
    pathResizeObserver.observe(course);
  }
  window.requestAnimationFrame(() => {
    updateCoursePath();
    if (hasCurrentTile) {
      scrollToCurrentTile("auto");
    }
  });
};

if (jumpButton) {
  jumpButton.addEventListener("click", () => scrollToCurrentTile("smooth"));
}
if (detailClose) {
  detailClose.addEventListener("click", closeDetail);
}

window.addEventListener("message", (event) => {
  if (event.source !== window.parent || event.origin !== window.location.origin) return;
  if (event.data?.type !== "sugoroku:map-state") return;
  const state = event.data.state;
  if (
    !state ||
    !Number.isInteger(state.position) ||
    state.position < 0 ||
    !Array.isArray(state.tiles)
  )
    return;
  renderMap(state);
});

document.querySelector("[data-map-back]").addEventListener("click", (event) => {
  if (window.parent === window) return;
  event.preventDefault();
  window.parent.postMessage({ type: "sugoroku:map-close" }, window.location.origin);
});

// 単独で直接開いたとき（localhost確認用）だけ、すごろく本体の初期位置（スタート）で仮コースを表示する。
if (window.parent === window) {
  const previewPattern = [
    "normal",
    "normal",
    "forward",
    "back",
    "normal",
    "mission",
    "again",
    "reset",
  ];
  const previewTiles = Array.from({ length: 46 }, (_, number) => {
    const type = previewPattern[number % previewPattern.length];
    return {
      number,
      type,
      label: number === 0 ? "スタート" : DEFAULT_LABELS[type],
      symbol: number === 0 ? "" : DEFAULT_SYMBOLS[type],
    };
  });
  const previewSeed = Math.floor(Math.random() * 1000000);
  renderMap({ position: 0, isPreview: true, mapSeed: previewSeed, tiles: previewTiles });
}
