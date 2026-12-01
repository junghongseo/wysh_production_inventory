// "근무 기록 보기" 켜기/끄기: 기기별로 localStorage 에 기억한다 (설계 Q11, 기본값 켜짐)
const KEY = 'wysh_calendar_show_work_records';

export const loadShowWorkRecords = () => {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
};

export const saveShowWorkRecords = (show) => {
  try {
    localStorage.setItem(KEY, show ? '1' : '0');
  } catch {
    // 저장소를 쓸 수 없으면 이번 화면에서만 유지한다
  }
};
