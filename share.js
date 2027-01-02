/* Fotbollsturnering: explicit, read-only sharing. No player or goalkeeper records leave the organiser's device. */
(() => {
  "use strict";
  const W=window, D=document;
  const MAX_MATCHES=400, MAX_TEAMS=64, MAX_VIEWERS=20;
  const cut=(v,n)=>typeof v==="string"?v.trim().slice(0,n):"";
  const num=(v,max=9999)=>v===null||v===""||v===undefined||!Number.isFinite(Number(v)) ? null : Math.max(0,Math.min(max,Math.floor(Number(v))));
  const colour=(v)=>/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(v||"")?v:"#36d1a2";
  const states={live:"live",running:"live",playing:"live",paused:"paused",paus:"paused",done:"done",finished:"done",played:"done",completed:"done",scheduled:"scheduled",upcoming:"scheduled",pending:"scheduled"};
  const state=v=>typeof v==="string"&&Object.prototype.hasOwnProperty.call(states,v)?states[v]:"scheduled";
  // Only an explicit viewer click loads an external media service.
  function videoLink(raw){
    if(typeof raw!=="string")return "";raw=raw.trim();
    if(!raw||raw.length>1000||/[\s<>"'\u0000-\u001f]/.test(raw))return "";
    try{const u=new URL(raw);if(u.protocol!=="https:"||!u.hostname||u.username||u.password||u.href.length>1000)return "";return u.href}catch(_){return ""}
  }
  function youtubeId(raw){
    const link=videoLink(raw);if(!link)return "";
    const u=new URL(link),host=u.hostname.toLowerCase(),path=u.pathname.split("/").filter(Boolean);
    let id="";
    if(host==="youtu.be")id=path[0];
    else if(["youtube.com","www.youtube.com","m.youtube.com","youtube-nocookie.com","www.youtube-nocookie.com"].includes(host)){
      if(path[0]==="watch")id=u.searchParams.get("v");
      else if(["live","embed","shorts"].includes(path[0]))id=path[1];
    }
    return /^[A-Za-z0-9_-]{11}$/.test(id||"")?id:""
  }
  function clean(input) {
    const s=input&&typeof input==="object"?input:{};
    const matches=(Array.isArray(s.matches)?s.matches:[]).slice(0,MAX_MATCHES).map(m=>{
      m=m&&typeof m==="object"?m:{};
      const status=state(m.status), played=status==="done"||status==="live"||status==="paused";
      return {label:cut(m.label,50),home:cut(m.home,80)||"–",away:cut(m.away,80)||"–",
        homeColor:colour(m.homeColor),awayColor:colour(m.awayColor),
        scoreHome:played?num(m.scoreHome,999):null,scoreAway:played?num(m.scoreAway,999):null,
        status,time:cut(m.time,30),remainingSeconds:num(m.remainingSeconds,10800),videoUrl:videoLink(m.videoUrl),videoKind:m.videoKind==='replay'?'replay':'live'};
    });
    const standings=(Array.isArray(s.standings)?s.standings:[]).slice(0,MAX_TEAMS).map(r=>{
      r=r&&typeof r==="object"?r:{};
      return {team:cut(r.team,80)||"–",color:colour(r.color),played:num(r.played)||0,won:num(r.won)||0,
        drawn:num(r.drawn)||0,lost:num(r.lost)||0,goalsFor:num(r.goalsFor)||0,goalsAgainst:num(r.goalsAgainst)||0,
        points:num(r.points)||0};
    });
    return {title:cut(s.title,100)||"Fotbollsturnering",matches,standings,
      timestamp:num(s.timestamp,8640000000000000)||Date.now(),
      partial:Boolean(s.partial)||(Array.isArray(s.matches)&&s.matches.length>MAX_MATCHES)||(Array.isArray(s.standings)&&s.standings.length>MAX_TEAMS)};
  }
  function random(){return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,"0")).join("");}
  function base64(bytes){let text="";for(let i=0;i<bytes.length;i+=0x4000)text+=String.fromCharCode(...bytes.slice(i,i+0x4000));return btoa(text).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/g,"");}
  function unbase64(value){if(value.length>180000||!/^[a-zA-Z0-9_-]+$/.test(value))throw new Error("Ogiltig länk");const raw=atob(value.replace(/-/g,"+").replace(/_/g,"/"));return Uint8Array.from(raw,c=>c.charCodeAt(0));}
  function snapshotLink(snapshot){
    let s=clean(snapshot);
    const url=new URL("viewer.html",W.location.href);
    const encode=()=>base64(new TextEncoder().encode(JSON.stringify(s)));
    let encoded=encode();
    if(encoded.length>16000){
      const live=s.matches.filter(m=>m.status==="live"||m.status==="paused");
      const next=s.matches.filter(m=>m.status==="scheduled").slice(0,10);
      const played=s.matches.filter(m=>m.status==="done").slice(-10);
      s={...s,matches:[...live,...next,...played],partial:true};encoded=encode();
      if(encoded.length>16000){s={...s,matches:[...live.slice(0,2),...next.slice(0,4)],standings:s.standings.slice(0,16)};encoded=encode();}
    }
    url.hash="snapshot="+encoded;
    return url.href;
  }
  function decodeSnapshot(value){return clean(JSON.parse(new TextDecoder().decode(unbase64(value))));}
  const assets={};
  function lib(key,src,ready){
    if(ready())return Promise.resolve();
    if(assets[key])return assets[key];
    assets[key]=new Promise((resolve,reject)=>{
      const tag=D.createElement("script");tag.src=src;tag.async=true;
      tag.onload=()=>ready()?resolve():reject(new Error("Bibliotek saknas"));
      tag.onerror=()=>reject(new Error("Bibliotek kunde inte läsas in"));
      D.head.append(tag);
    }).catch(e=>{delete assets[key];throw e;});
    return assets[key];
  }
  const loadPeer=()=>lib("peer","vendor/peerjs.min.js",()=>typeof W.Peer==="function");
  const loadQR=()=>lib("qr","vendor/qrcode.min.js",()=>typeof W.QRCode==="function");
  let getSnapshot=null,peer=null,connections=new Map(),session=null,poll=null,timeout=null,dialog=null,serial=0;
  let liveLink="",lastStatus="Ingen live-delning aktiv",lastUpdate="";
  const element=(tag,text,className)=>{const e=D.createElement(tag);if(text!=null)e.textContent=text;if(className)e.className=className;return e;};
  const getCurrent=()=>clean(typeof getSnapshot==="function"?getSnapshot():{});
  function setStatus(s){lastStatus=s;if(dialog?.status)dialog.status.textContent=s;}
  function countViewers(){return Array.from(connections.values()).filter(v=>v.authed&&v.conn.open).length;}
  function refreshPanel(){
    if(!dialog)return;
    dialog.status.textContent=lastStatus;
    dialog.privacy.textContent="Lagnamn, resultat, tabell, matchtider och tillagda videolänkar delas. Inga spelar- eller målvaktsnamn. Alla som får länken kan se resultat.";
    dialog.start.hidden=Boolean(session);dialog.stop.hidden=!session;
    dialog.link.value=liveLink;dialog.live.hidden=!liveLink;
    dialog.count.textContent=countViewers()+" anslutna (max "+MAX_VIEWERS+")";
    dialog.qrBox.replaceChildren();
    if(liveLink){const target=dialog.qrBox,link=liveLink;
      loadQR().then(()=>{if(dialog&&dialog.qrBox===target&&liveLink===link){target.replaceChildren();new W.QRCode(target,{text:link,width:188,height:188,correctLevel:W.QRCode.CorrectLevel.M});}}).catch(()=>{target.textContent="QR-koden kunde inte skapas. Använd länken."});
    }
  }
  function sendOne(info,packet){if(!info.authed||!info.conn.open)return;try{info.conn.send(packet);}catch(_){try{info.conn.close()}catch(__){} connections.delete(info.conn);}}
  function push(force=false){
    if(!session)return;
    let snapshot;try{snapshot=getCurrent();}catch(e){setStatus("Resultaten kunde inte uppdateras.");return;}
    const body=JSON.stringify({...snapshot,timestamp:0}),now=Date.now();
    // Send a heartbeat at least every three seconds, including paused and final views.
    if(!force&&body===lastUpdate.body&&now-lastUpdate.at<3000)return;
    lastUpdate={body,at:now};snapshot.timestamp=now;
    const packet={type:"cup-snapshot",version:1,snapshot};
    for(const info of Array.from(connections.values()))sendOne(info,packet);
    if(dialog)dialog.count.textContent=countViewers()+" anslutna (max "+MAX_VIEWERS+")";
  }
  function drop(conn){let info=connections.get(conn);if(info){clearTimeout(info.authTimer);connections.delete(conn);}try{conn.close()}catch(_){}if(dialog)dialog.count.textContent=countViewers()+" anslutna (max "+MAX_VIEWERS+")";}
  function bindConn(conn,runSession){
    if(session!==runSession||connections.size>=MAX_VIEWERS||conn.label!=="cup-view-v1"){try{conn.close()}catch(_){}return;}
    const info={conn,authed:false,authTimer:setTimeout(()=>drop(conn),8000)};
    connections.set(conn,info);
    conn.on("data",msg=>{
      if(session!==runSession||!connections.has(conn))return;
      // The unguessable capability token never leaves the encrypted peer connection.
      if(!info.authed&&msg&&msg.type==="hello"&&msg.token===runSession.token){
        info.authed=true;clearTimeout(info.authTimer);push(true);refreshCount();return;
      }
      // A spectator can never change host state. All other data is ignored.
      if(!info.authed)drop(conn);
    });
    conn.on("close",()=>{clearTimeout(info.authTimer);connections.delete(conn);refreshCount();});
    conn.on("error",()=>drop(conn));
  }
  function refreshCount(){if(dialog)dialog.count.textContent=countViewers()+" anslutna (max "+MAX_VIEWERS+")";}
  function teardown(reason){
    clearInterval(poll);clearTimeout(timeout);poll=timeout=null;serial++;
    for(const info of Array.from(connections.values())){
      clearTimeout(info.authTimer);
      if(info.authed&&info.conn.open){try{info.conn.send({type:"cup-ended",version:1});}catch(_){}}
      try{info.conn.close()}catch(_){}
    }
    connections.clear();
    const old=peer;peer=null;session=null;liveLink="";lastUpdate="";
    if(old)try{old.destroy()}catch(_){}
    setStatus(reason||"Live-delning avslutad.");refreshPanel();
  }
  async function begin(){
    if(session)return;
    // Access the host snapshot before opening a peer so a broken host adapter does not publish an empty session.
    try{getCurrent();}catch(_){setStatus("Det går inte att läsa turneringen. Skapa ett schema först.");return;}
    const run=++serial;
    const runSession={id:"cup-"+random(),token:random()};
    session=runSession;
    setStatus("Ansluter till live-tjänsten…");refreshPanel();
    timeout=setTimeout(()=>{if(serial===run&&session===runSession&&!liveLink)teardown("Det gick inte att starta live-delning. Kopiera en ögonblicksbild i stället.");},12000);
    try{
      await loadPeer();if(serial!==run||session!==runSession)return;
      const p=new W.Peer(runSession.id,{debug:0});peer=p;
      p.on("connection",c=>bindConn(c,runSession));
      p.on("open",()=>{
        if(serial!==run||session!==runSession)return;
        clearTimeout(timeout);
        const url=new URL("viewer.html",W.location.href);
        url.hash="live="+runSession.id+"&key="+runSession.token;liveLink=url.href;
        setStatus("Live-delning aktiv. Låt denna flik vara öppen.");refreshPanel();
        if(!poll)poll=setInterval(()=>push(),1000);
        push(true);
      });
      p.on("disconnected",()=>{if(serial!==run||session!==runSession)return;setStatus("Signaltjänsten tappade kontakten. Försöker återansluta…");try{p.reconnect()}catch(_){}});
      p.on("error",err=>{if(serial!==run||session!==runSession)return;
        if(!liveLink||p.destroyed){teardown("Live-anslutningen är inte tillgänglig. Kopiera en ögonblicksbild i stället.");}
        else setStatus("Anslutningsproblem. Kontrollera nätet eller starta om live-delningen.");
      });
      p.on("close",()=>{if(serial===run&&session===runSession)teardown("Live-delningen stängdes.");});
    }catch(_){if(serial===run&&session===runSession)teardown("Live-anslutningen är inte tillgänglig. Kopiera en ögonblicksbild i stället.");}
  }
  async function copy(value,button,label){
    try{
      if(navigator.clipboard&&navigator.clipboard.writeText){await navigator.clipboard.writeText(value);}
      else{const tmp=element("textarea");tmp.value=value;tmp.readOnly=true;tmp.style.position="fixed";tmp.style.top="0";tmp.style.opacity="0";D.body.append(tmp);tmp.select();let ok=D.execCommand("copy");tmp.remove();if(!ok)throw new Error("copy");}
      button.textContent="Kopierad!";setTimeout(()=>{if(button.isConnected)button.textContent=label;},1800);
    }catch(_){
      if(dialog){dialog.manual.value=value;dialog.manual.hidden=false;dialog.manual.focus();dialog.manual.select();setStatus("Markera och kopiera länken manuellt.");}
    }
  }
  function ensureStyles(){
    if(D.getElementById("cup-share-styles"))return;
    const link=D.createElement("link");link.id="cup-share-styles";link.rel="stylesheet";link.href="viewer.css";D.head.append(link);
  }
  function open(source){
    if(typeof source==="function")getSnapshot=source;
    if(!getSnapshot)return;
    if(dialog){refreshPanel();return;}
    ensureStyles();
    const overlay=element("div",null,"cup-share-overlay"),panel=element("div",null,"cup-share-panel");
    panel.setAttribute("role","dialog");panel.setAttribute("aria-modal","true");panel.setAttribute("aria-labelledby","cup-share-heading");
    const dismiss=element("button","Stäng","cup-share-close");dismiss.type="button";dismiss.setAttribute("aria-label","Stäng delningsfönstret");
    const heading=element("h2","Publikvy");heading.id="cup-share-heading";
    const privacy=element("p",null,"cup-share-muted");
    const status=element("p",lastStatus,"cup-share-status");status.setAttribute("role","status");
    const live=element("div",null,"cup-share-live");live.hidden=true;
    const link=element("input");link.type="text";link.readOnly=true;link.setAttribute("aria-label","Publiklänk");
    const count=element("p","","cup-share-muted");
    const qrBox=element("div",null,"cup-share-qr");
    const copyLive=element("button","Kopiera publiklänk","cup-share-primary");copyLive.type="button";copyLive.onclick=()=>copy(liveLink,copyLive,"Kopiera publiklänk");
    const openViewer=element("button","Öppna publikvyn","cup-share-secondary");openViewer.type="button";openViewer.onclick=()=>{if(liveLink)W.open(liveLink,"_blank","noopener,noreferrer");};
    live.append(count,qrBox,link,copyLive,openViewer);
    const start=element("button","Starta live-delning","cup-share-primary");start.type="button";
    const stop=element("button","Stoppa live-delning","cup-share-danger");stop.type="button";stop.onclick=()=>teardown();
    const explain=element("p","Live fungerar medan arrangörens app är öppen. Om nätverket blockerar direktanslutningen går det att dela en ögonblicksbild i stället.","cup-share-muted");
    const snapshot=element("button","Kopiera ögonblicksbild (ej live)","cup-share-secondary");snapshot.type="button";
    snapshot.onclick=()=>{try{copy(snapshotLink(getCurrent()),snapshot,"Kopiera ögonblicksbild (ej live)");}catch(_){setStatus("Ögonblicksbilden kunde inte skapas.");}};
    const openSnapshot=element("button","Öppna ögonblicksbild (ej live)","cup-share-secondary");openSnapshot.type="button";openSnapshot.onclick=()=>{try{W.open(snapshotLink(getCurrent()),"_blank","noopener,noreferrer");}catch(_){setStatus("Ögonblicksbilden kunde inte skapas.");}};
    const manual=element("textarea");manual.readOnly=true;manual.hidden=true;manual.setAttribute("aria-label","Länk för manuell kopiering");
    const previousFocus=D.activeElement;
    // Closing this panel does not stop live publication; explicit Stoppa live-delning does.
    function dismissPanel(){D.removeEventListener("keydown",key);overlay.remove();dialog=null;try{previousFocus.focus();}catch(_){}}
    function key(e){if(e.key==="Escape"){e.preventDefault();e.stopPropagation();dismissPanel();}}
    dismiss.onclick=dismissPanel;start.onclick=begin;
    panel.append(dismiss,heading,privacy,status,start,live,stop,explain,snapshot,openSnapshot,manual);overlay.append(panel);D.body.append(overlay);
    dialog={overlay,panel,privacy,status,start,stop,live,link,count,qrBox,manual};
    D.addEventListener("keydown",key);refreshPanel();dismiss.focus();
  }
  W.addEventListener("pagehide",()=>{if(session)teardown();});
  W.CupShare={open,update:()=>push(),close:()=>teardown(),active:()=>Boolean(session),clean,snapshotLink,decodeSnapshot,loadPeer,videoLink,youtubeId};
})();
