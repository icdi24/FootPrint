// A custom tab bar lives outside the page stacking context. Hide it while any
// page modal is attached instead of trying to beat its z-index from page CSS.
const locks=new WeakMap();
function sync(page,index){
 if(!page)return;if(Number.isInteger(index))page._tabIndex=index;
 const bar=typeof page.getTabBar==='function'?page.getTabBar():null;
 if(bar&&typeof bar.setData==='function')bar.setData({...(Number.isInteger(page._tabIndex)?{selected:page._tabIndex}:{}),hidden:(locks.get(page)?.size||0)>0});
}
function acquire(page,owner){if(!page)return;let set=locks.get(page);if(!set){set=new Set();locks.set(page,set);}set.add(owner);sync(page);}
function release(page,owner){if(!page)return;locks.get(page)?.delete(owner);sync(page);}
module.exports={sync,acquire,release};
