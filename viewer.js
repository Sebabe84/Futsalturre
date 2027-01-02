/* Read-only public football scoreboard; does not read or write organiser's local storage. */
(() => {
  "use strict";
  const D=document,W=window,el=(id)=>D.getElementById(id);
  const mk=(tag,text,cls)=>{let n=D.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  let peer=null,conn=null,retry=null,watchdog=null,connectionTimeout=null,latest=null,latestAt=0,ended=false,serial=0,attempt=0;
  let mode="idle";
  function status(s,text){mode=s;el("status").className="viewer-status "+s;el("status").textContent=text;}
  function colour(node,c){node.style.setProperty("--team",c);}
  function formatTime(seconds){if(seconds===null)return "";return Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");}
  function team(name,color){let box=mk("span",null,"viewer-team"),dot=mk("span",null,"team-dot");colour(dot,color);dot.setAttribute("aria-hidden","true");box.append(dot,mk("span",name));return box;}
  let playingUrl="";
  function closeVideo(){
    el("videoFrame").replaceChildren();playingUrl="";
    if(el("videoDialog").open)el("videoDialog").close();
  }
  el("closeVideo").onclick=closeVideo;
  el("videoDialog").addEventListener("close",()=>{el("videoFrame").replaceChildren();playingUrl=""});
  function openVideo(m){
    const id=CupShare.youtubeId(m.videoUrl);if(!id)return;
    const dialog=el("videoDialog");if(dialog.open)closeVideo();
    el("videoTitle").textContent=m.home+" – "+m.away;
    el("openVideoExternal").href=m.videoUrl;
    const frame=mk("iframe");frame.title="Matchfilm från YouTube";frame.setAttribute("referrerpolicy","strict-origin-when-cross-origin");frame.setAttribute("allow","accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share");frame.allowFullscreen=true;
    frame.src="https://www.youtube-nocookie.com/embed/"+id;
    el("videoFrame").replaceChildren(frame);playingUrl=m.videoUrl;dialog.showModal();
  }
  function match(m,featured=false){
    let box=mk("article",null,"viewer-fixture"+(featured?" featured":""));
    let top=mk("div",null,"fixture-meta");
    const text=({live:"LIVE",paused:"PAUS",done:"SLUT",scheduled:"PLANERAD"})[m.status]||"PLANERAD";
    let badge=mk("span",text,"fixture-badge "+m.status);
    top.append(mk("span",[m.label,m.time].filter(Boolean).join(" · ")||"Match"),badge);
    let scoreboard=mk("div",null,"fixture-scoreline");
    const sc=m.scoreHome!==null&&m.scoreAway!==null?m.scoreHome+" – "+m.scoreAway:"–";
    scoreboard.append(team(m.home,m.homeColor),mk("strong",sc,"fixture-score"),team(m.away,m.awayColor));
    box.append(top,scoreboard);
    if((m.status==="live"||m.status==="paused")&&m.remainingSeconds!==null){
      box.append(mk("div",formatTime(m.remainingSeconds)+" kvar","fixture-clock"));
    }
    if(m.videoUrl){
      const label=m.videoKind==="replay"?"▶ Se inspelning":"▶ Se livesändning", host=new URL(m.videoUrl).hostname;
      if(CupShare.youtubeId(m.videoUrl)){
        const button=mk("button",label,"viewer-video-link");button.type="button";button.onclick=()=>openVideo(m);box.append(button);
      }else{
        const link=mk("a",label+" ↗ · "+host,"viewer-video-link");link.href=m.videoUrl;link.target="_blank";link.rel="noopener noreferrer";box.append(link);
      }
    }
    return box;
  }
  function render(input){
    latest=CupShare.clean(input);
    if(playingUrl&&!latest.matches.some(m=>m.videoUrl===playingUrl))closeVideo();
    el("title").textContent=latest.title;
    D.title=latest.title+" · Publikvy";
    el("featured").replaceChildren();el("matches").replaceChildren();el("table-body").replaceChildren();
    const current=latest.matches.find(m=>m.status==="live"||m.status==="paused");
    const next=latest.matches.find(m=>m.status==="scheduled");
    const featured=current||next;
    el("featured-section").hidden=!featured;
    if(featured){el("featured-title").textContent=current?"Pågående match":"Nästa match";el("featured").append(match(featured,true));}
    if(!latest.matches.length)el("matches").append(mk("p","Inga matcher att visa ännu.","viewer-empty"));
    else for(const m of latest.matches)el("matches").append(match(m));
    el("fixture-count").textContent=latest.matches.filter(m=>m.status==="done").length+" / "+latest.matches.length+" spelade";
    el("partial").hidden=!latest.partial;
    el("table-wrap").hidden=!latest.standings.length;
    el("table-empty").hidden=Boolean(latest.standings.length);
    latest.standings.forEach((r,i)=>{
      const tr=mk("tr"),rank=mk("td",String(i+1),"rank"),nm=mk("td",null,"team-cell");
      nm.append(team(r.team,r.color));tr.append(rank,nm,...[r.played,r.won,r.drawn,r.lost,r.goalsFor-r.goalsAgainst,r.points].map(v=>mk("td",String(v))));
      el("table-body").append(tr);
    });
    try{el("updated").textContent="Uppdaterat "+new Intl.DateTimeFormat("sv-SE",{hour:"2-digit",minute:"2-digit",second:"2-digit"}).format(new Date(latest.timestamp));}catch(_){el("updated").textContent="Uppdaterat nyss";}
  }
  function clear(){
    clearTimeout(retry);clearTimeout(connectionTimeout);clearInterval(watchdog);retry=watchdog=connectionTimeout=null;
    const c=conn,p=peer;conn=peer=null;serial++;
    if(c)try{c.close();}catch(_){}
    if(p)try{p.destroy();}catch(_){}
  }
  function begin(id,key){
    if(ended)return;
    clear();const run=serial;
    status(latest?"stale":"loading",latest?"Återansluter… Senast mottagna resultat visas.":"Ansluter till arrangören…");
    el("retry").hidden=true;
    function failed(reason){
      if(serial!==run||ended)return;
      clear();
      const delay=Math.min(30000,2000*Math.pow(1.6,Math.min(7,attempt++)));
      status(latest?"stale":"offline",latest?"Kontakt med arrangören saknas. Senaste mottagna resultat visas.":reason||"Väntar på arrangören. Se till att live-delningen är startad.");
      el("retry").hidden=false;
      retry=setTimeout(()=>begin(id,key),delay);
    }
    connectionTimeout=setTimeout(()=>failed("Kunde inte ansluta. Kontrollera nätverket eller be om en ögonblicksbild."),12000);
    CupShare.loadPeer().then(()=>{
      if(serial!==run||ended)return;
      let p;
      try{p=new W.Peer({debug:0});}catch(_){failed("Live-anslutning stöds inte i denna webbläsare.");return;}
      peer=p;
      p.on("open",()=>{
        if(serial!==run||ended)return;
        let c;
        try{c=p.connect(id,{reliable:true,label:"cup-view-v1"});}catch(_){failed();return;}
        conn=c;
        c.on("open",()=>{if(serial===run&&!ended)try{c.send({type:"hello",token:key});}catch(_){failed();}});
        c.on("data",msg=>{
          if(serial!==run||ended||!msg||msg.version!==1)return;
          if(msg.type==="cup-ended"){ended=true;clear();status("offline","Arrangören har avslutat live-delningen.");el("retry").hidden=true;return;}
          if(msg.type!=="cup-snapshot"||!msg.snapshot||typeof msg.snapshot!=="object")return;
          clearTimeout(connectionTimeout);connectionTimeout=null;latestAt=Date.now();attempt=0;
          render(msg.snapshot);status("live","Live · ansluten");el("retry").hidden=true;
        });
        c.on("close",()=>failed());
        c.on("error",()=>failed());
      });
      p.on("error",()=>failed());
      p.on("disconnected",()=>failed());
      p.on("close",()=>failed());
      watchdog=setInterval(()=>{if(serial===run&&latestAt&&Date.now()-latestAt>10000&&mode==="live")failed();},2000);
    }).catch(()=>failed("Live-tjänsten kunde inte läsas in. Be om en ögonblicksbild."));
  }
  const params=new URLSearchParams(W.location.hash.slice(1));
  if(params.has("snapshot")){
    try{render(CupShare.decodeSnapshot(params.get("snapshot")));status("snapshot","Ögonblicksbild · uppdateras inte automatiskt");}
    catch(_){status("offline","Ogiltig eller ofullständig resultatlänk.");}
  }else if(/^cup-[0-9a-f]{32}$/.test(params.get("live")||"")&&/^[0-9a-f]{32}$/.test(params.get("key")||"")){
    const id=params.get("live"),key=params.get("key");
    el("retry").onclick=()=>{attempt=0;begin(id,key);};begin(id,key);
  }else status("offline","Ingen resultatlänk. Be arrangören dela en publiklänk.");
  W.addEventListener("pagehide",()=>{ended=true;clear();});
})();
