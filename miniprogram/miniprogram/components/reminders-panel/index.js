const {data,onShow,onUnload,...methods}=require('../../utils/reminders-controller')();
Component({properties:{modal:Boolean},data,methods,lifetimes:{attached(){onShow.call(this);},detached(){onUnload.call(this);}}});
