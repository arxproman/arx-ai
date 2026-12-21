export function localIntent(text:string) {
  const command=text.trim().replace(/^(?:رایان|آرکس|arx)[\s،,:]+/iu,'').trim();
  if (/^(?:توقف|ساکت|stop|میکروف[و]?ن خاموش)[.!؟]*$/iu.test(command)) return {kind:'stop'} as const;
  if (/^یادداشت(?:‌| )?ها[.!؟]*$/u.test(command)) return {kind:'list'} as const;
  const note=command.match(/^یادداشت(?:[\s،,:]+|$)([\s\S]*)$/u);
  return note ? {kind:'draft',text:note[1].trim()} as const : null;
}
