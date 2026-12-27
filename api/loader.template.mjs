const sha="@SHA@",at="@COMMIT@";
const from=[`https://raw.githubusercontent.com/yon1971/MealTracker/${at}/api/dist/index.mjs`,`https://cdn.jsdelivr.net/gh/yon1971/MealTracker@${at}/api/dist/index.mjs`];
const load=async()=>{for(const u of from)try{const r=await fetch(u,{signal:AbortSignal.timeout(8000)}),b=Buffer.from(await r.arrayBuffer());const h=Buffer.from(await crypto.subtle.digest("SHA-256",b)).toString("hex");if(h===sha)return(await import("data:text/javascript;base64,"+b.toString("base64"))).default;console.error(u,r.status,h)}catch(e){console.error(u,e.message)}throw Error("no code")};
let app;
export default{async fetch(q){try{app??=load();return(await app).fetch(q)}catch(e){app=null;console.error(e.message);return Response.json({error:"server",params:{}},{status:503,headers:{"access-control-allow-origin":"*"}})}}};
