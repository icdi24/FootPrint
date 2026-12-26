"""Headless Chrome integration test of production schedule UI with a local revision API.

Requires an existing Selenium installation and Chrome; adds no application dependencies.
python app/scripts/check-schedule-gestures.py --output <local-evidence-directory>
Use --baseline 427685e to record the original desktop failure without editing the checkout.
The HTTP fixture is deliberately isolated from accounts, databases and production.
"""
import argparse
import copy
import json
import mimetypes
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

from selenium import webdriver
from selenium.webdriver.chrome.service import Service
from selenium.webdriver.support.ui import WebDriverWait

ROOT = Path(__file__).resolve().parents[2]
parser = argparse.ArgumentParser()
parser.add_argument('--output', required=True)
parser.add_argument('--baseline')
parser.add_argument('--driver')
parser.add_argument('--extra-cycles', type=int, default=0, help='additional back-and-forth drags per layout')
args = parser.parse_args()
out = Path(args.output).resolve()
out.mkdir(parents=True, exist_ok=True)
requests = []
timeline = []
origin = time.monotonic_ns()


def record(event, **details):
    timeline.append({'ms': (time.monotonic_ns() - origin) // 1_000_000, 'event': event, **details})


block = {}
failure = None
release_patch = threading.Event()
release_patch.set()


def source(path):
    if args.baseline:
        return subprocess.check_output(['git', 'show', f'{args.baseline}:{path}'], cwd=ROOT)
    return (ROOT / path).read_bytes()


def fixture(mobile):
    desktop = source('public/web/index.html').decode('utf-8')
    board = desktop[desktop.index('<section class="board wood-panel sch-compact-board"'):]
    board = board[:board.index('</section>') + len('</section>')]
    body = '<main id="root"></main><div id="toast-root"></div>' if mobile else board + '<div id="toast"></div>'
    css = '/css/app.css' if mobile else '/web/styles.css'
    script = '/js/pages/home.js' if mobile else '/web/schedule-panel.js'
    setup = "await HomePage.render(document.getElementById('root'))" if mobile else ''
    # Real page renderers, CSS, API wrapper and lexical UI object; no window.UI shim.
    return f'''<!doctype html><html><head><meta charset="utf-8">
      <meta name="viewport" content="width=device-width,initial-scale=1">
      <link rel="stylesheet" href="{css}"><link rel="stylesheet" href="/css/schedule-rpg.css">
      </head><body data-view="today">{body}
      <script>const FP={{cred:'same-origin',url:x=>x}};
      const App={{isGuest:()=>false,state:{{}},showTab:()=>{{}}}}; window.icon=()=>'';</script>
      <script src="/js/api.js"></script><script src="/js/ui.js"></script>
      <script>window.FP_API=api;</script><script src="/js/schedule-engine.js"></script>
      <script src="{script}"></script><script>
      window.errors=[]; addEventListener('error',e=>errors.push(e.message));
      addEventListener('unhandledrejection',e=>errors.push(String(e.reason)));
      window.ready=false; setTimeout(async()=>{{ {setup}; window.ready=true; }},750);
      </script></body></html>'''.encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def reply(self, status, data, kind='application/json'):
        raw = data if isinstance(data, bytes) else json.dumps(data).encode()
        if self.path.startswith('/api/schedule'):
            record('response', method=self.command, path=self.path, status=status)
        self.send_response(status)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == '/fixture':
            return self.reply(200, fixture('mobile' in self.path), 'text/html; charset=utf-8')
        if path == '/api/home':
            return self.reply(200, {'me': {'username': '本地回归'}, 'partner': None})
        if path.startswith('/api/schedule'):
            record('GET', path=self.path)
            requests.append({'method': 'GET', 'path': path})
            return self.reply(200, {'pool': []} if path.endswith('/pool') else {'blocks': [copy.deepcopy(block)]})
        try:
            return self.reply(200, source('public' + path), mimetypes.guess_type(path)[0] or 'application/octet-stream')
        except (OSError, subprocess.CalledProcessError):
            self.reply(404, {})

    def do_PATCH(self):
        payload = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        record('PATCH', path=self.path, payload=payload)
        status = failure or (200 if payload.get('revision') == block['revision'] else 409)
        requests.append({'method': 'PATCH', 'payload': payload, 'status': status})
        if not release_patch.wait(10):
            return self.reply(503, {'error': 'Fixture timeout'})
        if status != 200:
            return self.reply(status, {'error': '该日程已被更新，请刷新后重试' if status == 409 else '本地模拟保存失败'})
        for key, target in [('start_min', 'startMin'), ('duration_min', 'durationMin')]:
            if key in payload:
                block[target] = payload[key]
        block['revision'] += 1
        self.reply(200, {'block': copy.deepcopy(block)})


server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
threading.Thread(target=server.serve_forever, daemon=True).start()
results = []
try:
    for mobile in ([False] if args.baseline else [False, True]):
        block.clear()
        block.update(id=1, title='本地生命周期回归', sourceType='custom', sourceId=None,
                     startMin=600, durationMin=90, revision=1)
        options = webdriver.ChromeOptions()
        options.add_argument('--headless=new')
        options.add_argument('--window-size=1280,900')
        options.add_argument('--disable-background-networking')
        options.add_argument('--no-proxy-server')
        options.add_argument('--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost')
        if mobile:
            options.add_experimental_option('mobileEmulation', {'deviceMetrics': {
                'width': 390, 'height': 844, 'pixelRatio': 1, 'touch': True, 'mobile': True}})
        driver = webdriver.Chrome(service=Service(args.driver) if args.driver else Service(), options=options)
        mode = 'mobile' if mobile else 'desktop'
        try:
            driver.get(f'http://127.0.0.1:{server.server_port}/fixture?{mode}')
            WebDriverWait(driver, 10).until(lambda d: d.execute_script('return window.ready && !!document.querySelector(".sch-block")'))
            assert driver.execute_script('return window.UI === undefined')
            refresh = 'HomePage.refresh()' if mobile else 'FP_SCH_PANEL.refresh()'

            def gesture(kind='move', dy=18, cancel=False, before_release=None):
                record('gesture', mode=mode, kind=kind, dy=dy)
                selector = '.sch-block' + ('' if kind == 'move' else ' .sch-handle.' + kind)
                box = driver.execute_script('return document.querySelector(arguments[0]).getBoundingClientRect().toJSON()', selector)
                x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
                if mobile:
                    driver.execute_cdp_cmd('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
                    driver.execute_cdp_cmd('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y + dy}]})
                else:
                    driver.execute_cdp_cmd('Input.dispatchMouseEvent', {'type': 'mouseMoved', 'x': x, 'y': y})
                    # Chrome 159 can lose capture before pointermove if CDP omits the held left button.
                    driver.execute_cdp_cmd('Input.dispatchMouseEvent', {'type': 'mousePressed', 'x': x, 'y': y, 'button': 'left', 'buttons': 1, 'clickCount': 1})
                    driver.execute_cdp_cmd('Input.dispatchMouseEvent', {'type': 'mouseMoved', 'x': x, 'y': y + dy, 'button': 'left', 'buttons': 1})
                if before_release:
                    driver.execute_script(before_release)
                if mobile:
                    driver.execute_cdp_cmd('Input.dispatchTouchEvent', {'type': 'touchCancel' if cancel else 'touchEnd', 'touchPoints': []})
                else:
                    driver.execute_cdp_cmd('Input.dispatchMouseEvent', {'type': 'mouseReleased', 'x': x, 'y': y + dy, 'button': 'left', 'clickCount': 1})
                time.sleep(.25)

            def check(name, kind='move', expected=200, before=None, **kwargs):
                start = len(requests)
                if before:
                    driver.execute_script(before)
                    time.sleep(.15)
                gesture(kind, **kwargs)
                delta = copy.deepcopy(requests[start:])
                patches = [r for r in delta if r['method'] == 'PATCH']
                results.append({'mode': mode, 'case': name, 'requests': delta})
                if not args.baseline:
                    assert len(patches) == (0 if expected is None else 1), (mode, name, patches)
                    if expected:
                        assert patches[0]['status'] == expected, patches
                        assert sum(r['path'] == '/api/schedule' for r in delta if r['method'] == 'GET') == 1, delta

            for i in range(4):
                check(f'consecutive-move-{i + 1}')
            if args.baseline:
                driver.find_element('css selector', '.sch-block').screenshot(str(out / 'desktop-baseline.png'))
                continue
            # Deliberately hold the second write. The third gesture must not silently
            # disappear or be replayed later with a different revision.
            check('rapid-first')
            start = len(requests)
            release_patch.clear()
            try:
                gesture(dy=-18)
                assert any(r['method'] == 'PATCH' for r in requests[start:])
                gesture()
                busy = driver.execute_script("return document.querySelector(arguments[0]).innerText",
                                             '#toast-root' if mobile else '#toast')
                results.append({'mode': mode, 'case': 'rapid-third-during-save',
                                'requests': copy.deepcopy(requests[start:]), 'notice': busy})
                assert '正在保存' in busy, (mode, busy)
                record('busy', mode=mode, notice=busy)
                driver.find_element('css selector', '#toast-root .toast' if mobile else '#toast').screenshot(str(out / f'{mode}-busy.png'))
            finally:
                release_patch.set()
            WebDriverWait(driver, 5).until(lambda _: any(r['method'] == 'GET' and r['path'] == '/api/schedule'
                                                        for r in requests[start:]))
            time.sleep(.25)
            assert sum(r['method'] == 'PATCH' for r in requests[start:]) == 1
            check('explicit-retry-after-save')
            # Keep the block in the viewport and record every request, including missing PATCHes.
            for cycle in range(args.extra_cycles):
                check(f'cycle-{cycle + 1}-up', dy=-18)
                check(f'cycle-{cycle + 1}-down')
            check('resize-bottom', 'bot')
            check('resize-top', 'top', dy=-12)
            driver.execute_async_script('Promise.resolve(' + refresh + ').then(arguments[0])')
            driver.execute_async_script('Promise.resolve(' + refresh + ').then(arguments[0])')
            check('after-two-renders')
            if mobile:
                driver.find_element('css selector', '[data-view="week"]').click()
                time.sleep(.15)
                driver.find_element('css selector', '[data-view="day"]').click()
                time.sleep(.15)
                check('week-day-return')
            # Page teardown/re-entry calls the same public lifecycle used by each router.
            leave = 'HomePage.destroy(); HomePage._root.remove()' if mobile else "FP_SCH_PANEL.destroy(); document.getElementById('schBoard').hidden=true"
            driver.execute_script(leave)
            if mobile:
                driver.execute_script("let root=document.createElement('main');root.id='root';document.body.prepend(root);HomePage.render(root)")
            else:
                driver.execute_script("document.getElementById('schBoard').hidden=false;FP_SCH_PANEL.refresh()")
            time.sleep(.2)
            check('page-return')
            # Other actor writes after the UI read: reject the old revision without overwriting it.
            block['startMin'] = 570
            block['revision'] += 1
            protected = copy.deepcopy(block)
            check('stale-revision', expected=409)
            assert block == protected
            toast = driver.find_element('css selector', '#toast-root .toast' if mobile else '#toast')
            assert toast.is_displayed() and '该日程已被更新' in toast.text
            record('conflict', mode=mode, notice=toast.text)
            toast.screenshot(str(out / f'{mode}-conflict.png'))
            check('fresh-gesture-after-conflict')
            failure = 500
            check('server-error', expected=500)
            failure = None
            check('after-server-error')
            check('destroy-during-gesture', expected=None,
                  before_release='HomePage.destroy()' if mobile else 'FP_SCH_PANEL.destroy()')
            driver.execute_async_script('Promise.resolve(' + refresh + ').then(arguments[0])')
            if mobile:
                check('touch-cancel', expected=None, cancel=True)
            check('final-move')
            driver.find_element('css selector', '.sch-block').screenshot(str(out / f'{mode}-final.png'))
            assert not driver.execute_script('return window.errors'), driver.execute_script('return window.errors')
        finally:
            driver.quit()
finally:
    server.shutdown()
    (out / 'times.json').write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding='utf-8')
    (out / 'network.json').write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
print(json.dumps({'cases': len(results), 'output': str(out), 'baseline': args.baseline}, ensure_ascii=False))
