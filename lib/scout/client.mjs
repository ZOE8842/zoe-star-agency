// Browser adapter for Next.js server actions. No local demo fallback.
export function makeClient(queryAction,decisionAction,interval=15000){
 if(typeof queryAction!=='function'||!Number.isFinite(interval)||interval<5000)throw Error('Adapter fehlt')
 return {
  async query(q){
   let timer
   try{
    const out=await Promise.race([queryAction(q),new Promise((_,no)=>{timer=setTimeout(()=>no(Error('Zeitüberschreitung')),12000)})])
    if(!out||!Array.isArray(out.items)||typeof out.sourceOK!=='boolean')throw Error('Antwort ungültig')
    return {...out,readOnly:out.readOnly!==false||typeof decisionAction!=='function'}
   }finally{clearTimeout(timer)}
  },
  async decide(d){
   if(typeof decisionAction!=='function')throw Error('Nur Lesen')
   return decisionAction(d)
  },
  subscribe(refresh){
   const wake=()=>{if(!document.hidden)refresh()}
   const tick=setInterval(wake,interval)
   document.addEventListener('visibilitychange',wake)
   window.addEventListener('online',wake)
   return ()=>{clearInterval(tick);document.removeEventListener('visibilitychange',wake);window.removeEventListener('online',wake)}
  }
 }
}
