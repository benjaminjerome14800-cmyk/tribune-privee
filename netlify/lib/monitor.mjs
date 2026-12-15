// Reporting only. Never change selection, settlement or publication.
const round=n=>Math.round(n*10000)/10000;
function measure(list){
 const days=new Map();let total=0,net=0,flat=0,hits=0;
 for(const x of list){
  const u=x.won?x.odd-1:-1;
  total+=x.stake;net+=u*x.stake;flat+=u;hits+=Number(x.won);
  days.set(x.date,(days.get(x.date)||0)+u*x.stake);
 }
 let high=0,value=0,drop=0;
 for(const day of [...days.keys()].sort()){value+=days.get(day);high=Math.max(high,value);drop=Math.max(drop,high-value)}
 const paired=list.filter(x=>x.prob>0&&x.prob<1&&x.mkt>0&&x.mkt<1);
 const score=k=>paired.length?round(paired.reduce((s,x)=>s+(x[k]-Number(x.won))**2,0)/paired.length):null;
 return {n:list.length,hits,total:round(total),net:round(net),roi:total?round(100*net/total):null,flat:list.length?round(100*flat/list.length):null,drop:round(drop),paired:paired.length,brier:score('prob'),market:score('mkt')};
}
export function monitor(bets){
 const valid=bets.filter(x=>Number.isFinite(x.odd)&&x.odd>1&&Number.isFinite(x.stake)&&x.stake>0&&typeof x.won==='boolean');
 const seen=new Map(),seenMatch=new Map(),flags=[],matchFlags=[];
 for(const x of valid.slice().sort((a,b)=>a.date.localeCompare(b.date))){
  const key=JSON.stringify([x.match,x.market,x.sport]);
  const prev=seen.get(key);
  if(prev&&Date.parse(x.date)-Date.parse(prev)<=86400000)flags.push({match:x.match,market:x.market,date:x.date,prev});
  seen.set(key,x.date);
  const matchKey=JSON.stringify([x.match,x.sport]);
  const previous=seenMatch.get(matchKey);
  if(previous&&Date.parse(x.date)-Date.parse(previous.date)<=86400000&&previous.market!==x.market)
   matchFlags.push({match:x.match,date:x.date,market:x.market,prev:previous.date,prevMarket:previous.market});
  seenMatch.set(matchKey,{date:x.date,market:x.market});
 }
 const segments=[...new Set(valid.map(x=>x.sport))].map(sport=>({sport,...measure(valid.filter(x=>x.sport===sport))}));
 const versions=[...new Set(valid.map(x=>x.version).filter(Boolean))].map(version=>({version,...measure(valid.filter(x=>x.version===version&&x.single&&x.beforeStart&&x.realPrice))}));
 return {invalid:bets.length-valid.length,all:measure(valid),segments,flags,matchFlags,versions,unversioned:valid.filter(x=>!x.version).length};
}
