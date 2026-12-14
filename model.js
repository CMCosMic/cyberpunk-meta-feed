const ORIGIN = "https://cyberpunk-tcg-sim.online";
const META = ORIGIN + "/meta";
const credit = {name:"Cyberpunk TCG Simulator",url:META};
function simulatorUrl(value) {
  const u = new URL(value);
  if (u.origin !== ORIGIN || u.username || u.password) throw Error("Use a public simulator URL.");
  return u.href;
}
function nonempty(v,label) {
  if (typeof v !== "string" || !v.trim()) throw Error("Missing " + label + ".");
  return v.trim();
}
function dateOnly(v) {
  if (!/^\d{4}-\d\d-\d\d$/.test(v) || new Date(v+"T00:00:00Z").toJSON()?.slice(0,10)!==v) throw Error("Use a valid YYYY-MM-DD date.");
  return v;
}
function integer(v,label) {
  if (!Number.isSafeInteger(v) || v<=0) throw Error(label+" must be a positive whole number.");
  return v;
}
function deckEntry(d) {
  const url=simulatorUrl(d.url);
  const id=nonempty(d.id || url,"stable deck ID");
  if (!Array.isArray(d.cards) || !d.cards.length) throw Error("This deck needs at least one identified card.");
  if (!Array.isArray(d.legends) || !d.legends.length) throw Error("Enter the deck's legends.");
  return {id,name:nonempty(d.name,"deck name"),author:d.author?nonempty(d.author,"author"):null,dateUpdated:d.dateUpdated?dateOnly(d.dateUpdated):null,
    ...(d.source?{source:simulatorUrl(d.source),reportDate:dateOnly(d.reportDate)}:{}),
    legends:d.legends.map(v=>nonempty(v,"legend")),archetype:d.archetype||null,
    eventName:d.eventName||null,eventDate:d.eventDate?dateOnly(d.eventDate):null,
    eventPlayerCount:d.eventPlayerCount??null,placing:d.placing||null,record:d.record||null,
    description:d.description||null,url,cards:d.cards.map((c,i)=>{
      const label="Card "+(i+1);
      const row={quantity:integer(c.quantity,label+" quantity")};
      if (c.tcgplayerProductId!=null) row.tcgplayerProductId=integer(c.tcgplayerProductId,label+" product ID");
      if(c.simulatorCardId)row.simulatorCardId=nonempty(c.simulatorCardId,label+" simulator ID");
      if(["main","sideboard"].includes(c.zone))row.zone=c.zone;
      if (c.set || c.number || (!row.tcgplayerProductId && !row.simulatorCardId)) {
        row.set=nonempty(c.set,label+" set");
        row.number=nonempty(c.number,label+" printed number");
      }
      row.printingStatus=c.printingStatus||"unspecified";
      return row;
    })};
}
function periodEntry(p) {
  const start=dateOnly(p.start), end=dateOnly(p.end),source=simulatorUrl(p.source);
  if (start>end) throw Error("Period ends before it starts.");
  if (!Array.isArray(p.entries) || !p.entries.length) throw Error("No archetypes in this period.");
  const percent=(v,label)=>{
    if(v==null) return null;
    if(typeof v!=="number" || !Number.isFinite(v) || v<0 || v>100) throw Error("Invalid "+label+".");
    return v;
  };
  return {start,end,source,totalGames:p.totalGames??null,totalDecks:p.totalDecks??null,matchups:p.matchups||[],entries:p.entries.map(e=>{
    const sharePct=percent(e.sharePct,"share"),winRatePct=percent(e.winRatePct,"win rate"),games=e.games??null;
    if(sharePct!==null && !["decks","games"].includes(e.shareBasis)) throw Error("Choose whether share measures decks or games.");
    if(games!==null && (!Number.isSafeInteger(games)||games<0)) throw Error("Invalid games count.");
    if([sharePct,winRatePct,games].every(v=>v===null)) throw Error("No reported metrics for "+e.name+".");
    const name=nonempty(e.name,"archetype");
    return {name,shareBasis:sharePct===null?null:e.shareBasis,sharePct,winRatePct,games,decks:e.decks??null,
      legends:e.legends||name.split(/\s+\/\s+/),exampleDeckId:e.exampleDeckId||null};
  })};
}
function emptyFeed(){return {schemaVersion:2,source:credit,decks:[],meta:[],cardList:{},history:{weeklyReports:0}};}
function mergeFeed(base, incoming){
  if(![1,2].includes(base?.schemaVersion) || ![1,2].includes(incoming?.schemaVersion)) throw Error("Unrecognized feed version.");
  const merged=emptyFeed();
  const decks=new Map(), periods=new Map();
  for(const feed of [base,incoming]){
    if(!Array.isArray(feed.decks)||!Array.isArray(feed.meta))throw Error("Invalid feed structure.");
    for(const input of feed.decks){const d=deckEntry(input), old=decks.get(d.id);if(!old||(old.dateUpdated||"")<=(d.dateUpdated||""))decks.set(d.id,d);}
    for(const input of feed.meta){const p=periodEntry(input);periods.set(JSON.stringify([p.source,p.start,p.end]),p);}
  }
  merged.decks=[...decks.values()];merged.meta=[...periods.values()].sort((a,b)=>a.start.localeCompare(b.start));
  for(const p of merged.meta){
    for(const e of p.entries){
      const key=names=>names.map(s=>s.toLowerCase().trim()).sort().join("|");
      const candidates=merged.decks.filter(d=>d.source===p.source && (d.archetype===e.name || d.name===e.name || key(d.legends)===key(e.legends)));
      e.exampleDeckId=candidates.some(d=>d.id===e.exampleDeckId)?e.exampleDeckId:candidates[0]?.id||null;
      for(const d of candidates)d.archetype=e.name;
    }
  }
  const known={...base.cardList,...incoming.cardList};
  for(const d of merged.decks)for(const c of d.cards){
    if(!c.simulatorCardId || Object.hasOwn(merged.cardList,c.simulatorCardId))continue;
    merged.cardList=Object.defineProperty(merged.cardList,c.simulatorCardId,{enumerable:true,value:known[c.simulatorCardId]?.printings?known[c.simulatorCardId]:{printings:[]}});
  }
  merged.history.weeklyReports=new Set(merged.meta.map(p=>p.source.match(/weekly-meta-(\d{4}-w\d{2})/)?.[1]).filter(Boolean)).size;
  return merged;
}
