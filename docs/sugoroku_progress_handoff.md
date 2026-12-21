# 進行保存・ゴール報酬の接続メモ

## 今回の範囲

`sugoroku.html`、`sugoroku_map.html`、既存のすごろく用JS・Sassは変更していません。
以下のモジュールを追加し、画面が完成した後に接続できる状態にしています。
現時点の画面は従来の確認用状態のままで、自動的には保存へ切り替わりません。

- `assets/js/sugoroku_rewards.js`：ゴール回数による報酬判定、抽選、2年間の期限計算
- `assets/js/sugoroku_progress.js`：現在地・コースID・ゴール位置・累計ゴール回数・周回数・無料振り状態の管理
- `assets/js/firebase_sugoroku_progress.js`：会員ごとのFirebase保存、競合確認、報酬履歴の同時保存
- `firestore.rules`：新しい保存先専用のアクセスルール（既存の権限は変更していません）

## Firebaseの保存先

- 進行：`users/{uid}/sugorokuProgress/current`
- ゴール履歴：`users/{uid}/sugorokuGoals/sugoroku_goal_{累計回数}`

未保存なら`load()`は`null`を返します。既存の進行があれば初期化し直しません。
会員が切り替わった場合、古いオブジェクトからの保存を拒否します。
別端末で更新されていた場合は `sugoroku/conflict` エラーになるので、再読み込みしてください。
通信に失敗した場合は、画面で成功扱いにせず再試行します。ローカルの20個をクラウドへ移行する処理はありません。

## 後で画面側へ接続する例

以下は接続例であり、現在のHTMLに追加したコードではありません。

```js
import { openSugorokuProgress } from "./firebase_sugoroku_progress.js";

const progress = await openSugorokuProgress();
let state = await progress.load();
if (!state) {
  // course.idとgoalPositionはチームが決めた実際のコースから渡します。
  state = await progress.initialize({ id: course.id, goalPosition: course.goalPosition });
}

// state.position / state.freeRoll を画面に反映します。
// 数マス進む・戻る・スタートへワープした後も同じAPIで保存できます。
state = await progress.savePosition(
  { position: nextPosition, freeRoll: nextFreeRoll },
  state.revision,
);

if (state.position === state.course.goalPosition) {
  const result = await progress.completeGoal(state.round, state.revision);
  state = result.state;
  // result.receipt.couponTypeがnullならクーポンなし。
  // それ以外ならクーポン担当の獲得画面へreceiptを渡します。
}

// 獲得画面を閉じた後、次の周回を始めます。
state = await progress.startNextRound(state.revision);
// 配置変更時はstartNextRound(state.revision, { id, goalPosition })で新コースを指定。
```

`completeGoal`は同じ周回について繰り返し呼んでも二重に報酬を保存しません。
報酬なしの回もゴール履歴と累計回数を保存します。
ゴールを超える現在地を渡すと、ゴール位置で止まります。
ゴール数は画面から直接指定せず、ゴール確定処理で増やします。

コースのマス配置そのものはこのモジュールに含みません。
再開時には保存されたコースIDから同じ配置を復元してください。
ランダムな配置を採用する場合は、コース担当側でIDと配置（または再現できるシード）を対応させる必要があります。

## ゴール報酬

1回目200円、2回目100円、3回目50円、4回目なし、5回目送料無料、6回目なし、7回目以降の奇数回はランダム、偶数回はなしです。

クーポン種別は`discount_200`、`discount_100`、`discount_50`、`free_shipping`です。
履歴には`id`、`goalCount`、`couponType`、`discountYen`、`acquiredAt`、`expiresAt`が入ります。
期限は日本時間で獲得から2年後の同時刻、2月29日は2月28日に合わせます。

抽選確率は未確定なので、既定値を入れていません。
固定報酬は設定なしでも判定できますが、7回目以降のランダム報酬には設定が必要です。
たとえばチームが各25%に決定した場合は、次のように渡します。

```js
const progress = await openSugorokuProgress({ weights: [1, 1, 1, 1] });
```

並び順は200円・100円・50円・送料無料です。
未設定のまま抽選が必要になると、エラーを返し、回数・履歴を変更しません。
設定後に同じゴールの処理を再試行できます。

## 接続時に残っている作業

1. 更新したFirestoreルールをチームの手順で反映する（この作業ではデプロイしていません）。
2. 画面側のJSから上記モジュールを呼び、読み込み・保存完了を待って表示する。
3. サイコロ消費・ミッション報酬と接続する。残数は既存の`diceWallet/current`を使い、この進行データに別の残数を作らない。
4. クーポン担当の獲得画面へ報酬履歴を渡す。

今回の履歴はゲーム内の獲得記録です。決済でのクーポン使用処理は含みません。
現状はクライアントが現在地を送る設計なので、金銭の割引に使う正式クーポンを発行するときは、サーバーでサイコロ消費・移動・報酬・期限を検証して発行する処理と接続してください。
割引券の併用条件や使用済み管理も決済との接続時の範囲です。

## 検証

`npm test`で回数別の報酬、超過ゴール、再開、競合、二重受取、保存失敗、アカウント分離を確認できます。
Firebase SDK呼び出しはトランザクションを模したテストで確認します。
Firestoreルールのエミュレータ検証にはJava RuntimeとFirebase CLIが必要です。
