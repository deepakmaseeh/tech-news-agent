import { isIP } from 'node:net';

export function isPrivateIp(ip:string):boolean {
  const version=isIP(ip);
  if(version===4) {
    const [a=0,b=0,c=0]=ip.split('.').map(Number);
    return a===0 || a===10 || a===127 || a>=224 ||
      (a===100&&b>=64&&b<=127) || (a===169&&b===254) ||
      (a===172&&b>=16&&b<=31) || (a===192&&b===0&&c===0) ||
      (a===192&&b===0&&c===2) || (a===192&&b===168) || (a===192&&b===88&&c===99) ||
      (a===198&&(b===18||b===19||b===51&&c===100)) ||
      (a===203&&b===0&&c===113);
  }
  if(version===6) {
    const value=ip.toLowerCase().split('%')[0]!;
    if(value.startsWith('::ffff:')) {
      const tail=value.slice(7);
      if(tail.includes('.')) return isPrivateIp(tail);
      const parts=tail.split(':');
      if(parts.length===2) {
        const hi=parseInt(parts[0]!,16),lo=parseInt(parts[1]!,16);
        if(Number.isFinite(hi)&&Number.isFinite(lo)) return isPrivateIp(`${hi>>8}.${hi&255}.${lo>>8}.${lo&255}`);
      }
      return true;
    }
    if(value==='::1'||value==='::') return true;
    if(value.startsWith('fc')||value.startsWith('fd')||value.startsWith('fe8')||value.startsWith('fe9')||value.startsWith('fea')||value.startsWith('feb')||value.startsWith('ff')) return true;
    // Only global-unicast 2000::/3 is permitted; reject documentation, ORCHID and 6to4 ranges.
    const first=parseInt(value.split(':')[0]!,16);
    if(!Number.isFinite(first)||first<0x2000||first>0x3fff) return true;
    if(value.startsWith('2001:db8:')||value.startsWith('2001:10:')||value.startsWith('2002:')) return true;
    return false;
  }
  return true;
}

export function normalizeUrl(raw:string):string {
  const u=new URL(raw);
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password) throw new Error('Only public HTTP/HTTPS article URLs are accepted.');
  u.hash='';
  for(const key of [...u.searchParams.keys()]) if(/^(utm_|fbclid|gclid|mc_cid|mc_eid)/i.test(key)) u.searchParams.delete(key);
  if(u.pathname.length>1) u.pathname=u.pathname.replace(/\/$/,'');
  return u.toString();
}

export function cleanText(htmlOrText:string):string {
  return htmlOrText.replace(/<script[\s\S]*?<\/script>/gi,' ').replace(/<style[\s\S]*?<\/style>/gi,' ')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"')
    .replace(/&#39;/g,"'").replace(/\s+/g,' ').trim().slice(0,30000);
}
