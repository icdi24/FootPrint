const api=require('./api'),auth=require('./auth');
module.exports=async function(){
 const token=auth.getToken();
 const r=await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],success:resolve,fail:reject}));
 const f=r.tempFiles?.[0];if(!f)throw Error('未选择图片');if(f.size>10*1024*1024)throw Error('图片别超过 10MB');
 const bytes=await new Promise((resolve,reject)=>wx.getFileSystemManager().readFile({filePath:f.tempFilePath,success:r=>resolve(r.data),fail:reject}));
 if(token!==auth.getToken())throw Error('登录状态已变化');
 const ext=(f.tempFilePath.match(/\.(png|jpe?g|webp|gif)$/i)?.[1]||'jpg').toLowerCase().replace('jpeg','jpg');
 const data=await new Promise((resolve,reject)=>wx.request({url:api.BASE_URL+'/api/uploads?kind=evidence&ext='+ext,method:'PUT',data:bytes,header:{'Content-Type':'application/octet-stream',Authorization:'Bearer '+token,'Idempotency-Key':'mp-evidence-'+Date.now()+'-'+Math.random().toString(36).slice(2)},success:r=>r.statusCode>=200&&r.statusCode<300?resolve(r.data):reject(Error(r.data?.error||'上传失败')),fail:()=>reject(Error('上传失败'))}));
 if(token!==auth.getToken())throw Error('登录状态已变化');return {id:data.id,path:f.tempFilePath};
};
