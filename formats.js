/* Tournament scheduling engine. Pure functions; no DOM, network or storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.CupFormats=api;
})(typeof globalThis==='undefined'?this:globalThis,function(){
  'use strict';
  const FORMAT_KEYS=['league','final','semis'];
  const goodInt=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  // Circle method. Pair ordering preserves the original 120-minute cup.
  function roundRobin(n){
    let ring=Array.from({length:n},(_,i)=>i), out=[];
    if(n%2)ring.push(-1);
    for(let r=1;r<ring.length;r++){
      let row=[];
      for(let i=0;i<ring.length/2;i++){
        const pair=[ring[i],ring[ring.length-1-i]];
        if(!pair.includes(-1))row.push(pair);
      }
      const spare=row.findIndex(p=>!out.length||p.every(x=>!out[out.length-1].slice(0,2).includes(x)));
      if(spare>0)row.unshift(...row.splice(spare,1));
      row.forEach(p=>out.push([...p,'','']));
      ring.splice(1,0,ring.pop());
    }
    return out;
  }
  // For even team counts, one complete round adds one appearance per team.
  // For odd counts, one cyclic block of n edges adds two appearances per team.
  function pairings(teams,count){
    if(!goodInt(teams,2,32)||!goodInt(count,0,10000))throw new RangeError('Ogiltigt lag- eller matchantal.');
    const unit=teams%2?teams:teams/2;
    if(count%unit!==0)throw new RangeError('Antalet matcher ger inte alla lag lika många speltillfällen.');
    const full=roundRobin(teams),games=[];
    while(games.length+full.length<=count)games.push(...full.map(p=>p.slice()));
    if(teams%2){
      for(let step=1;games.length<count;step++){
        const q=Array.from({length:teams},(_,i)=>[i,(i+step)%teams,'','']);
        while(q.length){
          const j=q.findIndex(p=>!games.length||p.slice(0,2).every(x=>!games[games.length-1].slice(0,2).includes(x)));
          games.push(...q.splice(Math.max(0,j),1));
        }
      }
    }else games.push(...full.slice(0,count-games.length).map(p=>p.slice()));
    return games;
  }
  function bracket(format){
    if(format==='league')return [];
    if(format==='final')return [{key:'final',label:'Final',seeds:[1,2]}];
    return [
      {key:'s1',label:'Semifinal 1',seeds:[1,4]},
      {key:'s2',label:'Semifinal 2',seeds:[2,3]},
      {key:'final',label:'Final',sources:['s1','s2']}
    ];
  }
  function plan({teams,minutes,duration,gap,format='final',start=0}={}){
    const fail=(error,minimumMinutes=null)=>({ok:false,error,minimumMinutes});
    if(!goodInt(teams,2,32)||!goodInt(minutes,1,1440)||!goodInt(duration,1,180)||!goodInt(gap,0,180)||!goodInt(start,0,1439))
      return fail('Kontrollera lagantal (2–32), halltid (1–1440 min), matchtid (1–180 min), paus (0–180 min) och starttid.');
    if(!FORMAT_KEYS.includes(format))return fail('Välj ett giltigt turneringsupplägg.');
    if(format==='semis'&&teams<4)return fail('Semifinaler och final kräver minst fyra lag.');
    const knockout=bracket(format), unit=teams%2?teams:teams/2;
    const minSlots=unit+knockout.length;
    const minimumMinutes=minSlots*duration+(minSlots-1)*gap;
    const maxSlots=Math.floor((minutes+gap)/(duration+gap));
    const count=Math.floor((maxSlots-knockout.length)/unit)*unit;
    if(count<unit)return fail('Halltiden räcker inte till lika många grundspelsmatcher per lag'+(knockout.length?' och valt slutspel':'')+'. Minst '+minimumMinutes+' minuter krävs.',minimumMinutes);
    const games=pairings(teams,count), total=games.length+knockout.length;
    // Distribute spare minutes evenly between all matches. The final starts
    // exactly at hall end minus duration (as the legacy cup did).
    const offset=i=>total===1?0:Math.floor(i*(minutes-duration)/(total-1));
    const groupTimes=games.map((_,i)=>start+offset(i));
    const timed=knockout.map((item,i)=>({...item,time:start+offset(games.length+i)}));
    return {
      ok:true, games, groupTimes, knockout:timed,
      matchesPerTeam:2*games.length/teams, end:start+minutes,
      minimumMinutes, maxSlots,
      start, minutes, teams, duration, gap, format
    };
  }
  return Object.freeze({plan,pairings,roundRobin});
});
