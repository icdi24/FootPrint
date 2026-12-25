const bar=require('../../utils/tabbar');
Component({lifetimes:{attached(){const pages=getCurrentPages();this.ownerPage=pages[pages.length-1];bar.acquire(this.ownerPage,this);},detached(){bar.release(this.ownerPage,this);}}});
