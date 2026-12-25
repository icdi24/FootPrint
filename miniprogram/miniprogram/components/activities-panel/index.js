const {data,onShow,onUnload,...methods}=require('../../utils/activities-controller')();Component({data,methods,lifetimes:{attached(){onShow.call(this);},detached(){onUnload?.call(this);}}});
