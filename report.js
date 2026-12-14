(() => {
  const source = location.origin + location.pathname.replace(/\/$/, "");
  const text = n => n?.textContent?.trim().replace(/\s+/g," ") || "";
  if (/\/meta(?:\/weekly)?$/.test(source)) {
    const reports = [...document.querySelectorAll("main h2 a[href], main h3 a[href], main a[href]")].filter(a =>
      a.origin === location.origin && /^\/meta\/[^/]+\/?$/.test(a.pathname) &&
      (/weekly-meta-|\/season-\d/.test(a.pathname) || /results and top \d+ decklists/i.test(text(a))));
    return {links:[...new Set(reports.map(a=>a.href))],archive:[...document.querySelectorAll("main a[href]")].find(a=>a.origin===location.origin && a.pathname.replace(/\/$/,"")==="/meta/weekly")?.href};
  }
  const title = document.querySelector("#report-title");
  const label = text(title?.previousElementSibling);
  const yr = label.match(/\b(20\d\d)\b/)?.[1] || source.match(/weekly-meta-(20\d\d)-w/)?.[1];
  if(!yr) return {error:"Missing report year"};
  const range = label.match(/\b([A-Z][a-z]{2,8})\s+(\d{1,2})(?:\s*[\u2013\u2014-]\s*(?:([A-Z][a-z]{2,8})\s+)?(\d{1,2}))?/i);
  if(!range)return {error:"Missing report date range"};
  const date=(mon,day,year)=>new Date(mon+" "+day+", "+year+" 12:00:00 GMT").toISOString().slice(0,10);
  const end=date(range[3]||range[1],range[4]||range[2],yr);
  let start=date(range[1],range[2],yr);
  if(start>end)start=date(range[1],range[2],Number(yr)-1);
  const entries=[],decks=[];
  const body=document.querySelector("main")?.innerText||"";
  const eventName=/tournament/i.test(label)?text(title).replace(/\s+meta report$/i,""):null;
  const totalGames=(/weekly/i.test(label)?body.match(/STANDARD GAMES\s+([\d,]+)/i):body.match(/([\d,]+) high-rank Ranked games/i))?.[1];
  const totalDecks=eventName?body.match(/\b([\d,]+)[-\s]players?\b/i)?.[1]:null;
  function collectDeck(box,name,author,legends) {
    const a=box.querySelector('a[href*="deck-builder"][href*="deck="]');
    if(!a)return;
    const u=new URL(a.href), cards=[];
    if(u.origin!==location.origin)return;
    for(const zone of ["deck","sideboard"]){
      for(const item of (u.searchParams.get(zone)||"").split(",").filter(Boolean)){
        const match=item.match(/^(.+):([1-9]\d*)$/);
        if(!match)throw Error("Unrecognized card quantity on "+source);
        cards.push({simulatorCardId:match[1],quantity:Number(match[2]),zone:zone==="deck"?"main":"sideboard"});
      }
    }
    if(!cards.length)return;
    const record=text(box.querySelector(".report-rank__head")).match(/Swiss\s+([\d]+[\u2013\u2014-][\d]+)/i)?.[1]||null;
    const placing=box.querySelector(".report-rank__number")?.title?.match(/^\d+(?:st|nd|rd|th)\b/i)?.[0]||null;
    decks.push({id:source+"#"+encodeURIComponent((author||name).normalize("NFC")),name,author:author||null,dateUpdated:null,reportDate:end,legends,url:u.href,source,cards,
      archetype:eventName?null:name,eventName,eventDate:eventName?end:null,eventPlayerCount:totalDecks?num(totalDecks):null,placing,record});
  }
  const legends=box=>[...box.querySelectorAll(".deck-legend-artwork [title]")].slice(0,3).map(n=>n.title);
  const num=s=>Number(s.replace(/,/g,""));
  const games=s=>{const r=s.match(/([\d,]+)\s*[\u2013\u2014-]\s*([\d,]+)/);return r?num(r[1])+num(r[2]):null};
  if(/weekly/i.test(label)){
    for(const s of document.querySelectorAll('summary[aria-label^="#"]')){
      const m=s.getAttribute("aria-label").match(/^#\d+\s+(.+):\s*([\d.]+)% of decks,\s*weighted win rate\s*([\d.]+)%/i);
      if(!m)throw Error("Unrecognized weekly ranking on "+source);
      entries.push({name:m[1],shareBasis:"decks",sharePct:+m[2],winRatePct:+m[3],games:null});
      collectDeck(s.parentElement,m[1],null,legends(s));
    }
  }else if(/season/i.test(label)){
    for(const box of document.querySelectorAll("article.report-rank")){
      const head=box.querySelector("h3");
      const name=text(head).replace(/\s*Tier\s*\d+$/i,"").trim();
      const record=text(head?.parentElement).match(/([\d.]+)% win rate\s*·\s*([\d,]+\s*[\u2013\u2014-]\s*[\d,]+)\s*·\s*([\d.]+)% of decks/i);
      if(!record)throw Error("Unrecognized season ranking on "+source);
      entries.push({name,shareBasis:"decks",winRatePct:+record[1],games:games(record[2]),sharePct:+record[3]});
      collectDeck(box,name,null,legends(box));
    }
  }else if(/tournament/i.test(label)){
    const table=[...document.querySelectorAll("table")].find(t=>/game win rate/i.test(text(t.tHead)));
    for(const row of table?.tBodies[0]?.rows || []){
      const c=[...row.cells].map(text);
      const share=c[1]?.match(/\(([\d.]+)%\)/), win=c[2]?.match(/([\d.]+)%/);
      entries.push({name:c[0],shareBasis:"decks",sharePct:share?+share[1]:null,winRatePct:win?+win[1]:null,games:games(c[3]||""),decks:share?num(c[1].split("(")[0].trim()):null});
    }
    for(const box of document.querySelectorAll("article.report-rank")){
      const author=text(box.querySelector("h3")), names=legends(box);
      collectDeck(box,names.join(" / ")||author,author,names);
    }
  }
  if(!entries.length)return {error:"No recognized rankings on "+source};
  const matchups=[];
  for(const table of document.querySelectorAll("table")){
    if(!/game win rates between/i.test(text(table.caption)))continue;
    for(const cell of table.querySelectorAll("td [aria-label], td[aria-label]")){
      const match=cell.getAttribute("aria-label").match(/^(.+?) against (.+): ([\d.]+)%, .* over ([\d,]+) games$/);
      if(match)matchups.push({archetype:match[1],opponent:match[2],winRatePct:Number(match[3]),games:num(match[4])});
    }
  }
  return {period:{source,start,end,entries,matchups,totalGames:totalGames?num(totalGames):null,totalDecks:totalDecks?num(totalDecks):null},decks};
})()
