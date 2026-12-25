const api = require('../../utils/api');
const auth=require('../../utils/auth');
const upload=require('../../utils/evidence-upload');

Page({
  data: {
    photo:null,uploading:false,error:'',durationNote:'',goalId: 0,
    goal: null,
    loading: true,
    duration: 30,
    evidenceText: '',
    previewPoints: 0,
    submitting: false,
  },

  onLoad(options) {
    const goalId = Number(options.goalId) || 0;
    this.setData({ goalId });
    this.load();
  },

  onUnload(){this.previewSeq=(this.previewSeq||0)+1;this.closed=true;clearTimeout(this.backTimer);},
  async load() {
    const token=auth.getToken();
    try {
      const [home, detail] = await Promise.all([
        api.get('/api/home'),
        api.get(`/api/goals/${this.data.goalId}`),
      ]);
      if(this.closed||token!==auth.getToken())return;
      const t = (home.todos || []).find((x) => x.goal.id === this.data.goalId);
      const goal = detail.goal;
      this.setData({
        goal,
        loading: false,
        duration: goal.duration_min || 30,
        previewPoints: t ? t.pointsNow : goal.perCheckinPoints || 0,
      });
    } catch (e) {
      this.setData({ loading: false });
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
    }
  },

  chooseDuration(e){this.onDuration({detail:{value:e.currentTarget.dataset.minutes}});},
  stepDuration(e){this.onDuration({detail:{value:Math.max(1,Math.min(1440,this.data.duration+Number(e.currentTarget.dataset.step)))}});},
  async addPhoto(){if(this.data.uploading||this.data.submitting)return;this.setData({uploading:true,error:''});try{const photo=await upload();if(!this.closed)this.setData({photo});}catch(e){if(!this.closed&&!/cancel/.test(e.errMsg||''))this.setData({error:e.message||'图片选择失败'});}finally{if(!this.closed)this.setData({uploading:false});}},
  onDuration(e) {
    const duration = Math.max(0,Math.min(1440,Number(e.detail.value)||0)),base=Number(this.data.goal?.duration_min)||30;
    this.setData({durationNote:duration/base>1.5?'比设定时长多了 '+(duration-base)+' 分钟，按实际填就好':duration>0&&duration/base<.5?'比设定时长少了一半，对方看得见哦':''});
    this.setData({ duration });
    this.refreshPreview();
  },

  onEvidence(e) {
    this.setData({ evidenceText: e.detail.value });
  },

  async refreshPreview() {
    if (!this.data.goal) return;
    const seq=this.previewSeq=(this.previewSeq||0)+1,token=auth.getToken();
    try {
      const res = await api.post('/api/points/preview', {
        freq_mode: this.data.goal.freq_mode,
        freq_n: this.data.goal.freq_n,
        weekdays: this.data.goal.weekdays,
        duration_min: this.data.duration,
        difficulty: this.data.goal.difficulty,
        window_start: this.data.goal.window_start,
        window_end: this.data.goal.window_end,
        custom_points: this.data.goal.custom_points,
      });
      if(!this.closed&&seq===this.previewSeq&&token===auth.getToken())this.setData({ previewPoints: res.points });
    } catch (e) { /* 预览失败不打断 */ }
  },

  async submit() {
    if (this.data.submitting||this.data.uploading||this.closed||this.succeeded) return;
    if (!this.data.duration || this.data.duration < 1) {
      return wx.showToast({ title: '时长需大于 0', icon: 'none' });
    }
    const token=auth.getToken();this.setData({ submitting: true,error:'' });
    try {
      const res = await api.post(`/api/goals/${this.data.goalId}/checkin`, {
        duration_min: this.data.duration,
        evidence_text: this.data.evidenceText.trim(),
        evidence_id:this.data.photo?.id||null,
      });
      if(this.closed||token!==auth.getToken())return;this.succeeded=true;
      wx.showToast({ title: `+${res.points} 分`, icon: 'success' });
      this.backTimer=setTimeout(() => {if(!this.closed&&token===auth.getToken())wx.navigateBack();}, 800);
    } catch (e) {
      if(!this.closed&&token===auth.getToken())this.setData({error:e.message||'打卡失败'});
    } finally {
      if(!this.closed&&token===auth.getToken())this.setData({ submitting: false });
    }
  },
});
