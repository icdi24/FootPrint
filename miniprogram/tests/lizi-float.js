const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const template = fs.readFileSync(require.resolve('../miniprogram/components/lizi-float/index.wxml'), 'utf8');
const fab = template.match(/<view\b[^>]*class="fab"[^>]*>/)?.[0];
assert.ok(fab, 'expanded float button exists');
assert.match(fab, /\bbindtap="open"/);
assert.match(fab, /\bbindtouchstart="start"/, 'allow the platform to deliver a tap after touchstart');
assert.doesNotMatch(fab, /\bcatch:?touchstart=/);
for (const phase of ['move', 'end', 'cancel']) {
  assert.ok(fab.includes(`catchtouch${phase}="${phase}"`), `keep touch${phase} intercepted`);
}
let component, token = '', now = 1000;
const storage = new Map(), navigation = [];
const info = { windowWidth: 390, windowHeight: 753 };
const wx = {
  getWindowInfo: () => info,
  getStorageSync: key => storage.get(key),
  setStorageSync: (key, value) => storage.set(key, value),
  removeStorageSync: key => storage.delete(key),
  navigateTo: value => navigation.push(value.url)
};
vm.runInNewContext(fs.readFileSync(require.resolve('../miniprogram/components/lizi-float/index.js'), 'utf8'), {
  Component: value => component = value, wx, Date: { now: () => now },
  require: () => ({ getToken: () => token })
});
Object.assign(component, component.methods);
component.setData = value => Object.assign(component.data, value);
component.lifetimes.attached.call(component);
component.open(); assert.equal(component.data.guestGate, true); assert.equal(navigation.length, 0);
component.login({ currentTarget: { dataset: { mode: 'register' } } });
assert.equal(navigation[0], '/pages/login/login?mode=register');
const touch = (x, y) => ({ touches: [{ clientX: x, clientY: y }] });
// The VM dispatches open explicitly. Real coordinate-to-tap delivery needs a device or simulator.
token = 'synthetic-session';
for (const distance of [0, 4]) {
  component.start(touch(355, 329));
  if (distance) component.move(touch(357, 331));
  assert.equal(component.drag.moved, false);
  component.end();
  component.open();
  assert.equal(component.data.chatOpen, true, `${distance}px movement permits a tap`);
  component.closeChat();
}
for (const finish of ['end', 'cancel']) {
  component.start(touch(355, 329));
  component.move(touch(358, 331));
  assert.equal(component.drag.moved, true, '5px starts a drag');
  component[finish]();
  assert.equal(component.drag, null);
  assert.equal(component.suppressUntil, now + 350);
  now += 349;
  component.open();
  assert.equal(component.data.chatOpen, false, `${finish} suppresses the release tap`);
  now += 1;
  component.open();
  assert.equal(component.data.chatOpen, true);
  component.closeChat();
}
component.start(touch(360, 330)); component.move(touch(361, 331));
assert.equal(component.data.x, null, 'small movement is still a tap');
component.move(touch(160, 230)); component.end();
assert.equal(component.data.x, 146, 'drag preserves pointer offset');
const saved = storage.get('lcb_lizi_position'); assert.ok(saved.x > 0 && saved.x < 1);
component.open(); assert.equal(component.data.chatOpen, false, 'release tap suppressed');
now += 351; component.open(); assert.equal(component.data.chatOpen,true); assert.equal(navigation.length,1,'chat opens within current page'); component.closeChat(); assert.equal(component.data.chatOpen,false);
component.hide(); component.pageLifetimes.show.call(component); assert.equal(component.data.hidden, true);
component.recall(); assert.equal(component.data.hidden, false); assert.equal(component.data.x, 146, 'recall preserves custom location');
info.windowWidth = 195; component.restore(); assert.equal(component.data.x, 73, 'restore uses viewport ratio');
component.start(touch(80, 200)); component.move(touch(300, 900)); component.end();
assert.equal(component.data.x, null); assert.equal(component.data.y, null); assert.equal(storage.has('lcb_lizi_position'), false);
component.open(); component.pageLifetimes.hide.call(component); assert.equal(component.data.guestGate, false);
component.start(touch(170,320));component.move(touch(20,100));assert.notEqual(component.data.x,null);
component.cancel();assert.equal(component.data.x,null,'touchcancel restores persisted position');assert.equal(storage.has('lcb_lizi_position'),false,'touchcancel must not persist provisional drag');
component.start(touch(170,320));component.move(touch(20,100));component.pageLifetimes.hide.call(component);
component.pageLifetimes.show.call(component);assert.equal(component.data.x,null,'page switch cancels provisional drag');
console.log('PASS float touch bindings, guest gate, 0/4/5px drag threshold, end/cancel suppression, hide/recall, resize and edge snap');
