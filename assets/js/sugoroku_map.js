// 全体マップ担当のファイル。受信するstateの仕様はdocs/sugoroku_map_handoff.mdに記載。
const currentPosition = document.querySelector("[data-map-position]");

const renderMap = (state) => {
  currentPosition.textContent =
    state.position === 0 ? "現在地：スタート" : `現在地：${state.position}マス目`;
  // state.tilesを使い、[data-map-board]にコースを描画してください。
  // ここでは接続用の土台だけを用意しています。
};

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
