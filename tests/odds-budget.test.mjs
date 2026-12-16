import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { config, oddsSlot } from "../netlify/functions/odds-cron.mjs";
import { refreshOdds } from "../netlify/lib/tennis-odds.mjs";
import { atpEngine } from "../netlify/lib/tennis-model.mjs";

function enable(t) {
  const old = process.env.ATP_BDL;
  Object.assign(process.env,{ATP_BDL:"1",BALLDONTLIE_KEY:"test",ODDS_API_KEY:"test"});
  t.after(()=>{
    delete process.env.ODDS_API_KEY;
    delete process.env.BALLDONTLIE_KEY;
    if (old==null) delete process.env.ATP_BDL;
    else process.env.ATP_BDL = old;
  });
}

test("budget de 31 jours pour les sept jours de départ possibles",t=>{
  enable(t);
  const hours = config.schedule.split(" ")[1].split(",").map(Number);
  const totals = [];
  for (let start=1;start<=7;start++) {
    let credits = 0;
    for (let d=0;d<31;d++) {
      const slots = hours.map(h=>oddsSlot(new Date(Date.UTC(2026,0,start+d,h,48))));
      assert.equal(slots.filter(s=>s==="tennis").length,1);
      credits += 3*slots.filter(s=>s==="nba").length+1+3; // +3 : rattrapage NBA de proposes-cron (au plus un par jour)
    }
    totals.push(credits);
  }
  assert.equal(Math.max(...totals),472);
});

test("ATP GOAT utilise la cote BDL malgré le cache FR et ne relève qu'une WTA active par jour",async t=>{
  enable(t);
  const urls = [];
  t.mock.method(globalThis,"fetch",async url=>{
    urls.push(url);
    return Response.json(url.includes("/sports?") ? ["atp_a","wta_b","wta_c","wta_d"].map((id,i)=>({key:"tennis_"+id,active:i!==1})) : []);
  });
  await refreshOdds("tennis",new Date("2026-02-02T06:48Z"));
  await refreshOdds("tennis",new Date("2026-02-02T19:48Z"));
  assert.equal(urls.length,2);
  assert.match(urls[1],/tennis_wta_c\/odds/);
  const tour = {id:1,name:"Paris",start:new Date().toISOString().slice(0,10)};
  const m = {id:7,t:tour,a:1,b:2,na:"Alex Dupont",nb:"Bob Martin",st:"P",sets:[],ri:1};
  await getStore("tennis-odds").setJSON("odds-atp",{at:Date.now(),events:[
    {home:m.na,away:m.nb,books:[{title:"Winamax",o1:2,o2:2}]}]});
  await getStore("atp").setJSON("state",{tours:[tour],matches:{7:m},stats:{},at:{odds:Date.now()},
    tier:{goat:true},odds:{7:[{v:"draftkings",a:1.5,b:2.6,p1:1}]}});
  const result = await atpEngine({refresh:false});
  assert.equal(result.today[0].odds.book,"DraftKings");
  assert.equal(result.today[0].odds.o1,1.5);
});

test("le limiteur NBA libère les places après une minute glissante",async t=>{
  const {nbaFetch} = await import("../netlify/lib/nba-rate.mjs");
  let now = 1000;
  t.mock.method(Date,"now",()=>now);
  const mock = t.mock.method(globalThis,"fetch",()=>null);
  for (let i=0;i<58;i++) nbaFetch("test");
  now += 59999;
  assert.throws(()=>nbaFetch("test"),/Limite NBA/);
  assert.equal(mock.mock.callCount(),58);
  now++;
  nbaFetch("test");
  assert.equal(mock.mock.callCount(),59);
});

test("rattrapage des cotes NBA seulement en journée, avant les matchs du soir",async ()=>{
  const {nbaCatchUp} = await import("../netlify/functions/proposes-cron.mjs");
  assert.equal(nbaCatchUp(new Date("2026-12-16T10:59Z")),false);
  assert.equal(nbaCatchUp(new Date("2026-12-16T11:03Z")),true);
  assert.equal(nbaCatchUp(new Date("2026-12-16T21:33Z")),true);
  assert.equal(nbaCatchUp(new Date("2026-12-16T22:03Z")),false);
});
