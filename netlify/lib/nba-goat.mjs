import { nbaFetch } from "./nba-rate.mjs";
import { createHash } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { addDays } from "./dates.mjs";
import { nbaCards, sameGame } from "./nba.mjs";

export const goatEnabled = () => !!process.env.BALLDONTLIE_KEY?.trim();
const num = x => (typeof x === "number" || typeof x === "string" && x.trim()) && Number.isFinite(+x) ? +x : null;
const name = p => [p?.first_name,p?.last_name].filter(Boolean).join(" ");
const round = x => Math.round(x * 10) / 10;
const mean = xs => xs.length ? round(xs.reduce((a,b) => a+b,0)/xs.length) : null;
const pending = new Map();
const probes = new Map();
const hash = value => createHash("sha256").update(value).digest("hex");
let active = 0;
const queue = [];

// Cache par requête, y compris les réponses vides. Aucune ancienne cote en cas de panne.
async function read(path, minutes, compact, scope) {
  const store = getStore({name:"meta",consistency:"strong"});
  const key = "nba-" + hash(scope + path);
  const endpoint = path.split("?")[0];
  const optional = !["/v1/games","/v1/stats","/v1/player_injuries"].includes(endpoint);
  if (!optional) return download(store,key,path,minutes,compact);

  // Mutualiser la lecture du refus et le premier appel entre matchs simultanés.
  const access = "nba-access-" + hash(scope + endpoint);
  if (probes.has(access)) {
    if (!await probes.get(access)) return [];
    return (await download(store,key,path,minutes,compact,access)) ?? [];
  }
  const first = (async ()=>{
    const denied = await store.get(access,{type:"json"});
    if (denied?.until > Date.now()) return null;
    return download(store,key,path,minutes,compact,access);
  })();
  probes.set(access,first.then(rows=>rows!==null,()=>false));
  try { return (await first) ?? []; }
  finally { probes.delete(access); }
}

async function download(store,key,path,minutes,compact,access) {
  const cached = await store.get(key,{type:"json"});
  if (cached?.until > Date.now()) return cached.rows;
  if (active >= 10) await new Promise(resolve => queue.push(resolve));
  else active++;
  let rows = [];
  try {
    const url = new URL(path,"https://api.balldontlie.io");
    for (let page=0; page<4; page++) {
      const r = await nbaFetch(url.href,{headers:{Authorization:process.env.BALLDONTLIE_KEY.trim()},signal:AbortSignal.timeout(3000)});
      if (access && (r.status===401 || r.status===403)) {
        await store.setJSON(access,{until:Date.now()+86400000});
        return null;
      }
      if (!r.ok) throw Error(String(r.status));
      const body = await r.json();
      if (!Array.isArray(body.data)) throw Error("Format NBA");
      rows.push(...body.data.filter(Boolean));
      if (body.meta?.next_cursor == null) break;
      url.searchParams.set("cursor",body.meta.next_cursor);
    }
    rows = compact(rows);
  } catch {
    rows = [];
    minutes = 2;
  } finally {
    if (queue.length) queue.shift()();
    else active--;
  }
  await store.setJSON(key,{rows,until:Date.now()+minutes*60000}).catch(()=>{});
  return rows;
}

function query(path, minutes, compact = rows => rows) {
  const scope = hash(process.env.BALLDONTLIE_KEY.trim());
  const id = scope + path;
  if (!pending.has(id)) pending.set(id,read(path,minutes,compact,scope).catch(()=>[]).finally(()=>pending.delete(id)));
  return pending.get(id);
}

function decimal(value) {
  const n = num(value);
  if (Math.abs(n)<100) return null;
  return Math.round((1+(n>0 ? n/100 : -100/n))*10000)/10000;
}

function market(key, names, prices, lines) {
  const outcomes = names.map((name,i)=>({name,price:decimal(prices[i]),point:num(lines?.[i])}));
  if (outcomes.some(o=>!o.price || lines && o.point == null)) return;
  if (key==="spreads" && outcomes[0].point !== -outcomes[1].point) return;
  return {key,outcomes};
}

const fresh = row => !row.updated_at || Date.parse(row.updated_at)>Date.now()-12*3600000;
function eventFor(g, rows) {
  const names = [g.home,g.away];
  const bookmakers = [];
  for (const r of rows.filter(fresh)) {
    if (!r.vendor || bookmakers.some(b=>b.title===r.vendor)) continue;
    const markets = [
      market("h2h",names,[r.moneyline_home_odds,r.moneyline_away_odds]),
      market("spreads",names,[r.spread_home_odds,r.spread_away_odds],[r.spread_home_value,r.spread_away_value]),
      market("totals",["Over","Under"],[r.total_over_odds,r.total_under_odds],[r.total_value,r.total_value])
    ].filter(Boolean);
    if (markets.length) bookmakers.push({title:r.vendor,markets});
  }
  if (bookmakers.length) return {source:"BALLDONTLIE",home_team:g.home,away_team:g.away,commence_time:g.date,bookmakers};
}

export async function goatMarkets(games) {
  if (!goatEnabled() || !games.length) return [];
  const dates = games.map(g=>g.date.slice(0,10)).sort();
  const schedule = await query(`/v1/games?start_date=${addDays(dates[0],-1)}&end_date=${dates.at(-1)}&per_page=100`,15);
  return Promise.all(games.map(async g=>{
    const match = schedule.find(m=>sameGame(g,m.home_team?.full_name,m.visitor_team?.full_name,m.datetime));
    if (!match?.id) return {};
    const rows = g.status==="scheduled" ? await query(`/v2/odds?game_ids[]=${match.id}&per_page=100`,5) : [];
    return {match,event:eventFor(g,rows.filter(r=>r.game_id===match.id))};
  }));
}

// Les ratings de la v2 sont individuels. Approximation pondérée par temps de jeu.
function advanced(rows) {
  return rows.map(r=>({
    team:r.team?.id ?? r.team_id, pace:num(r.pace), off:num(r.offensive_rating), def:num(r.defensive_rating),
    weight:num(String(r.min ?? r.minutes ?? 1).split(":")[0])
  })).filter(r=>r.weight>0 && r.pace>60 && r.pace<150 && r.off>0 && r.def>0);
}

function possessions(team) {
  const players = team?.players;
  if (!Array.isArray(players) || !players.length) return null;
  let total = 0;
  for (const p of players) {
    if (!p || p.min==="0:00") continue;
    const stats = [p.fga,p.fta,p.oreb,p.turnover ?? p.tov].map(num);
    if (stats.includes(null)) return null;
    total += stats[0]+0.44*stats[1]-stats[2]+stats[3];
  }
  return total;
}

async function performance(g,id,scorers) {
  const home = g.home_team.id===id;
  const pf = num(home ? g.home_team_score : g.visitor_team_score);
  const pa = num(home ? g.visitor_team_score : g.home_team_score);
  const duration = 48+5*Math.max(0,(g.period || 4)-4);
  const own = possessions({players:scorers});
  if (own>70 && scorers.reduce((sum,p)=>sum+p.minutes,0)>=duration*4.5) {
    return {pf,pa,pace:own*48/duration,off:pf*100/own,def:pa*100/own,scorers};
  }
  const [boxes,stats] = await Promise.all([
    query("/v1/box_scores?date="+g.date,360),
    query(`/nba/v2/stats/advanced?game_ids[]=${g.id}&period=0&per_page=100`,1440,advanced)
  ]);
  const box = boxes.find(b=>b.id===g.id);
  const players = stats.filter(s=>s.team===id);
  const weighted = key => players.reduce((n,p)=>n+p.weight*p[key],0)/players.reduce((n,p)=>n+p.weight,0);
  const poss = (possessions(box?.home_team)+possessions(box?.visitor_team))/2;
  const pace = poss>70 ? poss*48/duration : weighted("pace");
  const off = poss>70 ? pf*100/poss : weighted("off");
  const def = poss>70 ? pa*100/poss : weighted("def");
  const fallback = (home ? box?.home_team : box?.visitor_team)?.players;
  return {pf,pa,pace,off,def,advancedPace:weighted("pace"),scorers:scorers.length ? scorers : Array.isArray(fallback) ? fallback : []};
}

async function form(id,date) {
  const games = await query(`/v1/games?team_ids[]=${id}&start_date=${addDays(date,-45)}&end_date=${addDays(date,-1)}&per_page=100`,60);
  const last = games.filter(g=>g.id && g.date<date && /^Final/i.test(g.status) &&
    g.home_team_score>0 && g.visitor_team_score>0 && [g.home_team?.id,g.visitor_team?.id].includes(id))
    .sort((a,b)=>b.date.localeCompare(a.date)).slice(0,10);
  if (!last.length) return {};
  const restDays = Math.round((Date.parse(date)-Date.parse(last[0].date))/86400000)-1;
  const ids = last.map(g=>"game_ids[]="+g.id).join("&");
  const stats = await query(`/v1/stats?team_ids[]=${id}&${ids}&per_page=100`,1440,rows=>rows.map(p=>{
    const [min,sec=0] = String(p.min).split(":");
    return {game:p.game?.id,team:p.team?.id,player:p.player,minutes:+min+sec/60,
      pts:p.pts,fga:p.fga,fta:p.fta,oreb:p.oreb,turnover:p.turnover ?? p.tov};
  }).filter(p=>p.minutes>0 && p.team===id));
  const results = await Promise.all(last.map(g=>performance(g,id,stats.filter(p=>p.game===g.id))));
  const ratings = results.filter(r=>[r.pace,r.off,r.def].every(Number.isFinite));
  const avg = key=>mean(ratings.map(r=>r[key]));
  const players = new Map();
  for (const p of results.flatMap(r=>r.scorers)) {
    if (!p?.player?.id || num(p.pts)==null) continue;
    const row = players.get(p.player.id) || {player:name(p.player),pts:[],minutes:[]};
    row.pts.push(+p.pts);
    if (p.minutes>0) row.minutes.push(p.minutes);
    players.set(p.player.id,row);
  }
  const form = new Map([...players].map(([pid,p])=>[pid,{player:p.player,games:p.pts.length,
    ppg:mean(p.pts),minutes:mean(p.minutes)}]));
  return {form,recent:{games:last.length,restDays,backToBack:restDays===0,
    pf:mean(results.map(r=>r.pf)),pa:mean(results.map(r=>r.pa)),ratedGames:ratings.length,
    pace:avg("pace"),advancedPace:mean(results.map(r=>r.advancedPace).filter(Number.isFinite)),
    offensiveRating:avg("off"),defensiveRating:avg("def"),netRating:mean(ratings.map(r=>r.off-r.def))}};
}

function props(rows) {
  const out = [];
  for (const r of rows) {
    const m = r.market;
    if (!fresh(r) || !r.player_id || !["points","rebounds","assists"].includes(r.prop_type) ||
        num(r.line_value)==null || !decimal(m?.over_odds) || !decimal(m?.under_odds)) continue;
    if (!out.some(p=>p.playerId===r.player_id && p.type===r.prop_type))
      out.push({playerId:r.player_id,type:r.prop_type,line:+r.line_value,over:decimal(m.over_odds),under:decimal(m.under_odds),book:r.vendor});
  }
  return out;
}

async function enrich(card,match) {
  const {id,season,home_team,visitor_team} = match;
  const date = match.date?.slice(0,10);
  if (!date || !home_team?.id || !visitor_team?.id) return card;
  const [table,leaders,injuries,expected,lineups,offers,home,away] = await Promise.all([
    query("/v1/standings?season="+season,180),
    query(`/v1/leaders?season=${season}&stat_type=pts`,360),
    query("/v1/player_injuries?per_page=100",10),
    query(`/nba/v1/projected_lineups?game_ids[]=${id}`,10),
    query(`/v1/lineups?game_ids[]=${id}&per_page=100`,5),
    query(`/v2/odds/player_props?game_id=${id}`,5,props),
    form(home_team.id,date),form(visitor_team.id,date)
  ]);
  const names = new Map();
  function side(team,{recent,form=new Map()}) {
    const belongs = r => (r.team_id ?? r.team?.id ?? r.player?.team_id)===team.id;
    const standing = table.find(belongs);
    const scorers = leaders.filter(belongs).filter(r=>r.player?.id && num(r.value)>0);
    const projected = expected.find(r=>r.game_id===id && belongs(r));
    const starters = lineups.filter(r=>r.game_id===id && belongs(r) && r.starter===true);
    const five = starters.length===5 ? starters : Array.isArray(projected?.lineup) ? projected.lineup.filter(Boolean) : [];
    for (const r of [...five,...scorers]) if (r.player?.id) names.set(r.player.id,name(r.player));
    let penalty = 0;
    const unavailable = injuries.filter(belongs).map(r=>{
      const pid = r.player?.id;
      const ppg = form.get(pid)?.ppg ?? num(scorers.find(l=>l.player.id===pid)?.value);
      const weight = /^out$/i.test(r.status) ? 1 : /^doubtful$/i.test(r.status) ? 0.5 : 0;
      if (pid && !starters.some(s=>s.player?.id===pid)) penalty += weight*Math.min(5,Math.max(0,ppg-10)*0.22);
      return {player:name(r.player),status:r.status,returnDate:r.return_date,ppg};
    });
    return {recent,standing:standing && {rank:standing.conference_rank,wins:standing.wins,losses:standing.losses},
      leaders:form.size ? [...form.values()].sort((a,b)=>b.ppg-a.ppg).slice(0,3) : scorers.slice(0,3).map(r=>({player:name(r.player),ppg:+r.value})),
      lineup:five.length ? {status:five===starters ? "confirmed" : projected.status || "expected",players:five.map(r=>name(r.player))} : undefined,
      injuries:unavailable,adjustment:round(-Math.min(8,penalty)-(recent?.backToBack ? 1.5 : 0))};
  }
  const sides = [side(home_team,home),side(visitor_team,away)];
  const goat = {home:sides[0],away:sides[1],playerProps:offers.filter(p=>names.has(p.playerId)).slice(0,6)
    .map(p=>({...p,player:names.get(p.playerId)}))};
  const projected = sides.map((team,i)=>{
    const a = team.recent, b = sides[1-i].recent;
    const base = card.projected?.[i];
    let recent;
    if (a?.games>=5 && b?.games>=5) {
      recent = (a.pf+b.pa)/2;
      if (a.ratedGames>=5 && b.ratedGames>=5) {
        const pace = (a.pace+b.pace)/2;
        recent = (a.offensiveRating+b.defensiveRating)*pace/200;
      }
    }
    if (base==null && recent==null) return null;
    const estimate = base==null ? recent : recent==null ? base : base+0.4*Math.max(-15,Math.min(15,recent-base));
    return round(estimate+team.adjustment);
  });
  return {...card,goat,projected:projected.every(Number.isFinite) ? projected : null};
}

export async function analysisCards(games,teams,events) {
  const cards = nbaCards(games,teams,events);
  if (!goatEnabled()) return cards;
  const markets = await goatMarkets(games);
  return Promise.all(cards.map(async (card,i)=>{
    const {match,event} = markets[i];
    if (!match) return card;
    if (event) {
      const extra = (card.odds?.bookmakers || []).filter(b=>!event.bookmakers.some(x=>x.title.toLowerCase()===b.title?.toLowerCase()));
      card.odds = {...event,bookmakers:[...event.bookmakers,...extra]};
    }
    return enrich(card,match).catch(()=>card);
  }));
}
