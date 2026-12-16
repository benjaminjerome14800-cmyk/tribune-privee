import test from "node:test";
import assert from "node:assert/strict";
import { getStore } from "@netlify/blobs";
import { nbaDay, standings, nbaCards, nbaCandidates, settleNba } from "../netlify/lib/nba.mjs";
import { refreshOdds, cachedOdds } from "../netlify/lib/tennis-odds.mjs";
import { generateProposes, getProposes, settleProposes, proposesSummary } from "../netlify/lib/proposes.mjs";
import { betPost } from "../netlify/lib/com.mjs";
import api from "../netlify/functions/nba.mjs";

const date = "2099-01-02", kickoff = "2099-01-01T23:30Z";
const game = { id:"espn-1", home:"Boston Celtics", away:"LA Clippers", date:kickoff, status:"scheduled" };
const event = { home_team:game.home, away_team:"Los Angeles Clippers", commence_time:kickoff,
  bookmakers:[{title:"Winamax (FR)", markets:[
    {key:"h2h", outcomes:[{name:game.home, price:1.6},{name:"Los Angeles Clippers",price:2.5}]},
    {key:"spreads", outcomes:[{name:game.home, point:-5, price:1.91},{name:"Los Angeles Clippers", point:5, price:1.91}]},
    {key:"totals", outcomes:[{name:"Over",point:215.5,price:1.92},{name:"Under",point:215.5,price:1.92}]}
  ]}] };
const teams = [game.home,game.away].map((name,i) => ({name,wins:12,losses:8,pf:120-10*i,pa:110+10*i}));
const cards = nbaCards([game],teams,[event]);
const picks = nbaCandidates(cards);
const final = {...game,hs:110,as:105,status:"final"};

test("ESPN conserve les matchs de la journée parisienne et met le direct en cache",async t => {
  const e = {id:"1",date:kickoff,status:{type:{state:"in",shortDetail:"Q3"}},competitions:[{competitors:[
    {homeAway:"away",team:{displayName:game.away},score:"77"},
    {homeAway:"home",team:{displayName:game.home},score:"80"}]}]};
  const fetch = t.mock.method(globalThis,"fetch",async () => Response.json({events:[e,{...e,date:"2099-01-01T20:00Z"}]}));
  const d = await nbaDay(date);
  assert.deepEqual(d.games,[{...game,status:"live",hs:80,as:77,detail:"Q3"}]);
  await nbaDay(date);
  assert.equal(fetch.mock.callCount(),1);
});

test("BALLDONTLIE prend le relais si ESPN est indisponible",async t => {
  process.env.BALLDONTLIE_KEY = "demo";
  t.after(() => delete process.env.BALLDONTLIE_KEY);
  t.mock.method(globalThis,"fetch",async (url,opts) => {
    if (url.includes("espn")) return new Response(null,{status:503});
    assert.equal(opts.headers.Authorization,"demo");
    return Response.json({data:[{id:3,datetime:"2099-02-03T01:00Z",status:"Final/OT",home_team:{full_name:game.home},visitor_team:{full_name:game.away},home_team_score:123,visitor_team_score:120}]});
  });
  const d = await nbaDay("2099-02-03");
  assert.equal(d.source,"BALLDONTLIE");
  assert.equal(d.games[0].status,"final");
  assert.equal(d.games[0].hs,123);
});

test("panne sans clé de secours, message et liste vide",async t => {
  t.mock.method(globalThis,"fetch",async () => {throw Error()});
  const d = await nbaDay("2099-03-04");
  assert.match(d.message,/indisponibles/);
  assert.deepEqual(d.games,[]);
});

test("classement ESPN par conférence et moyennes de points",async t => {
  const entries = teams.map(x => ({team:{displayName:x.name},stats:Object.entries({wins:12,losses:8,winPercent:.6,avgPointsFor:x.pf,avgPointsAgainst:x.pa}).map(([name,value])=>({name,value}))}));
  t.mock.method(globalThis,"fetch",async () => Response.json({children:[{name:"East",standings:{entries}}]}));
  const table = await standings();
  assert.equal(table.teams[0].conference,"East");
  assert.deepEqual(nbaCards([game],table.teams,[event])[0].projected,[120,110]);
});

test("les six côtés des trois marchés sont associés au bon match et réglés",() => {
  assert.equal(picks.length,6);
  assert.deepEqual(picks.map(l => settleNba(l,[final]).status),["won","lost","void","void","lost","won"]);
  assert.equal(settleNba(picks[0],[game]),null);
  assert.equal(settleNba(picks[0],[{...game,status:"void"}]).status,"void");
  assert.equal(settleNba(picks[3],[{...final,id:"bdl-3",away:event.away_team,as:107}]).status,"won");
  assert.equal(nbaCandidates(nbaCards([game],teams,[{...event,away_team:"Los Angeles Lakers"}])).length,0);
  assert.equal(nbaCandidates(nbaCards([game],[],[event])).length,0);
});

test("cotes en cache, une requête NBA par créneau, aucun débit visiteur",async t => {
  process.env.ODDS_API_KEY = "demo";
  t.after(() => delete process.env.ODDS_API_KEY);
  const f = t.mock.method(globalThis,"fetch",async url => {
    assert.match(url,/basketball_nba.*markets=h2h,spreads,totals/);
    return Response.json([event],{headers:{"x-requests-remaining":"490"}});
  });
  await refreshOdds("nba");
  await refreshOdds("nba");
  assert.deepEqual((await cachedOdds("nba")).events,[event]);
  assert.equal(f.mock.callCount(),1);
});

test("proposition NBA unique, privée avant règlement, bilan réservé aux admins",async () => {
  assert.equal(await generateProposes(date,cards,[]),1);
  assert.equal(await generateProposes(date,cards,[]),1);
  const p = (await getProposes(date)).list[0];
  assert.equal(p.confiance,"chiffres");
  assert.match(betPost(p,false).tg,/#NBA/);
  assert.ok(!betPost(p,false).x.includes(p.legs[0].market));
  assert.equal((await api(new Request("https://site.test/api/nba?r=proposes"))).status,401);
  await getStore("meta").setJSON("nba-"+date,{games:[{...final,hs:130}],until:Date.now()+60000});
  await settleProposes([date]);
  assert.equal((await proposesSummary()).paris,1);
  assert.equal((await api(new Request("https://site.test/api/nba?r=bilan"))).status,401);
  assert.equal((await proposesSummary()).derniers[0].status,"won");
  assert.equal((await api(new Request("https://site.test/api/nba?r=gratuit"))).status,200);
});

test("tennis ESPN sans projection payante, publication et règlement", async () => {
  const d = "2099-04-10";
  const m = {source:"espn",st:"scheduled",d:d+"T12:00Z",id:25,n1:"Jean A",n2:"Paul B",prob:75,odds:{market1:60,o1:1.65,o2:2.4,book:"Winamax"}};
  assert.equal(await generateProposes(d,[],[m]),1);
  await getStore("tennis-espn").setJSON("season-"+new Date().getUTCFullYear(),{atp:{25:{st:"F",w:"a",sets:[[6,1],[6,2]]}}});
  await settleProposes([d]);
  assert.equal((await getProposes(d)).list[0].status,"won");
});

test("les relevés tennis sont limités à trois tournois, dont un WTA", async t => {
  process.env.ODDS_API_KEY = "demo";
  t.after(() => delete process.env.ODDS_API_KEY);
  const calls = [];
  t.mock.method(globalThis,"fetch",async url => {
    if (url.includes("/sports?")) return Response.json(["atp_a","atp_b","atp_c","wta_d"].map(id => ({key:"tennis_"+id,active:true})));
    calls.push(url);
    return Response.json([]);
  });
  await refreshOdds("tennis");
  assert.equal(calls.length,3);
  assert.ok(calls.every(url => url.includes("regions=fr&markets=h2h&")));
  assert.ok(calls.some(url => url.includes("tennis_wta_")));
});

test("l'agent reçoit les statistiques NBA et sa validation accompagne le pari",async t => {
  process.env.GROQ_API_KEY = "demo";
  process.env.GROQ_MODEL = "test";
  t.after(() => { delete process.env.GROQ_API_KEY; delete process.env.GROQ_MODEL; });
  const inputs = [];
  t.mock.method(globalThis,"fetch",async (_,opts) => {
    inputs.push(JSON.parse(opts.body).messages[1].content);
    const content = JSON.stringify({verdict:"publier",confiance:"moyenne",analyse:"Analyse de test"});
    return Response.json({choices:[{message:{content}}]});
  });
  const d = "2099-01-03";
  await generateProposes(d,cards,[]);
  assert.match(inputs[0],/Boston Celtics/);
  assert.match(inputs[0],/"projection":\[120,110\]/);
  assert.equal((await getProposes(d)).list[0].analysis,"Analyse de test");
});
