const {data,onShow,onUnload,...methods}=require('../../utils/campus-controller')();Component({data,methods,lifetimes:{attached(){onShow.call(this);},detached(){onUnload?.call(this);}}});
