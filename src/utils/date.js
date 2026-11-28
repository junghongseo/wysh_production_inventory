// 날짜 문자열(YYYY-MM-DD) 공용 함수. 모두 기기 현지 시각(한국에서는 KST) 기준이다.
// toISOString() 은 UTC 라서 한국 시간 0~9시에 하루 전 날짜가 나오므로 쓰지 않는다.

const pad2 = (n) => String(n).padStart(2, '0');

/** Date → 'YYYY-MM-DD' (현지 시각) */
export const formatYmd = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;

/** 오늘 'YYYY-MM-DD' (현지 시각) */
export const getTodayStr = (now = new Date()) => formatYmd(now);

/** 'YYYY-MM-DD' 에 days 일을 더한다. 빈 값이나 잘못된 날짜면 '' */
export const addDays = (dateStr, days) => {
  if (!dateStr) return '';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '';
  d.setDate(d.getDate() + days);
  return formatYmd(d);
};
