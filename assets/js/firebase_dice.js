import {
  onSnapshot,
  doc,
  runTransaction,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js";
import { auth, db } from "./firebase_config.js";
import { waitForUser } from "./firebase_user.js";
import { japanDateParts } from "./dice_rewards.js";

const walletReference = (uid) => doc(db, "users", uid, "diceWallet", "current");
let walletSubscription;

const currentUser = async () => {
  const user = await waitForUser();
  if (
    !user ||
    user.isAnonymous ||
    auth.currentUser?.uid !== user.uid ||
    sessionStorage.getItem("activeUserId") !== user.uid
  ) {
    throw new Error("サイコロを確認するにはログインし直してください。");
  }
  return user;
};

export const claimDailyDiceReward = async () => {
  const user = await currentUser();
  const reference = walletReference(user.uid);
  const today = japanDateParts();

  return runTransaction(db, async (transaction) => {
    if (auth.currentUser?.uid !== user.uid || sessionStorage.getItem("activeUserId") !== user.uid) {
      throw new Error("ログイン状態が変わりました。ログインし直してください。");
    }

    const snapshot = await transaction.get(reference);
    const wallet = snapshot.exists() ? snapshot.data() : {};
    const balance = wallet.balance ?? 0;
    if (!Number.isSafeInteger(balance) || balance < 0)
      throw new Error("サイコロの残高を確認できません。");

    const claimedToday =
      wallet.lastLoginYear === today.year &&
      wallet.lastLoginMonth === today.month &&
      wallet.lastLoginDay === today.day;
    if (claimedToday) return { balance, claimed: false };

    transaction.set(
      reference,
      {
        ...wallet,
        balance: balance + 1,
        lastLoginAt: serverTimestamp(),
        lastLoginYear: today.year,
        lastLoginMonth: today.month,
        lastLoginDay: today.day,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
    return { balance: balance + 1, claimed: true };
  });
};

export const initializeDiceWallet = async () => {
  const user = await currentUser();
  const claim = await claimDailyDiceReward();
  const balanceElement = document.querySelector("[data-dice-balance]");
  const statusElement = document.querySelector("[data-dice-status]");
  if (statusElement) statusElement.textContent = "今日のログイン報酬は受け取り済みです。";
  if (!balanceElement && !statusElement) return claim;

  let previousBalance = claim.balance;
  walletSubscription?.();
  walletSubscription = onSnapshot(
    walletReference(user.uid),
    (snapshot) => {
      if (auth.currentUser?.uid !== user.uid || sessionStorage.getItem("activeUserId") !== user.uid)
        return;
      const balance = snapshot.exists() ? snapshot.data().balance : 0;
      if (!Number.isSafeInteger(balance) || balance < 0) {
        statusElement?.replaceChildren(
          document.createTextNode("サイコロの残高を確認できません。再読み込みしてください。"),
        );
        return;
      }
      if (balance > previousBalance) {
        window.dispatchEvent(
          new CustomEvent("dice-wallet:rewarded", {
            detail: { amount: balance - previousBalance },
          }),
        );
      }
      previousBalance = balance;
      if (balanceElement) balanceElement.textContent = String(balance);
      window.dispatchEvent(new CustomEvent("dice-wallet:updated", { detail: { balance } }));
    },
    (error) => {
      console.error("サイコロの残高を読み込めませんでした。", error);
      if (statusElement)
        statusElement.textContent =
          error.code === "permission-denied"
            ? "サイコロへのアクセスが拒否されました。Firestoreルールの反映を確認してください。"
            : "サイコロの残高を読み込めませんでした。通信状態を確認して再読み込みしてください。";
    },
  );
  window.addEventListener("pagehide", () => walletSubscription?.(), { once: true });
  return claim;
};
