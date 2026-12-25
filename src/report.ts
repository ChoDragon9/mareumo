// 모든 명령이 함께 쓰는 결과 모양과 종료 코드 (기준표 2절)
export type Verdict = '합격' | '불합격' | '확인 필요' | '판정 못 함';
export const EXIT: Record<Verdict, number> = { 합격: 0, 불합격: 1, '확인 필요': 2, '판정 못 함': 3 };
export interface Outcome { verdict: Verdict; text: string[]; json: unknown; files: string[] }

/** 화면에는 앞의 몇 개만 보이고 나머지는 개수로 알려요. 전부는 JSON에 있어요. */
export function list<T>(items: T[], line: (v: T) => string, max = 12): string[] {
  const out = items.slice(0, max).map(line); if (items.length > max) out.push(`- 그 밖에 ${items.length - max}개 (JSON에 모두 있어요)`); return out;
}
