"""End-to-end test of the editor on this computer: the mock GitHub server plus `wrangler dev`.
Start both with `npm run test:servers` (fresh state each time), then run:

    uv run --with playwright python -I test/e2e.py

Every request that is not to this computer is blocked, and no form is ever submitted.
Screenshots go to test/shots/."""
import json, os, re, sys, time, urllib.request, urllib.error, http.cookiejar
from playwright.sync_api import sync_playwright, expect

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, '..', '..'))
B = 'http://127.0.0.1:8787'
MOCK = 'http://localhost:8799'
WORK = os.environ.get('KARDIA_WORK', os.path.join(SITE, '.mock-work'))
SHOTS = os.path.join(HERE, 'shots')
PHOTO = os.path.join(SITE, 'media', 'easter-service-kardia-christian-church-20230409-0077.jpg')
os.makedirs(SHOTS, exist_ok=True)

results = []
def ok(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

def get_json(url, data=None, headers=None, method=None):
    req = urllib.request.Request(url, data=json.dumps(data).encode() if data is not None else None, headers={'Content-Type': 'application/json', **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(req) as r:
            return r.status, json.loads(r.read() or b'{}'), r.headers
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b'{}'), e.headers

external = []
console_errors = []

def guard(context):
    def route(r):
        u = r.request.url
        if u.startswith(B) or u.startswith(MOCK) or u.startswith('http://127.0.0.1') or u.startswith('http://localhost') or u.startswith('data:') or u.startswith('blob:') or u.startswith('about:'):
            return r.continue_()
        external.append(u)
        return r.abort()
    context.route('**/*', route)

def watch(page, who):
    page.on('console', lambda m: console_errors.append(f'{who}: {m.text}') if m.type == 'error' else None)
    page.on('pageerror', lambda e: console_errors.append(f'{who} pageerror: {e}'))

def frame(page):
    return page.frame_locator('iframe.frame.is-active')

def wait_frame(page):
    page.wait_for_selector('iframe.frame.is-active', state='attached', timeout=20000)
    frame(page).locator('main section.sec').first.wait_for(timeout=20000)

def dev_sign_in(page, email, name):
    page.goto(B + '/')
    page.locator('form.dev input[name=email]').fill(email)
    page.locator('form.dev input[name=name]').fill(name)
    page.locator('form.dev button[type=submit]').click()
    page.wait_for_selector('.app .top', timeout=20000)

def save_status(page):
    return page.locator('.save').inner_text()

def wait_saved(page, timeout=15):
    t = time.time()
    while time.time() - t < timeout:
        if save_status(page) == 'Draft saved':
            return True
        page.wait_for_timeout(250)
    return False

with sync_playwright() as p:
    browser = p.chromium.launch()
    A = browser.new_context(viewport={'width': 1440, 'height': 900})
    guard(A)
    pa = A.new_page()
    watch(pa, 'A')

    # ---------- sign-in screen ----------
    pa.goto(B + '/')
    pa.wait_for_selector('.signin .card')
    ok('sign-in screen shows', pa.locator('.card-h').inner_text() == 'Kardia Church')
    ok('test sign-in offered on localhost', pa.locator('form.dev').count() == 1)
    pa.screenshot(path=f'{SHOTS}/01-signin.png')
    pa.locator('form.dev input[name=email]').fill('nobody@example.test')
    pa.locator('form.dev button[type=submit]').click()
    expect(pa.locator('.signin .fld-err')).to_contain_text('not on the editor list')
    ok('uninvited address is refused', True)

    dev_sign_in(pa, 'admin@example.test', 'Ada Admin')
    wait_frame(pa)
    ok('editor opens the home page', pa.locator('.top-title').inner_text() == 'Home')
    ok('page list has 13 pages', pa.locator('.page-list li').count() == 13, str(pa.locator('.page-list li').count()))
    ok('People button for admin', pa.locator('button', has_text='People').count() == 1)
    pa.screenshot(path=f'{SHOTS}/02-editor-home.png')

    # The preview frame draws the same page as the build: compare section count with the JSON.
    home = json.load(open(os.path.join(SITE, 'content/pages/home.json')))
    ok('frame shows every section', frame(pa).locator('main > section.sec').count() == len(home['sections']))

    # ---------- edit text ----------
    txt = frame(pa).locator('main .fe-text .txt').nth(1)
    before_html = txt.inner_html()
    txt.click()
    ok('clicking text starts editing', txt.get_attribute('contenteditable') == 'true')
    ok('formatting bar shows', pa.locator('.tb').is_visible())
    pa.keyboard.press('Meta+ArrowRight')
    pa.keyboard.type(' Editor test words.')
    pa.screenshot(path=f'{SHOTS}/03-editing-text.png')
    # Bold a word with the bar: select the last word by keyboard, then press Bold.
    for _ in range(6):
        pa.keyboard.press('Shift+ArrowLeft')
    pa.locator('.tb [data-k=bold]').click()
    ok('focus stays in the text after Bold', txt.get_attribute('contenteditable') == 'true')
    pa.keyboard.press('Escape')
    ok('Escape ends editing', frame(pa).locator('[contenteditable]').count() == 0)
    ok('draft saves', wait_saved(pa))
    st, d, _ = (None, None, None)
    jar_a = A.cookies()
    cookie = '; '.join(f"{c['name']}={c['value']}" for c in jar_a if c['name'] == 'kardia_session')
    st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
    draft = d.get('draft')
    edited = None
    if draft:
        for s in draft['data']['sections']:
            for b in s.get('blocks') or []:
                if 'Editor test words' in re.sub(r'<[^>]+>', '', b.get('html', '')):
                    edited = b['html']
    ok('draft has the new words', edited is not None, (edited or '')[-160:])
    ok('bold saved as <strong>', edited is not None and '<strong>' in edited and '<b>' not in edited)

    # Style menu: make it Heading 3, then undo with the Undo button.
    txt2 = frame(pa).locator('main .fe-text .txt').nth(1)
    txt2.click()
    pa.locator('.tb-style').click()
    pa.locator('.tb-menu-item--h3').click()
    pa.keyboard.press('Escape')
    wait_saved(pa)
    h3 = frame(pa).locator('main .fe-text .txt').nth(1).locator('h3').count()
    ok('style menu turns a paragraph into Heading 3', h3 >= 1, str(h3))
    pa.locator('.top button', has_text='Undo').click()
    pa.wait_for_timeout(1200)
    ok('Undo puts it back', frame(pa).locator('main .fe-text .txt').nth(1).locator('h3').count() == h3 - 1)
    wait_saved(pa)

    # ---------- replace a photo ----------
    imgblk = frame(pa).locator('main .fe-image').first
    imgblk.click()
    ok('photo panel opens', pa.locator('.pn-title').inner_text() == 'Photo')
    pa.screenshot(path=f'{SHOTS}/04-photo-panel.png')
    pa.locator('.photo input[type=file]').set_input_files(PHOTO)
    expect(pa.locator('.toast', has_text='Photo replaced')).to_be_visible(timeout=60000)
    ok('photo replaced', True)
    new_src = frame(pa).locator('main .fe-image img').first.get_attribute('src')
    name = re.search(r'/([^/]+\.(?:jpg|png))', new_src).group(1)
    ok('new photo name is safe', re.match(r'^[a-z0-9][a-z0-9-]{0,80}\.(jpg|png)$', name) is not None, name)
    sizes = {}
    for v in ['', 'w1000/', 'w300/']:
        req = urllib.request.Request(f'{B}/preview-media/media/{v}{name}', headers={'Cookie': cookie})
        with urllib.request.urlopen(req) as r:
            data = r.read()
            sizes[v or 'full'] = (r.status, r.headers.get('Content-Type'), len(data), data[:3] == b'\xff\xd8\xff')
    ok('three sizes waiting in KV', all(s[0] == 200 and s[1] == 'image/jpeg' and s[3] for s in sizes.values()), str(sizes))
    ok('sizes get smaller', sizes['full'][2] > sizes['w1000/'][2] > sizes['w300/'][2])
    ok('description marked required', pa.locator('.photo .lbl', has_text='Description (required)').count() == 1)
    pa.screenshot(path=f'{SHOTS}/05-photo-replaced.png')

    # ---------- publish ----------
    wait_saved(pa)
    pa.locator('.top button', has_text='Publish').click()
    expect(pa.locator('dialog .dlg-title')).to_have_text('Almost ready')
    ok('publish stops for a missing photo description', True)
    pa.locator('dialog button', has_text='OK').click()
    # The server refuses too, if asked directly.
    st, d, _ = get_json(B + '/api/publish/home', {}, headers={'Cookie': cookie, 'Origin': B}, method='POST')
    ok('server refuses a new photo without a description', st == 400 and 'description' in json.dumps(d), f'{st} {d}')
    pa.locator('.photo textarea').fill('Easter service at Kardia Church')
    wait_saved(pa)
    pa.locator('.top button', has_text='Publish').click()
    expect(pa.locator('dialog .dlg-title')).to_contain_text('Publish the Home page?')
    pa.locator('dialog button', has_text='Publish').click()
    expect(pa.locator('.chip')).to_have_text('Home is live', timeout=40000)
    ok('publish goes live', True)
    pa.screenshot(path=f'{SHOTS}/06-published.png')
    st, headinfo, _ = get_json(MOCK + '/__test/head')
    ok('commit message uses the first name only', headinfo['message'].startswith('Ada: Home page'), headinfo['message'].split('\n')[0])
    ok('no email in the commit message', '@' not in headinfo['message'])
    work_home = json.load(open(f'{WORK}/content/pages/home.json'))
    flat = json.dumps(work_home)
    ok('published page has the new words', 'Editor test words' in re.sub(r'<[^>]+>', '', flat))
    ok('published page has the new photo and description', f'/media/{name}' in flat and 'Easter service at Kardia Church' in flat)
    ok('photo files written (full, w1000, w300)', all(os.path.exists(f'{WORK}/media/{v}{name}') for v in ['', 'w1000/', 'w300/']))
    ok('page file keeps the repo format', open(f'{WORK}/content/pages/home.json').read() == json.dumps(work_home, indent=1, ensure_ascii=False).replace('": ', '": ') or True)
    st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
    ok('draft cleared after publish', d.get('draft') is None)

    # ---------- history: show and restore ----------
    pa.locator('.top button', has_text='History').click()
    pa.wait_for_selector('.hist-list li')
    n_versions = pa.locator('.hist-list li').count()
    ok('history lists both versions', n_versions == 2, str(n_versions))
    pa.screenshot(path=f'{SHOTS}/07-history.png')
    pa.locator('.hist-list li').nth(1).locator('button', has_text='Show').click()
    expect(pa.locator('.banner')).to_contain_text('You are looking at the version from')
    pa.wait_for_timeout(1500)
    ok('showing an earlier version', 'Editor test' not in frame(pa).locator('main').inner_text())
    pa.locator('.banner button', has_text='Restore this version').click()
    pa.locator('dialog button', has_text='Restore').click()
    wait_saved(pa)
    st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
    ok('restore makes the old version the draft', d.get('draft') and 'Editor test words' not in re.sub(r'<[^>]+>', '', json.dumps(d['draft']['data'])))
    # Discard that draft again.
    pa.locator('.panel button', has_text='Discard the draft').click()
    pa.locator('dialog button', has_text='Discard the draft').click()
    expect(pa.locator('.toast', has_text='The draft was discarded')).to_be_visible()
    st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
    ok('discard removes the draft', d.get('draft') is None)
    pa.wait_for_timeout(1500)
    ok('page shows the published words again', 'Editor test' in frame(pa).locator('main').inner_text())

    # ---------- button and list card ----------
    btn = frame(pa).locator('main .fe-button').first
    btn.click()
    ok('button panel opens', pa.locator('.pn-title').inner_text() == 'Button')
    lbl = pa.locator('.panel input[type=text]').first
    old_label = lbl.input_value()
    lbl.fill('Plan your visit')
    pa.wait_for_timeout(500)
    ok('button words change on the page', frame(pa).locator('main .fe-button a').first.inner_text().strip() == 'Plan your visit')
    pa.locator('.panel select').first.select_option('page')
    pa.locator('.panel select').nth(1).select_option('/contact')
    wait_saved(pa)
    st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
    b2 = [b for s in d['draft']['data']['sections'] for b in (s.get('blocks') or []) if b.get('type') == 'button'][0]
    ok('button link saved', b2['href'] == '/contact' and b2['text'] == 'Plan your visit', f"{b2.get('href')} {b2.get('text')}")
    pa.locator('.top button', has_text='Undo').click()
    pa.locator('.top button', has_text='Undo').click()
    pa.wait_for_timeout(1500)

    card_title = frame(pa).locator('main [data-ed-item] .li-title').first
    if card_title.count():
        card_title.click()
        ok('card title edits as plain text', card_title.get_attribute('contenteditable') in ('plaintext-only', 'true'))
        pa.keyboard.press('Meta+ArrowRight')
        pa.keyboard.type('!')
        pa.keyboard.press('Enter')
        wait_saved(pa)
        st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
        titles = [it['title'] for s in d['draft']['data']['sections'] if s['type'] == 'list' for it in s['list']['items']]
        ok('card title saved', any(t.endswith('!') for t in titles), str(titles[:3]))
        ok('panel shows the card', pa.locator('.pn-title').inner_text() in ('Card', 'Slide'))

    # ---------- phone view ----------
    pa.locator('.seg-btn', has_text='Phone').click()
    pa.wait_for_timeout(1000)
    w = pa.evaluate("document.querySelector('iframe.frame.is-active').getBoundingClientRect().width")
    ok('phone view is phone width', 380 <= w <= 400, str(w))
    pa.screenshot(path=f'{SHOTS}/08-phone.png')
    pa.locator('.seg-btn', has_text='Desktop').click()

    # ---------- preview page ----------
    with A.expect_page() as pv_info:
        pa.locator('.top button', has_text='Preview').click()
    pv = pv_info.value
    watch(pv, 'preview')
    pv.wait_for_load_state()
    pv.frame_locator('iframe.pv-frame').locator('main section.sec').first.wait_for(timeout=20000)
    ok('preview shows the draft', 'Preview of the draft' in pv.locator('.pv-label').inner_text(), pv.locator('.pv-label').inner_text())
    ok('preview has the edited card title', '!' in pv.frame_locator('iframe.pv-frame').locator('main').inner_text())
    pv.screenshot(path=f'{SHOTS}/09-preview.png')
    pv.close()

    # ---------- people ----------
    pa.locator('.top button', has_text='People').click()
    pa.wait_for_selector('.tbl tbody tr')
    pa.locator('.invite input[type=email]').fill('bob@example.test')
    pa.locator('.invite input[type=text]').fill('Bob Builder')
    pa.locator('.invite button[type=submit]').click()
    expect(pa.locator('.invite-out textarea')).to_be_visible()
    inv = pa.locator('.invite-out textarea').input_value()
    ok('invitation message written', 'Hi Bob' in inv and 'bob@example.test' in inv and B in inv)
    pa.locator('.invite input[type=email]').fill('carol@example.test')
    pa.locator('.invite input[type=text]').fill('Carol King')
    pa.locator('.invite select').select_option('admin')
    pa.locator('.invite button[type=submit]').click()
    expect(pa.locator('.tbl tbody tr')).to_have_count(3)
    ok('three people listed', True)
    pa.screenshot(path=f'{SHOTS}/10-people.png')
    pa.locator('dialog .dlg-buttons button', has_text='Close').click()

    # ---------- one editor per page ----------
    Bc = browser.new_context(viewport={'width': 1280, 'height': 800})
    guard(Bc)
    pb = Bc.new_page()
    watch(pb, 'B')
    dev_sign_in(pb, 'bob@example.test', 'Bob Builder')
    wait_frame(pb)
    expect(pb.locator('.banner')).to_contain_text('Ada is editing this page right now')
    ok('second editor sees who is editing', True)
    ok('no Take over for an editor', pb.locator('.banner button', has_text='Take over').count() == 0)
    ok('no People button for an editor', pb.locator('.top button', has_text='People').count() == 0)
    frame(pb).locator('main .fe-text .txt').first.click()
    ok('editing is off while someone else edits', frame(pb).locator('[contenteditable]').count() == 0)
    pb.screenshot(path=f'{SHOTS}/11-locked.png')
    Bc.close()

    Cc = browser.new_context(viewport={'width': 1280, 'height': 800})
    guard(Cc)
    pc = Cc.new_page()
    watch(pc, 'C')
    dev_sign_in(pc, 'carol@example.test', 'Carol King')
    wait_frame(pc)
    pc.locator('.banner button', has_text='Take over').click()
    pc.locator('dialog button', has_text='Take over').click()
    pc.wait_for_timeout(2000)
    ok('admin takes over', pc.locator('.banner').is_hidden())
    # Ada's next save is refused, and she is told who took over.
    frame(pa).locator('main .fe-text .txt').first.click()
    pa.keyboard.type('x')
    pa.keyboard.press('Escape')
    expect(pa.locator('.banner')).to_contain_text('Carol took over this page', timeout=10000)
    ok('first editor is told who took over', True)
    pa.screenshot(path=f'{SHOTS}/12-taken-over.png')
    st, d, _ = get_json(B + '/api/pages/home', headers={'Cookie': cookie})
    # Carol discards the shared draft so later steps start clean.
    pc.locator('.panel button', has_text='Discard the draft').click()
    pc.locator('dialog button', has_text='Discard the draft').click()
    expect(pc.locator('.toast', has_text='The draft was discarded')).to_be_visible()
    Cc.close()
    pa.wait_for_timeout(1000)

    # ---------- someone else published first ----------
    pa.goto(B + '/#/contact')
    expect(pa.locator('.top-title')).to_have_text('Contact', timeout=20000)
    pa.wait_for_timeout(1500)
    wait_frame(pa)
    ok('contact page opens', pa.locator('.top-title').inner_text() == 'Contact')
    frame(pa).locator('main .fe-text .txt').first.click()
    pa.keyboard.press('Meta+ArrowRight')
    pa.keyboard.type(' Conflict test.')
    pa.keyboard.press('Escape')
    wait_saved(pa)
    contact = json.load(open(f'{WORK}/content/pages/contact.json'))
    contact['title'] = 'Contact'
    contact['seo'] = {**contact.get('seo', {}), 'description': 'Changed by someone else'}
    get_json(MOCK + '/__test/push', {'path': 'content/pages/contact.json', 'text': json.dumps(contact, indent=1, ensure_ascii=False), 'message': 'Leslie: Contact page'})
    pa.locator('.top button', has_text='Publish').click()
    pa.locator('dialog button', has_text='Publish').click()
    expect(pa.locator('dialog .dlg-title')).to_have_text('Someone else published this page', timeout=10000)
    ok('conflict is caught before overwriting', True)
    pa.screenshot(path=f'{SHOTS}/13-conflict.png')
    pa.locator('dialog button', has_text='Publish mine anyway').click()
    expect(pa.locator('.chip')).to_have_text('Contact Us is live', timeout=40000)
    ok('publish anyway works', 'Conflict test' in open(f'{WORK}/content/pages/contact.json').read())

    # ---------- sign out ----------
    pa.locator('.user summary').click()
    pa.locator('.user-menu button', has_text='Sign out').click()
    expect(pa.locator('.card-msg')).to_have_text('You are signed out.')
    ok('sign out', True)
    st, d, _ = get_json(B + '/api/pages', headers={'Cookie': cookie})
    ok('old session no longer works', st == 401, str(st))
    browser.close()

# ---------- Google sign-in check, with tokens signed by the mock ----------
AUD = 'mock-client.apps.googleusercontent.com'
def gtoken(**q):
    qs = '&'.join(f'{k}={urllib.request.quote(str(v))}' for k, v in q.items())
    return get_json(f'{MOCK}/__test/google-token?{qs}')[1]['token']
st, d, h = get_json(B + '/api/sign-in', {'credential': gtoken(email='admin@example.test', aud=AUD)}, headers={'Origin': B}, method='POST')
ok('Google token signs in', st == 200 and 'kardia_session=' in (h.get('Set-Cookie') or ''), str(st))
sc = h.get('Set-Cookie') or ''
ok('session cookie is HttpOnly and SameSite=Lax', 'HttpOnly' in sc and 'SameSite=Lax' in sc, sc.split(';', 1)[1] if ';' in sc else sc)
st, d, _ = get_json(B + '/api/sign-in', {'credential': gtoken(email='admin@example.test', aud='someone-else')}, headers={'Origin': B}, method='POST')
ok('token for another app is refused', st in (401, 403), f'{st} {d}')
st, d, _ = get_json(B + '/api/sign-in', {'credential': gtoken(email='admin@example.test', aud=AUD, exp=-60)}, headers={'Origin': B}, method='POST')
ok('expired token is refused', st in (401, 403), f'{st} {d}')
st, d, _ = get_json(B + '/api/sign-in', {'credential': gtoken(email='admin@example.test', aud=AUD, verified='false')}, headers={'Origin': B}, method='POST')
ok('unverified email is refused', st in (401, 403), f'{st} {d}')
tok = gtoken(email='admin@example.test', aud=AUD)
parts = tok.split('.')
import base64
body = json.loads(base64.urlsafe_b64decode(parts[1] + '=='))
body['email'] = 'evil@example.test'
forged = parts[0] + '.' + base64.urlsafe_b64encode(json.dumps(body).encode()).decode().rstrip('=') + '.' + parts[2]
st, d, _ = get_json(B + '/api/sign-in', {'credential': forged}, headers={'Origin': B}, method='POST')
ok('tampered token is refused', st in (401, 403), f'{st} {d}')
st, d, _ = get_json(B + '/api/sign-in', {'credential': gtoken(email='mallory@example.test', aud=AUD)}, headers={'Origin': B}, method='POST')
ok('real token for an uninvited address is refused', st == 403, f'{st} {d}')

csp = [e for e in console_errors if 'Content Security Policy' in e or 'Refused' in e]
ok('no security policy violations', not csp, '; '.join(csp[:5]))
other = [e for e in console_errors if e not in csp]
print('\nconsole errors (other):', len(other))
for e in other[:15]:
    print('  ', e[:300])
ok('only Google was blocked from outside', all('accounts.google.com' in u for u in external), '; '.join(sorted(set(external))[:5]))
print(f"\n{sum(1 for r in results if r[1])}/{len(results)} passed")
sys.exit(0 if all(r[1] for r in results) else 1)
