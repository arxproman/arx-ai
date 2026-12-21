export type Channel = {name:string;url:string;group:string};

type SourceKind = 'iptvOrg' | 'freeTv' | 'imerl';

const PLAYLISTS: Record<string, {[kind in SourceKind]?: string}> = {
  ir:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/ir.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/Iran.m3u8' },
  us:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/us.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/USA.m3u8' },
  tr:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/tr.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/Turkey.m3u8' },
  de:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/de.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/Germany.m3u8' },
  gb:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/gb.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/UK.m3u8' },
  fr:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/fr.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/France.m3u8' },
  ru:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/ru.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/Russia.m3u8' },
  ae:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/ae.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/UAE.m3u8' },
  in:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/in.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/India.m3u8' },
  jp:  { iptvOrg: 'https://iptv-org.github.io/iptv/countries/jp.m3u', freeTv: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/country/Japan.m3u8' },
};

// iMerl Free-IPTV global playlists (no country split in repo)
// Sources: https://github.com/iptv-org/iptv , https://github.com/iMerl/Free-IPTV
// Raw GitHub sometimes truncates big playlists on this host (15 KB vs 57 KB
// via CDN). Use jsDelivr for the full list, keep raw as fallback.
export const playlists = {
  iptvOrg: 'https://iptv-org.github.io/iptv',
  freeTv: 'https://cdn.jsdelivr.net/gh/Free-TV/IPTV@master/playlist.m3u8',
  freeTvFallback: 'https://raw.githubusercontent.com/Free-TV/IPTV/master/playlist.m3u8',
  imerl: 'https://cdn.jsdelivr.net/gh/iMerl/Free-IPTV@master/playlist.m3u8',
};

export type PlaylistKind = 'iptvOrg' | 'freeTv' | 'imerl';

export function parsePlaylist(text:string):Channel[] {
  const channels:Channel[]=[];
  let name='',group='';
  for(const raw of text.split(/\r?\n/)){
    const line=raw.trim();
    if(line.startsWith('#EXTINF:')){
      name=line.slice(line.indexOf(',')+1).trim();
      group=line.match(/group-title="([^"]*)"/)?.[1]||'';
    } else if(name&&!line.startsWith('#')&&line){
      try{
        const url=new URL(line);
        if(['https:','http:'].includes(url.protocol))
          channels.push({name,group,url:url.href});
      }catch{}
      name='';group='';
    }
    if(channels.length>=10000)break;
  }
  return channels;
}

export async function publicChannels(source:PlaylistKind, country:string, category:string, signal?:AbortSignal){
  let url: string;

  if (source === 'iptvOrg') {
    if (!/^[a-z]{2,24}$/.test(country) || Boolean(country) === Boolean(category))
      throw Error('کشور یا دسته را انتخاب کنید');
    url = PLAYLISTS[country as keyof typeof PLAYLISTS]?.iptvOrg
      || `https://iptv-org.github.io/iptv/${country ? 'countries' : 'categories'}/${slugify(country || category)}.m3u`;
  } else if (source === 'freeTv') {
    url = playlists.freeTv;
  } else {
    // iMerl Free-IPTV: single global playlist
    url = playlists.imerl;
  }

  const response = await fetch(url, { signal: signal || AbortSignal.timeout(15000) });
  if (!response.ok) throw Error('دریافت فهرست کانال ممکن نشد');
  return parsePlaylist(await response.text());
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}
