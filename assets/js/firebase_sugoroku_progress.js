import {
  doc,
  getDoc,
  runTransaction,
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { auth, db } from "./firebase_config.js";
import { waitForUser } from "./firebase_user.js";
import { createProgressService } from "./sugoroku_progress.js";

// 自動実行・DOM操作はしません。画面の接続時に明示的に呼び出します。
export const openSugorokuProgress = async (options = {}) => {
  const user = await waitForUser();
  const checkOwner = () => {
    if (
      !user ||
      user.isAnonymous ||
      auth.currentUser?.uid !== user.uid ||
      sessionStorage.getItem("activeUserId") !== user.uid
    )
      throw new Error("ログイン状態が変わりました。ログインし直してください。");
  };
  checkOwner();
  const reference = doc(db, "users", user.uid, "sugorokuProgress", "current");
  const repository = {
    async read() {
      checkOwner();
      const snapshot = await getDoc(reference);
      checkOwner();
      return snapshot.exists() ? snapshot.data() : null;
    },
    async transact(update) {
      checkOwner();
      const result = await runTransaction(db, async (transaction) => {
        checkOwner();
        const snapshot = await transaction.get(reference);
        checkOwner();
        const change = update(snapshot.exists() ? snapshot.data() : null);
        // 書き込みは進行と報酬履歴を同じトランザクションにまとめます。
        if (change.state) transaction.set(reference, change.state);
        if (change.receipt) {
          transaction.set(
            doc(db, "users", user.uid, "sugorokuGoals", change.receipt.id),
            change.receipt,
          );
        }
        return change.result;
      });
      checkOwner();
      return result;
    },
  };
  return createProgressService(repository, options);
};
