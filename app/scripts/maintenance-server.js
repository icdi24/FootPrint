// Standalone maintenance endpoint: no DB, startup migration, scheduler or API forwarding.
const http=require('node:http');
function maintenanceServer() {
  return http.createServer((req,res)=>{
    res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Retry-After':'300'});
    res.end(JSON.stringify({ok:false,maintenance:true,error:'系统维护中，请稍后重试'}));
  });
}
module.exports={maintenanceServer};
if(require.main===module) maintenanceServer().listen(Number(process.env.PORT)||3000,process.env.HOST||'127.0.0.1');
