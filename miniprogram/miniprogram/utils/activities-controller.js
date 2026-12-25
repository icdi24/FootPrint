const api=require('./api');
const auth=require('./auth');
const ui=require('./page');
module.exports=()=>({
  data:{loading:true,error:'',activities:[],busy:false,editor:null,evidenceText:'',photos:[]},
  onShow(){const token=auth.getToken();if(this.pageToken!==token){this.pageToken=token;this.formSeq=(this.formSeq||0)+1;this.setData({activities:[],editor:null,photos:[],evidenceText:'',busy:false,error:''});}if(ui.signedIn())this.load();},
  onUnload(){this.seq=(this.seq||0)+1;this.formSeq=(this.formSeq||0)+1;},
  async load(){
    const seq=this.seq=(this.seq||0)+1,token=auth.getToken();this.setData({loading:true,error:''});
    try{const r=await api.get('/api/activities');if(seq!==this.seq||token!==auth.getToken())return;
      this.setData({activities:(r.activities||[]).map(a=>({...a,dateText:a.startDate?(a.endDate?a.startDate+' ~ '+a.endDate:a.startDate+' 起'):'长期进行',statusText:!a.joined?'':!a.myCheckin?'已参加 · 待打卡':a.myCheckin.status==='pending'?'审核中':a.myCheckin.status==='approved'?'已通过 +'+a.pointsReward+' 积分':'已驳回 · 可重交'}))});
    }catch(e){if(seq===this.seq&&token===auth.getToken())this.setData({error:e.message});}finally{if(seq===this.seq&&token===auth.getToken())this.setData({loading:false});}
  },
  async join(e){
    if(this.data.busy)return;const token=auth.getToken(),id=Number(e.currentTarget.dataset.id);
    if(!await ui.confirm('参加活动','参加这个活动？参加后会生成一张日程卡，活动期内可提交打卡。')||token!==auth.getToken())return;
    this.setData({busy:true,error:''});try{await api.post('/api/activities/'+id+'/join',{});if(token===auth.getToken())await this.load();}catch(e){if(token===auth.getToken())this.setData({error:e.message});}finally{if(token===auth.getToken())this.setData({busy:false});}
  },
  open(e){const a=this.data.activities.find(a=>a.id===Number(e.currentTarget.dataset.id));if(!a||!a.joined||(a.myCheckin&&a.myCheckin.status!=='rejected'))return;this.formSeq=(this.formSeq||0)+1;this.formToken=auth.getToken();this.setData({editor:a,evidenceText:'',photos:[],error:''});},
  close(){if(this.data.busy)return;this.formSeq=(this.formSeq||0)+1;this.setData({editor:null,photos:[],evidenceText:''});},
  input(e){this.setData({evidenceText:e.detail.value});},
  async addPhoto(){
    if(this.data.busy||!this.data.editor)return;const seq=this.formSeq,token=auth.getToken();
    try{
      const selected=await new Promise((resolve,reject)=>wx.chooseMedia({count:1,mediaType:['image'],success:resolve,fail:reject}));
      if(seq!==this.formSeq||token!==auth.getToken())return;
      const file=selected.tempFiles[0];if(file.size>10*1024*1024)throw new Error('图片别超过 10MB');
      this.setData({busy:true,error:''});
      const bytes=await new Promise((resolve,reject)=>wx.getFileSystemManager().readFile({filePath:file.tempFilePath,success:r=>resolve(r.data),fail:reject}));
      if(seq!==this.formSeq||token!==auth.getToken())return;
      const match=file.tempFilePath.match(/\.(png|jpe?g|webp|gif)$/i),ext=match?match[1].toLowerCase().replace('jpeg','jpg'):'jpg';
      const uploaded=await new Promise((resolve,reject)=>wx.request({url:api.BASE_URL+'/api/uploads?kind=evidence&ext='+ext,method:'PUT',data:bytes,header:{'Content-Type':'application/octet-stream',Authorization:'Bearer '+token,'Idempotency-Key':'mp-activity-'+Date.now()+'-'+Math.random().toString(36).slice(2)},success:r=>r.statusCode>=200&&r.statusCode<300?resolve(r.data):reject(new Error(r.data.error||'上传失败')),fail:()=>reject(new Error('上传失败'))}));
      if(seq===this.formSeq&&token===auth.getToken())this.setData({photos:[...this.data.photos,{id:uploaded.id,path:file.tempFilePath}]});
    }catch(e){if(seq===this.formSeq&&token===auth.getToken()&&!/cancel/.test(e.errMsg||''))this.setData({error:e.message||'图片选择失败'});}finally{if(seq===this.formSeq&&token===auth.getToken())this.setData({busy:false});}
  },
  async submit(){
    if(this.data.busy||!this.data.editor)return;
    if(this.formToken!==auth.getToken()){this.close();return;}
    const evidenceText=this.data.evidenceText.trim();if(!evidenceText&&!this.data.photos.length)return this.setData({error:'证据不能为空（文字或图片至少一个）'});
    const token=auth.getToken();this.setData({busy:true,error:''});
    try{await api.post('/api/activities/'+this.data.editor.id+'/checkin',{evidenceText,evidenceIds:this.data.photos.map(p=>p.id)});if(token!==auth.getToken())return;this.setData({editor:null,photos:[],evidenceText:''});await this.load();}
    catch(e){if(token===auth.getToken())this.setData({error:e.message});}finally{if(token===auth.getToken())this.setData({busy:false});}
  }
});
