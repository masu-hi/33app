import { createGoalReceipt } from "./sugoroku_rewards.js";

const integer = (value) => Number.isSafeInteger(value) && value >= 0;
const conflict = () =>
  Object.assign(new Error("別の画面で進行が変更されました。最新の進行を読み込み直してください。"), {
    code: "sugoroku/conflict",
  });

const courseData = (course) => {
  if (
    !course ||
    typeof course.id !== "string" ||
    !course.id.trim() ||
    !integer(course.goalPosition) ||
    course.goalPosition < 1
  )
    throw new Error("コースIDとゴールの位置を指定してください。");
  // マス数・配置はこのモジュールでは決めません。再開時は同じコースIDを使います。
  return { id: course.id, goalPosition: course.goalPosition };
};

export const validateProgress = (state) => {
  if (
    !state ||
    state.schemaVersion !== 1 ||
    !integer(state.revision) ||
    !integer(state.position) ||
    !integer(state.goalCount) ||
    !integer(state.round) ||
    state.round < 1 ||
    typeof state.freeRoll !== "boolean" ||
    typeof state.completed !== "boolean"
  )
    throw new Error("保存された進行を確認できません。自動リセットせず処理を中止します。");
  courseData(state.course);
  if (
    state.position > state.course.goalPosition ||
    state.round !== state.goalCount + (state.completed ? 0 : 1) ||
    (state.completed && state.position !== state.course.goalPosition) ||
    (state.completed && state.lastGoalReceipt?.goalCount !== state.goalCount)
  )
    throw new Error("保存されたコースの進行が一致しません。");
  return state;
};

// repository.transactは「進行と報酬」をまとめて保存するCASトランザクションです。
// 画面から直接goalCountを書き換えるAPIは設けません。
export const createProgressService = (repository, options = {}) => {
  const now = options.now || (() => new Date());
  const checkRevision = (state, revision) => {
    validateProgress(state);
    if (state.revision !== revision) throw conflict();
  };
  const nextState = (state, changes) =>
    validateProgress({ ...state, ...changes, revision: state.revision + 1 });

  return {
    async load() {
      const state = await repository.read();
      return state === null ? null : validateProgress(state);
    },
    async initialize(course) {
      const selectedCourse = courseData(course);
      return repository.transact((saved) => {
        if (saved) return { result: validateProgress(saved) };
        const state = {
          schemaVersion: 1,
          revision: 0,
          course: selectedCourse,
          position: 0,
          goalCount: 0,
          round: 1,
          freeRoll: false,
          completed: false,
          lastGoalReceipt: null,
        };
        return { state, result: state };
      });
    },
    async savePosition({ position, freeRoll }, expectedRevision) {
      if (!integer(position) || typeof freeRoll !== "boolean")
        throw new Error("現在地と無料サイコロの状態を確認してください。");
      return repository.transact((saved) => {
        checkRevision(saved, expectedRevision);
        if (saved.completed) throw new Error("次の周回を開始してください。");
        const state = nextState(saved, {
          position: Math.min(position, saved.course.goalPosition),
          freeRoll,
        });
        return { state, result: state };
      });
    },
    async completeGoal(round, expectedRevision) {
      // Firestoreが再試行しても日時と抽選値が途中で変わらないようにします。
      const acquiredAt = now();
      let receipt;
      return repository.transact((saved) => {
        validateProgress(saved);
        if (saved.round !== round) throw conflict();
        if (saved.completed) return { result: { state: saved, receipt: saved.lastGoalReceipt } };
        checkRevision(saved, expectedRevision);
        if (saved.position < saved.course.goalPosition)
          throw new Error("まだゴールに到着していません。");
        receipt ||= createGoalReceipt(saved.goalCount + 1, acquiredAt, options);
        const state = nextState(saved, {
          goalCount: saved.goalCount + 1,
          completed: true,
          freeRoll: false,
          lastGoalReceipt: receipt,
        });
        return { state, receipt, result: { state, receipt } };
      });
    },
    async startNextRound(expectedRevision, course = null) {
      return repository.transact((saved) => {
        checkRevision(saved, expectedRevision);
        if (!saved.completed) throw new Error("ゴール報酬の判定がまだ完了していません。");
        const state = nextState(saved, {
          course: course ? courseData(course) : saved.course,
          round: saved.round + 1,
          position: 0,
          completed: false,
          freeRoll: false,
        });
        return { state, result: state };
      });
    },
  };
};
