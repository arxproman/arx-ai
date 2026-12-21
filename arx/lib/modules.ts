/** The ARX screens a host app or an agent can open. */
export const MODULES = {
  anatomy: 'آناتومی سه‌بعدی: لایه‌ها، اندام‌ها، گردش خون، اعصاب، ثبت درد و یادداشت',
  globe: 'کرهٔ زنده: پرواز، زلزله و رویدادها',
  board: 'تختهٔ سه‌بعدی و ترسیم',
  camera: 'بینایی زنده با دوربین',
  engineering: 'بلوپرینت، مدار و محاسبات مهندسی',
  science: 'شیمی، فیزیک و ریاضی',
  mindlab: 'ثبت علائم حیاتی',
} as const;

export type ModuleId = keyof typeof MODULES;
export const isModuleId = (id: unknown): id is ModuleId => typeof id === 'string' && Object.hasOwn(MODULES, id);
