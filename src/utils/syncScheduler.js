// 동기화 실행 조절기.
// - 한 번에 하나만 실행한다. 실행 중에 또 요청이 오면 끝난 뒤 한 번만 더 실행한다 (요청이 몇 개든 1회로 합침).
// - soon(): Realtime 이벤트처럼 몰려오는 요청은 debounceMs 동안 모아서 한 번에 실행한다.
//   (저장 한 번에 plans·inventory 등 여러 테이블 이벤트가 연달아 오므로)

/**
 * @param {() => Promise<void>} run 실제 동기화 함수 (오류는 스스로 처리하는 것이 좋다)
 * @param {{ debounceMs?: number }} options
 */
export const createSyncScheduler = (run, { debounceMs = 300 } = {}) => {
  let running = null;
  let again = false;
  let timer = null;
  let stopped = false;

  const start = () => {
    if (stopped) return Promise.resolve();
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          try {
            await run();
          } catch (e) {
            console.error('Sync run failed:', e);
          }
        } while (again && !stopped);
      } finally {
        running = null;
      }
    })();
    return running;
  };

  return {
    /** 바로 실행 (실행 중이면 끝난 뒤 한 번 더) */
    now: () => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      return start();
    },
    /** 잠시 모았다가 실행 */
    soon: () => {
      if (stopped || timer) return;
      timer = setTimeout(() => {
        timer = null;
        start();
      }, debounceMs);
    },
    isRunning: () => !!running,
    stop: () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      timer = null;
    }
  };
};

/**
 * 주기 동기화를 지금 할지.
 * - 화면이 숨겨져 있으면 하지 않는다 (다시 보일 때 바로 동기화).
 * - Realtime 이 연결돼 있으면 변경은 이벤트로 오므로 30초마다만 확인한다.
 * - Realtime 이 끊겼거나 보내지 못한 저장이 있으면 10초마다.
 */
export const shouldPoll = ({ hidden, realtimeConnected, pendingSaves, msSinceLastSync }) => {
  if (hidden) return false;
  const maxAge = realtimeConnected && pendingSaves === 0 ? 30000 : 10000;
  return msSinceLastSync >= maxAge;
};
