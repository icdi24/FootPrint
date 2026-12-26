"""Offline Chrome regression. Run with --driver pointing at an installed chromedriver."""
import argparse
import functools
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from selenium import webdriver
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait

PUBLIC = Path(__file__).resolve().parents[2] / 'public'

MOCK = r"""
window.errors = [];
window.addEventListener('error', e => errors.push(e.message));
window.addEventListener('unhandledrejection', e => errors.push(String(e.reason)));
window.sockets = [];
window.WebSocket = class {
  static CONNECTING = 0;
  static OPEN = 1;
  constructor() {
    sockets.push(this);
    queueMicrotask(() => { this.readyState = 1; this.onopen?.(); });
  }
  close() { this.readyState = 3; }
  push(pairId, senderId, id, type = 'pair_message') {
    this.onmessage({ data: JSON.stringify({ type, pairId, message: row(id, senderId), unread: 6 }) });
  }
};
const selfUser = { id: 1, username: 'TestA', avatar: 'A' };
const peer = { id: 2, username: 'TestB', nickname: 'TestB', avatar: 'B' };
window.row = (id, senderId = 2) => ({ id, senderId, content: 'synthetic-' + id, createdAt: '2026-01-01' });
window.snapshot = { pairId: 7, partner: peer, messages: [row(10)], unread: 1 };
window.calls = [];
window.hold = {};
window.callsFor = key => calls.filter(c => c.key === key);
window.reply = (key, data, status = 200) => {
  const call = calls.find(c => c.key === key && c.release);
  if (!call) throw Error('No pending ' + key);
  call.release(Response.json(data, { status }));
  delete call.release;
};
window.conflict = key => reply(key, { code: 'CHAT_PAIR_CHANGED', error: 'changed' }, 409);
window.fetch = async (url, options = {}) => {
  const path = new URL(url, location.href).pathname;
  const key = path === '/api/chat' ? 'snapshot' : path === '/api/chat/read' ? 'read' :
    path === '/api/chat/messages' ? (options.method === 'POST' ? 'send' : 'page') : null;
  const call = { url, key, body: options.body && JSON.parse(options.body) };
  if (key) {
    calls.push(call);
    if (hold[key]) return new Promise(resolve => { call.release = resolve; });
  }
  return Response.json(({
    '/api/me': { user: selfUser },
    '/api/home': { me: selfUser, partner: peer, today: '2026-01-01' },
    '/api/pair/status': { paired: true, partner: peer, pairId: 7 },
    '/api/partner': { partner: peer, today: { checked: 0, expected: 1 }, partnerStats: {}, myStats: {}, partnerToday: [], partnerGoals: [], partnerRecentRedemptions: [] },
    '/api/chat': snapshot,
    '/api/chat/messages': { messages: [row(9)], message: row(12, 1) },
    '/api/chat/read': { ok: true },
  })[path] || {});
};
window.el = selector => [...document.querySelectorAll(selector)].at(-1);
window.mobile = location.pathname === '/index.html';
window.openWindow = () => el(mobile ? '#partner-chat' : '[data-chat-open]').click();
window.closeWindow = () => {
  const button = el(mobile ? '.sheet-wrap .sheet-backdrop' : '[data-cancel]');
  button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  button.click();
};
window.inputEl = () => el(mobile ? '#chat-input' : '#chatInput');
window.listEl = () => el(mobile ? '#chat-list' : '#chatList');
window.sendText = value => {
  inputEl().value = value;
  el(mobile ? '#chat-send' : '[data-chat-send]').click();
};
"""


class Handler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def exercise(browser, url, mobile, output):
    js = browser.execute_script
    wait = WebDriverWait(browser, 6, poll_frequency=0.05)

    def until(expr):
        wait.until(lambda _: js('return ' + expr), expr)

    def check(expr):
        assert js('return ' + expr), expr

    def close():
        js('closeWindow()')
        until('!inputEl()')

    def opened():
        js('openWindow()')
        until('inputEl() && !inputEl().disabled')

    name = 'mobile' if mobile else 'desktop'
    browser.set_window_size(390 if mobile else 1360, 844)
    browser.get(url + ('/index.html?tab=partner' if mobile else '/web/index.html'))
    until("el('#partner-chat')" if mobile else 'window.__fp && __fp.getStore().partnerUser?.id === 2')
    if not mobile:
        js("el('[data-view=us]').click()")
        until("el('[data-chat-open]')")
    js("hold.snapshot = true; hold.read = true; openWindow();")
    check('inputEl().disabled')
    if not mobile:
        js("el('[data-phrase]').click()")
    js("sendText('blocked'); inputEl().value = '';")
    check("!callsFor('send').length")
    js("hold.snapshot = false; reply('snapshot', snapshot)")
    until("callsFor('read').length === 1")
    check("callsFor('read')[0].body.upToId === 10")
    if mobile:
        js("""
          const ws = sockets[0];
          ws.push(8, 2, 20);
          ws.push(7, 3, 21);
          ws.push(undefined, 2, 22);
          ws.push(7, 1, 12);
          ws.push(9, 1, 23);
        """)
        check("callsFor('read').length === 1 && !listEl().textContent.includes('synthetic-2')")
        js("App.setChatUnread(5); reply('read', { ok: true })")
        check("App.state.chatUnread === 5")
        js("""
          hold.read = false;
          sockets[0].push(7, 2, 13, 'message');
          sockets[0].push(7, 2, 14);
          listEl().dispatchEvent(new Event('scroll'));
        """)
        until("callsFor('page').length && listEl().textContent.includes('synthetic-9')")
        check("callsFor('read').at(-1).body.upToId === 14")
        check("""['expectedPairId=7','expectedPartnerId=2','before=10','limit=40'].every(
          q => callsFor('page')[0].url.includes(q))""")
        js("sockets[0].onclose({ code: 1006 })")
        until("sockets.length === 2 && callsFor('read').length === 4")
        js("sockets[0].push(7, 2, 25)")
        check("!listEl().textContent.includes('synthetic-25') && listEl().textContent.includes('synthetic-9')")
    else:
        js("hold.read = false; reply('read', { ok: true }); el('[data-phrase]').click()")
        until("callsFor('send').length === 1")
    js("hold.send = true; sendText('first'); inputEl().value = 'second';")
    js("reply('send', { message: row(12, 1) })")
    until("listEl().textContent.split('synthetic-12').length === 2")
    check("inputEl().value === 'second'")
    check("""calls.filter(c => ['read','send'].includes(c.key)).every(
      c => c.body.expectedPartnerId === 2 && c.body.expectedPairId === 7)""")
    if output:
        until("!el('.boot-splash')")
        browser.save_screenshot(str(output / (name + '-open.png')))

    js("sendText('late success')")
    close()
    opened()
    js("inputEl().value = 'keep'; reply('send', { message: row(32, 1) })")
    check("inputEl().value === 'keep' && !listEl().textContent.includes('synthetic-32')")
    js("sendText('stale')")
    close()
    opened()
    js("inputEl().value = 'keep'; conflict('send')")
    check("inputEl().value === 'keep' && !inputEl().disabled")
    js("sendText('reject'); conflict('send')")
    until("inputEl().disabled && !inputEl().value && listEl().textContent.includes('重新打开')")
    js("window.count = callsFor('send').length; inputEl().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))")
    if not mobile:
        js("el('[data-phrase]').click()")
    check("callsFor('send').length === count")
    close()
    for change in ["snapshot.pairId = 8", "snapshot.pairId = 7; snapshot.partner.id = 3"]:
        js(change + "; window.n = callsFor('read').length; openWindow()")
        until("listEl()?.textContent.includes('重新打开')")
        check("inputEl().disabled && callsFor('read').length === n")
        close()
    js("snapshot.partner.id = 2; delete snapshot.pairId")
    opened()
    js("sendText('legacy')")
    check("""[callsFor('read').at(-1), callsFor('send').at(-1)].every(c =>
      c.body.expectedPartnerId === 2 && !('expectedPairId' in c.body))""")
    js("reply('send', { message: row(30, 1) })")
    until("listEl().textContent.includes('synthetic-30')")
    close()
    js("snapshot.pairId = 7; hold.read = true")
    opened()
    js("inputEl().value = 'discard'; conflict('read')")
    until("inputEl().disabled && !inputEl().value")
    close()
    js("hold.read = false; hold.snapshot = true; openWindow()")
    close()
    js("hold.snapshot = false")
    opened()
    js("inputEl().value = 'keep'; reply('snapshot', { ...snapshot, pairId: 8 })")
    check("inputEl().value === 'keep' && !inputEl().disabled")
    close()
    js("hold.read = true")
    opened()
    close()
    opened()
    js("inputEl().value = 'keep'; if (mobile) App.setChatUnread(5); else __fp.getStore().chatUnread = 5")
    js("reply('read', { ok: true })")
    check("(mobile ? App.state.chatUnread : __fp.getStore().chatUnread) === 5 && !inputEl().disabled")
    js("hold.read = false; reply('read', { ok: true })")
    if mobile:
        js("hold.page = true; listEl().dispatchEvent(new Event('scroll')); conflict('page')")
        until("inputEl().disabled && !inputEl().value")
        close()
        opened()
    js("sendText('switch'); window.oldInput = inputEl(); window.oldList = listEl()")
    js("if (mobile) api.invalidateSession(false); else FP_API.invalidateSession(false)")
    js("reply('send', { message: row(40, 1) }); sockets.at(-1)?.push(7, 2, 41)")
    check("oldInput.value === '' && !oldList.textContent.includes('synthetic-4')")
    check("!errors.length")
    print('PASS', name, 'session, legacy, snapshot, read/send conflicts, old responses, account switch',
          'WS/echo/reconnect/page' if mobile else 'quick phrases')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--driver', required=True)
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=False)
    options = webdriver.ChromeOptions()
    for flag in ['--headless=new', '--disable-background-networking', '--no-proxy-server',
                 '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', '--disable-sync']:
        options.add_argument(flag)
    handler = functools.partial(Handler, directory=str(PUBLIC))
    with ThreadingHTTPServer(('127.0.0.1', 0), handler) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        with webdriver.Chrome(service=Service(args.driver), options=options) as browser:
            browser.execute_cdp_cmd('Page.addScriptToEvaluateOnNewDocument', {'source': MOCK})
            try:
                for mobile in (True, False):
                    exercise(browser, f'http://127.0.0.1:{server.server_port}', mobile, args.output)
            except Exception:
                print(browser.execute_script("return [errors, calls.map(c => c.key), document.body.innerText.slice(-240)]"))
                raise
            finally:
                server.shutdown()


if __name__ == '__main__':
    main()
