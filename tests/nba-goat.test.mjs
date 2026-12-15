import test from "node:test";
import assert from "node:assert/strict";
import { analysisCards } from "../netlify/lib/nba-goat.mjs";
import { nbaCards, nbaCandidates } from "../netlify/lib/nba.mjs";
import { frBook } from "../netlify/lib/proposes.mjs";
import { addDays } from "../netlify/lib/dates.mjs";

const game = {id:"espn-42",date:"2099-02-03T01:00Z",home:"Boston Celtics",away:"LA Clippers",status:"scheduled"};
const teams = [game.home,game.away].map(name=>({name,wins:15,losses:10,pf:110,pa:110}));
const match = {id:4,datetime:game.date,date:"2099-02-02",season:2098,
  home_team:{id:1,full_name:game.home},visitor_team:{id:2,full_name:"Los Angeles Clippers"}};
const player = {id:22,team_id:1,first_name:"Joe",last_name:"Test"};
const history = Array.from({length:11},(_,i)=>({...match,id:100+i,status:"Final",
  date:addDays(match.date,-1-i*2),home_team_score:120,visitor_team_score:110}));

function setup(t,key) {
  const old = process.env.BALLDONTLIE_KEY;
  if (key) process.env.BALLDONTLIE_KEY = key;
  else delete process.env.BALLDONTLIE_KEY;
  t.after(()=>{ if (old==null) delete process.env.BALLDONTLIE_KEY; else process.env.BALLDONTLIE_KEY=old; });
}

test("sans clé, mêmes cartes ESPN et aucun appel",async t=>{
  setup(t);
  const mock = t.mock.method(globalThis,"fetch",async()=>{ throw Error(); });
  assert.deepEqual(await analysisCards([game],teams,[]),nbaCards([game],teams,[]));
  assert.equal(mock.mock.callCount(),0);
});

test("GOAT combine les dix derniers matchs, le repos, un leader absent et les marchés v2",async t=>{
  setup(t,"mock");
  const mock = t.mock.method(globalThis,"fetch",async url=>{
    const {pathname,searchParams:q} = new URL(url);
    const data = rows=>Response.json({data:rows});
    switch (pathname) {
      case "/v1/games": return data(q.has("team_ids[]") ? history : [match]);
      case "/v1/leaders": return data([{player,value:30}]);
      case "/v1/player_injuries": return data([{player,status:"Out"}]);
      case "/v1/standings": return data([{team:match.home_team,conference_rank:3}]);
      case "/nba/v1/projected_lineups": return data([{game_id:4,team_id:1,status:"expected",lineup:[{player}]}]);
      case "/v1/lineups": return new Response(null,{status:503});
      case "/v2/odds": return data([{game_id:4,vendor:"draftkings",moneyline_home_odds:-125,moneyline_away_odds:110,
        spread_home_value:"-2",spread_away_value:"2",spread_home_odds:-110,spread_away_odds:-110,
        total_value:"218.5",total_over_odds:-110,total_under_odds:-110}]);
      case "/v2/odds/player_props": return data([{player_id:22,prop_type:"points",line_value:"29.5",vendor:"book",market:{over_odds:-110,under_odds:100}}]);
      case "/nba/v2/stats/advanced": return data([{team:{id:1},pace:100,offensive_rating:120,defensive_rating:110}]);
      case "/v1/box_scores": {
        const team = {players:[{fga:90,fta:0,oreb:5,turnover:15}]};
        return data([{id:history.find(g=>g.date===q.get("date")).id,home_team:team,visitor_team:team}]);
      }
      default: return data([]);
    }
  });
  const [card] = await analysisCards([game],teams,[]);
  const {home,playerProps} = card.goat;
  assert.equal(home.recent.games,10);
  assert.equal(home.recent.netRating,10);
  assert.equal(home.recent.advancedPace,100);
  assert.equal(home.recent.backToBack,true);
  assert.equal(home.standing.rank,3);
  assert.equal(home.lineup.status,"expected");
  assert.equal(playerProps[0].line,29.5);
  // 110 + 40 % de la différence récente - 1,5 de fatigue - 4,4 pour le leader.
  assert.deepEqual(card.projected,[108.1,108.5]);
  const picks = nbaCandidates([card]);
  assert.equal(picks.length,6);
  assert.equal(picks[0].odd,1.8);
  assert.equal(picks[0].book,"draftkings");
  const count = mock.mock.callCount();
  const fr = {home_team:game.home,away_team:game.away,commence_time:game.date,bookmakers:[
    {title:"Winamax",markets:[{key:"h2h",outcomes:[{name:game.home,price:1.7},{name:game.away,price:2.1}]}]}]};
  const [mixed] = await analysisCards([game],teams,[fr]);
  const [pick] = nbaCandidates([mixed],frBook);
  assert.equal(pick.nbooks,2);
  assert.equal(pick.odd,1.7);
  assert.equal(mock.mock.callCount(),count);
  assert.ok(mock.mock.calls.every(c=>c.arguments[1].headers.Authorization==="mock"));
});

test("ALL-STAR calcule les ratings et l'absence du meilleur marqueur inverse le favori",async t=>{
  setup(t,"all-star");
  let injured = false;
  const mock = t.mock.method(globalThis,"fetch",async url=>{
    const {pathname,searchParams:q} = new URL(url);
    const data = rows=>Response.json({data:rows});
    if (pathname==="/v1/games") return data(q.has("team_ids[]") ? history : [match]);
    if (pathname==="/v1/player_injuries") return data(injured ? [{player,status:"Out"}] : []);
    if (pathname==="/v1/stats") {
      const id = +q.get("team_ids[]");
      return data(q.getAll("game_ids[]").map(Number).flatMap(idGame=>
        Array.from({length:8},(_,i)=>({game:{id:idGame},team:{id},min:i===0?"33:30":"29:30",
          player:i===0 && id===1 ? player : {id:500+10*id+i},pts:i===0?30:12,
          fga:11,fta:0,oreb:1,turnover:i<4?2:3}))));
    }
    return new Response(null,{status:403});
  });
  const [healthy] = await analysisCards([game],teams,[]);
  assert.deepEqual(healthy.goat.home.leaders[0],{player:"Joe Test",ppg:30,minutes:33.5,games:10});
  assert.equal(healthy.goat.home.recent.ratedGames,10);
  assert.equal(healthy.goat.home.recent.netRating,10);
  assert.deepEqual(healthy.projected,[112.5,108.5]);
  injured = true;
  const now = Date.now();
  t.mock.method(Date,"now",()=>now+11*60000);
  const [out] = await analysisCards([game],teams,[]);
  assert.deepEqual(out.projected,[108.1,108.5]);
  assert.equal(mock.mock.calls.filter(c=>c.arguments[0].includes("/v1/standings")).length,1);
});

test("un 401 GOAT bloque le chemin 24 h même pour un autre match",async t=>{
  setup(t,"denied");
  const {goatMarkets} = await import("../netlify/lib/nba-goat.mjs");
  const second = {...game,home:"Toronto Raptors"};
  let calls = 0;
  t.mock.method(globalThis,"fetch",async url=>{
    if (url.includes("/v1/games")) return Response.json({data:[{...match,id:4+calls},{...match,id:52,home_team:{full_name:second.home}}]});
    calls++;
    return new Response(null,{status:401});
  });
  const now = Date.now();
  let hours = 0;
  t.mock.method(Date,"now",()=>now+hours*3600000);
  await goatMarkets([game,second]);
  assert.equal(calls,1);
  hours = 23;
  await goatMarkets([game]);
  assert.equal(calls,1);
  hours = 25;
  await goatMarkets([game]);
  assert.equal(calls,2);
});
