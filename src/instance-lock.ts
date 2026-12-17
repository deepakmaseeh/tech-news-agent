import fs from 'node:fs';
import path from 'node:path';

export function acquireInstanceLock(dataDir:string) {
  fs.mkdirSync(dataDir,{recursive:true});
  const lockPath=path.join(dataDir,'application.lock');
  const create=()=>{
    const fd=fs.openSync(lockPath,'wx');
    fs.writeFileSync(fd,JSON.stringify({pid:process.pid,startedAt:new Date().toISOString()}));
    fs.closeSync(fd);
  };
  try { create(); }
  catch(error) {
    if((error as NodeJS.ErrnoException).code!=='EEXIST') throw error;
    let pid:number|undefined;
    try { pid=Number(JSON.parse(fs.readFileSync(lockPath,'utf8')).pid); } catch {}
    let alive=false;
    if(pid && Number.isInteger(pid)) { try { process.kill(pid,0); alive=true; } catch(e) { alive=(e as NodeJS.ErrnoException).code==='EPERM'; } }
    if(alive) throw new Error(`Another application instance appears to be running (PID ${pid}). Stop it before starting another bot instance.`);
    fs.rmSync(lockPath,{force:true});
    create();
  }
  const release=()=>{try {const data=JSON.parse(fs.readFileSync(lockPath,'utf8'));if(data.pid===process.pid)fs.rmSync(lockPath,{force:true});}catch{}};
  process.once('exit',release);
  return release;
}
