// 근무 기록(work_records) 읽기·쓰기. docs/work-records-design.md, supabase_work_records_migration.sql
// 읽기·쓰기는 활성 팀원 누구나, 수정·삭제는 본인 기록이나 관리자만 (RLS).
// 다른 기능과 파일이 겹치지 않도록 supabaseService.js 에 넣지 않고 따로 둔다.
import { supabase } from '../supabaseClient';
import { settle } from './supabaseService';

const PAGE_SIZE = 1000;

/** 전체 근무 기록. 표가 아직 없으면(마이그레이션 전) missing: true */
export const fetchWorkRecords = async () => {
  if (!supabase) throw new Error('Supabase client not initialized');
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await supabase
      .from('work_records')
      .select('*')
      .order('start_date')
      .order('id')
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      // 42P01: 표 없음, PGRST205: 스키마 캐시에 표 없음
      if (error.code === '42P01' || error.code === 'PGRST205') return { rows: [], missing: true };
      throw error;
    }
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return { rows, missing: false };
  }
};

const write = async (label, run) => {
  if (!supabase) return { ok: false, retryable: true };
  try {
    const { error } = await run();
    return settle(label, error);
  } catch (e) {
    return settle(label, e);
  }
};

export const pushWorkRecord = (row) =>
  write('Supabase Push Error (work_records):', () => supabase.from('work_records').upsert(row));

export const deleteWorkRecord = (id) =>
  write('Supabase Delete Error (work_records):', () => supabase.from('work_records').delete().eq('id', id));
