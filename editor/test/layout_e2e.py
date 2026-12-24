"""End-to-end test of the layout tools (Phase 2): moving, resizing, adding and removing blocks and
sections, section settings, background photos and videos, the phone layout, a tablet's touch
drag, and a phone, where the layout tools stay hidden.

Start the servers with `npm run test:servers` (fresh state each time), then run:

    uv run --with playwright python -I test/layout_e2e.py

It uses the team-2 and tassel pages, and publishes tassel to the mock GitHub server.
Every request that is not to this computer is blocked, and no form is ever submitted.
It runs in Google Chrome when that is installed (Chromium cannot play the MP4 videos).
Screenshots go to test/shots/layout/."""
import json, os, sys, time
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.abspath(os.path.join(HERE, '..', '..'))
B = 'http://127.0.0.1:8787'
WORK = os.environ.get('KARDIA_WORK', os.path.join(SITE, '.mock-work'))
SHOTS = os.path.join(HERE, 'shots', 'layout')
M = os.path.join(SITE, 'media')
PHOTOS = [os.path.join(M, n) for n in ['easter-service-kardia-christian-church-20230409-0077.jpg', 'img-3605-2.jpg', 'img-3614.jpg']]
VIDEO = os.path.join(M, 'video', 'homepage-banner-1080p.mp4')
os.makedirs(SHOTS, exist_ok=True)

results = []
def ok(name, cond, detail=''):
    results.append((name, bool(cond), detail))
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''), flush=True)

external = []
console_errors = []
LOCAL = ('http://127.0.0.1', 'http://localhost', 'data:', 'blob:', 'about:')

def new_page(browser, who, **opts):
    ctx = browser.new_context(**opts)
    def route(r):
        if r.request.url.startswith(LOCAL):
            return r.continue_()
        external.append(r.request.url)
        return r.abort()
    ctx.route('**/*', route)
    page = ctx.new_page()
    page.on('console', lambda m: console_errors.append(f'{who}: {m.text}') if m.type == 'error' else None)
    page.on('pageerror', lambda e: console_errors.append(f'{who} pageerror: {e}'))
    return page

def sign_in_and_open(page, slug):
    page.goto(B + '/')
    page.locator('form.dev input[name=email]').fill('admin@example.test')
    page.locator('form.dev input[name=name]').fill('Ada Admin')
    page.locator('form.dev button[type=submit]').click()
    page.wait_for_selector('.app .top')
    page.goto(B + '/#/' + slug)
    page.reload()
    page.wait_for_selector('iframe.frame.is-active')
    active(page).locator('main section.sec').first.wait_for()
    page.wait_for_timeout(800)

def active(page):
    """The preview frame being shown (frames are double-buffered, so look it up after each redraw)."""
    return page.locator('iframe.frame.is-active').element_handle().content_frame()

def scale(page):
    """Preview pixels to page pixels: the desktop view is shrunk to fit a narrow stage."""
    el = page.locator('iframe.frame.is-active')
    return el.bounding_box()['width'] / el.evaluate('e => e.offsetWidth')

def pitches(page, fx):
    g = fx.evaluate("""() => { const cs = getComputedStyle(document.querySelector('main section.sec .fe'));
      return { cols: cs.gridTemplateColumns.split(' ').map(parseFloat), rows: cs.gridTemplateRows.split(' ').map(parseFloat), gap: parseFloat(cs.columnGap) }; }""")
    k = scale(page)
    return g, (g['cols'][2] + g['gap']) * k, (g['rows'][0] + g['gap']) * k

def area(fx, bid, bp='d'):
    return fx.locator(f'.fe-block[data-id="{bid}"]').evaluate(f"e => e.style.getPropertyValue('--{bp}-area')")

def nums(a):
    return [int(x) for x in a.split('/')]

def drag(page, x, y, dx, dy, steps=10):
    page.mouse.move(x, y)
    page.mouse.down()
    for i in range(1, steps + 1):
        page.mouse.move(x + dx * i / steps, y + dy * i / steps)
        page.wait_for_timeout(20)

def middle(box):
    return box['x'] + box['width'] / 2, box['y'] + box['height'] / 2

def wait_saved(page, timeout=20):
    t = time.time()
    while time.time() - t < timeout:
        if page.locator('.save').inner_text() == 'Draft saved':
            return True
        page.wait_for_timeout(200)
    return False

def draft(page, slug):
    return page.evaluate("async (s) => (await (await fetch('/api/pages/' + s)).json())", slug)

def stack_rank(blocks, bid):
    order = sorted(blocks, key=lambda b: (b['layout']['desktop'].get('z') or 0))
    return [b['id'] for b in order].index(bid)

def select_section(page, i, shot_dir=SHOTS):
    """Click a spot in section i that has no block on it."""
    sec = active(page).locator('main > section.sec').nth(i)
    sec.evaluate('e => e.scrollIntoView({ block: "center" })')
    page.wait_for_timeout(300)
    spot = sec.evaluate('''(sec) => {
      const r = sec.getBoundingClientRect();
      for (let y = r.bottom - 30; y > r.top + 10; y -= 17) for (let x = r.left + 6; x < r.right - 6; x += 23) {
        if (y < 0 || y > innerHeight) continue;
        const t = document.elementFromPoint(x, y);
        if (t && sec.contains(t) && !t.closest('.fe-block, [data-ed-item], [data-ed-img], .ed-layer, header')) return [x, y];
      }
      return null; }''')
    fb = page.locator('iframe.frame.is-active').bounding_box()
    k = scale(page)
    page.mouse.click(fb['x'] + spot[0] * k, fb['y'] + spot[1] * k)
    page.wait_for_timeout(400)
    sub = page.locator('.panel .pn-sub').inner_text() if page.locator('.panel .pn-sub').count() else ''
    return sub.startswith('Section')

with sync_playwright() as p:
    try:
        browser = p.chromium.launch(channel='chrome')
        chrome = True
    except Exception:
        browser = p.chromium.launch()
        chrome = False
        print('Google Chrome is not installed: the check that the video plays is skipped.')

    # ======================= desktop: team-2 =======================
    pg = new_page(browser, 'desktop', viewport={'width': 1440, 'height': 900})
    sign_in_and_open(pg, 'team-2')
    fx = active(pg)

    # ---------- select, drag, resize ----------
    img = fx.locator('main section.sec').first.locator('.fe-image').first
    bid = img.get_attribute('data-id')
    area0 = area(fx, bid)
    pg.mouse.click(*middle(img.bounding_box()))
    pg.wait_for_timeout(300)
    ok('a selected block shows its 8 handles', fx.locator('.ed-box').is_visible() and fx.locator('.ed-h').count() == 8)
    ok('the panel offers Arrange', pg.locator('.panel .arrange').count() == 1)
    pg.screenshot(path=f'{SHOTS}/01-selected.png')

    g, pitch, rpitch = pitches(pg, fx)
    ok('desktop grid has 26 tracks', len(g['cols']) == 26, str(len(g['cols'])))
    drag(pg, *middle(img.bounding_box()), pitch * 3, rpitch * 2)
    ok('the grid shows while dragging', fx.locator('.ed-grid').is_visible())
    pg.screenshot(path=f'{SHOTS}/02-dragging.png')
    pg.mouse.up()
    pg.wait_for_timeout(400)
    a0, area1 = nums(area0), area(fx, bid)
    a1 = nums(area1)
    ok('a drag moves the block 3 columns right and 2 rows down', a1 == [a0[0] + 2, a0[1] + 3, a0[2] + 2, a0[3] + 3], f'{area0} -> {area1}')
    ok('the block stays selected after the drag', fx.locator(f'.fe-block[data-id="{bid}"]').evaluate("e => e.classList.contains('ed-sel')"))
    ok('saved after the drag', wait_saved(pg))
    d = draft(pg, 'team-2')
    b = [x for x in d['draft']['data']['sections'][0]['blocks'] if x['id'] == bid][0]
    ok('the draft has the new desktop place', b['layout']['desktop']['col'] == [a1[1], a1[3]] and b['layout']['desktop']['row'] == [a1[0], a1[2]], json.dumps(b['layout']))

    h = fx.locator('.ed-h[data-h="se"]')
    drag(pg, *middle(h.bounding_box()), pitch * 2, rpitch * 3, steps=8)
    ok('the size shows while resizing', fx.locator('.ed-size').is_visible(), fx.locator('.ed-size').inner_text())
    pg.screenshot(path=f'{SHOTS}/03-resizing.png')
    pg.mouse.up()
    pg.wait_for_timeout(300)
    area2 = area(fx, bid)
    a2 = nums(area2)
    ok('a corner resize grows it 2 columns and 3 rows', a2 == [a1[0], a1[1], a1[2] + 3, a1[3] + 2], f'{area1} -> {area2}')

    # ---------- keys and undo ----------
    for key in ['ArrowLeft', 'ArrowLeft', 'ArrowUp']:
        pg.keyboard.press(key)
    pg.wait_for_timeout(300)
    a3 = nums(area(fx, bid))
    ok('arrow keys move it one column or row a press', a3 == [a2[0] - 1, a2[1] - 2, a2[2] - 1, a2[3] - 2], str(a3))
    pg.locator('button', has_text='Undo').first.click()
    pg.wait_for_timeout(600)
    ok('one Undo takes back all the arrow presses', area(active(pg), bid) == area2)
    pg.locator('button', has_text='Undo').first.click()
    pg.wait_for_timeout(600)
    pg.locator('button', has_text='Undo').first.click()
    pg.wait_for_timeout(800)
    fx = active(pg)
    ok('two more Undos return it to the start', area(fx, bid) == area0, area(fx, bid))

    fx.locator(f'.fe-block[data-id="{bid}"]').click()
    pg.wait_for_timeout(300)
    drag(pg, *middle(fx.locator(f'.fe-block[data-id="{bid}"]').bounding_box()), pitch * 4, 0, steps=5)
    pg.keyboard.press('Escape')
    pg.mouse.up()
    pg.wait_for_timeout(300)
    ok('Escape cancels a drag', area(fx, bid) == area0)

    # ---------- stacking ----------
    blocks = draft(pg, 'team-2')['draft']['data']['sections'][0]['blocks']
    rank0 = stack_rank(blocks, bid)
    fwd = pg.locator('.panel button', has_text='Bring forward')
    back = pg.locator('.panel button', has_text='Send back')
    use, step = (fwd, 1) if not fwd.is_disabled() else (back, -1)
    use.click()
    pg.wait_for_timeout(300)
    ok('saved after restacking', wait_saved(pg))
    blocks = draft(pg, 'team-2')['draft']['data']['sections'][0]['blocks']
    zs = sorted(b['layout']['desktop']['z'] for b in blocks)
    ok('Bring forward or Send back moves it one step in the stack', stack_rank(blocks, bid) == rank0 + step, f'{rank0} -> {stack_rank(blocks, bid)}')
    ok('stacking numbers stay 1 to n', zs == list(range(1, len(blocks) + 1)), str(zs))

    # ---------- a text block moves by its Move tab ----------
    txt = fx.locator('main section.sec').first.locator('.fe-text').first
    tid = txt.get_attribute('data-id')
    tb = txt.bounding_box()
    pg.mouse.click(tb['x'] + 5, tb['y'] + 5)
    pg.wait_for_timeout(300)
    ok('clicking text starts typing', pg.locator('.tb').is_visible())
    ok('a text block shows its Move tab', fx.locator('.ed-move').is_visible())
    ok('the formatting bar does not cover the Move tab', pg.locator('.tb').bounding_box()['y'] + pg.locator('.tb').bounding_box()['height'] <= fx.locator('.ed-move').bounding_box()['y'] + 1)
    pg.screenshot(path=f'{SHOTS}/04-text-move-tab.png')
    tarea0 = area(fx, tid)
    drag(pg, *middle(fx.locator('.ed-move').bounding_box()), -pitch * 2, rpitch, steps=8)
    pg.mouse.up()
    pg.wait_for_timeout(400)
    ok('the Move tab moves a text block', area(fx, tid) != tarea0, f'{tarea0} -> {area(fx, tid)}')
    ok('typing stops when the block is dragged', not pg.locator('.tb').is_visible())

    # ---------- copy, remove, undo from the toast ----------
    texts = lambda: active(pg).locator('main section.sec').first.locator('.fe-text').count()
    n0 = texts()
    pg.locator('.panel button', has_text='Copy').click()
    pg.wait_for_timeout(1000)
    ok('Copy adds a block', texts() == n0 + 1, str(texts()))
    pg.locator('.panel button', has_text='Remove').click()
    pg.wait_for_timeout(1000)
    ok('Remove takes it away', texts() == n0)
    ok('the toast offers Undo', pg.locator('.toast .toast-btn', has_text='Undo').count() == 1)
    pg.locator('.toast .toast-btn', has_text='Undo').click()
    pg.wait_for_timeout(1000)
    ok('Undo in the toast brings it back', texts() == n0 + 1, str(texts()))
    pg.keyboard.press('Escape')

    # ---------- add a section between two sections ----------
    secs = active(pg).locator('main > section.sec')
    nsec0 = secs.count()
    secs.nth(0).evaluate('e => e.scrollIntoView({block: "end"})')
    pg.wait_for_timeout(300)
    s0 = secs.nth(0).bounding_box()
    pg.mouse.move(s0['x'] + s0['width'] / 2 + 200, s0['y'] + s0['height'] - 4)
    pg.wait_for_timeout(300)
    fx = active(pg)
    ok('Add section shows on the line between sections', fx.locator('.ed-add-sec').is_visible())
    pg.screenshot(path=f'{SHOTS}/05-add-section.png')
    fx.locator('.ed-add-sec').click()
    pg.wait_for_selector('dialog.dlg')
    ok('the section picker lists 5 kinds', pg.locator('dialog .pick').count() == 5, str(pg.locator('dialog .pick').count()))
    pg.screenshot(path=f'{SHOTS}/06-section-picker.png')
    pg.locator('dialog .pick', has_text='Blank section').click()
    pg.wait_for_timeout(1200)
    fx = active(pg)
    ok('a blank section is added', fx.locator('main > section.sec').count() == nsec0 + 1)
    ok('the new section is selected', pg.locator('.panel .pn-title').inner_text() == 'Section')
    ok('an empty section says how to fill it', fx.locator('.ed-empty').count() >= 1)
    pg.screenshot(path=f'{SHOTS}/07-blank-section.png')

    # ---------- add blocks where the editor clicked ----------
    nb = fx.locator('main > section.sec').nth(1).bounding_box()
    pg.mouse.click(nb['x'] + nb['width'] * 0.6, nb['y'] + nb['height'] * 0.4)
    pg.wait_for_timeout(300)
    ok('Add block shows at the click', fx.locator('.ed-add-blk').is_visible())
    fx.locator('.ed-add-blk').click()
    pg.wait_for_selector('dialog.dlg')
    pg.screenshot(path=f'{SHOTS}/08-block-picker.png')
    pg.locator('dialog .pick', has_text='Text').first.click()
    pg.wait_for_timeout(1200)
    fx = active(pg)
    ok('a Text block is added', fx.locator('main > section.sec').nth(1).locator('.fe-text').count() == 1)
    ok('the new text is ready for typing', pg.locator('.tb').is_visible())
    pg.keyboard.type('Welcome, friends')
    pg.wait_for_timeout(200)
    pg.locator('.tb-done').click()
    pg.wait_for_timeout(500)
    ok('the typed words replace the placeholder', 'Welcome, friends' in fx.locator('main > section.sec').nth(1).inner_text())
    pg.screenshot(path=f'{SHOTS}/09-text-added.png')

    pg.keyboard.press('Escape')
    nb = fx.locator('main > section.sec').nth(1).bounding_box()
    pg.mouse.click(nb['x'] + 30, nb['y'] + nb['height'] - 20)
    pg.wait_for_timeout(300)
    with pg.expect_file_chooser() as fc:
        fx.locator('.ed-add-blk').click()
        pg.wait_for_selector('dialog.dlg')
        pg.locator('dialog .pick', has_text='Photo').first.locator('label').click()
    fc.value.set_files(PHOTOS[0])
    pg.wait_for_timeout(4000)
    fx = active(pg)
    ok('a Photo block is added', fx.locator('main > section.sec').nth(1).locator('.fe-image').count() == 1)
    ok('its panel asks for a description', pg.locator('.panel .fld-err').count() >= 1 and 'description' in pg.locator('.panel').inner_text())
    pg.screenshot(path=f'{SHOTS}/10-photo-added.png')
    sec1 = draft(pg, 'team-2')['draft']['data']['sections'][1]
    places = [b['layout']['desktop'] for b in sec1['blocks']]
    rows = lambda pl: set(range(pl['row'][0], pl['row'][1]))
    cols = lambda pl: set(range(pl['col'][0], pl['col'][1]))
    overlap = len(places) == 2 and rows(places[0]) & rows(places[1]) and cols(places[0]) & cols(places[1])
    ok('the new photo does not cover the new text', len(places) == 2 and not overlap, json.dumps(places))
    mob = [b['layout']['mobile'] for b in sec1['blocks']]
    ok('new blocks get phone places too, one under the other', len(mob) == 2 and not (rows(mob[0]) & rows(mob[1])), json.dumps(mob))

    # ---------- section settings ----------
    nb = fx.locator('main > section.sec').nth(1).bounding_box()
    pg.mouse.click(nb['x'] + nb['width'] - 30, nb['y'] + 10)
    pg.wait_for_timeout(300)
    pg.locator('.panel .swatch', has_text='Dark').click()
    pg.wait_for_timeout(800)
    ok('section colors change', active(pg).locator('main > section.sec').nth(1).get_attribute('data-theme') == 'dark')
    pg.locator('.panel .fld', has_text='Shape').locator('select').select_option('wavy')
    pg.wait_for_timeout(800)
    ok('a wavy bottom edge', 'wavy' in (active(pg).locator('main > section.sec').nth(1).get_attribute('data-div') or ''))
    pg.screenshot(path=f'{SHOTS}/11-section-settings.png')
    pg.locator('.panel .fld', has_text='Section height').locator('select').select_option('large')
    pg.wait_for_timeout(800)
    ok('section height Large', '100vh' in (active(pg).locator('main > section.sec').nth(1).get_attribute('style') or ''))
    ok('the last section cannot move down', pg.locator('.panel button', has_text='Move down').is_disabled())
    pg.locator('.panel button', has_text='Move up').click()
    pg.wait_for_timeout(900)
    ok('Move up', active(pg).locator('main > section.sec').nth(0).get_attribute('data-theme') == 'dark')
    pg.locator('.panel button', has_text='Move down').click()
    pg.wait_for_timeout(900)
    ok('Move down', active(pg).locator('main > section.sec').nth(1).get_attribute('data-theme') == 'dark')

    # ---------- the phone layout is arranged on its own ----------
    pg.locator('button.seg-btn', has_text='Phone').click()
    pg.wait_for_timeout(800)
    fx = active(pg)
    img = fx.locator('main section.sec').first.locator('.fe-image').first
    img.scroll_into_view_if_needed()
    pg.wait_for_timeout(300)
    marea0, darea0 = area(fx, bid, 'm'), area(fx, bid, 'd')
    g, mp, _ = pitches(pg, fx)
    ok('the phone grid has 10 tracks', len(g['cols']) == 10, str(len(g['cols'])))
    pg.mouse.click(*middle(img.bounding_box()))
    pg.wait_for_timeout(300)
    ok('the panel says it is the phone layout', 'phone layout' in pg.locator('.panel').inner_text())
    drag(pg, *middle(img.bounding_box()), mp, 0, steps=8)
    pg.mouse.up()
    pg.wait_for_timeout(400)
    ok('a phone drag changes only the phone place', area(fx, bid, 'm') != marea0 and area(fx, bid, 'd') == darea0, f'{marea0} -> {area(fx, bid, "m")}')
    pg.screenshot(path=f'{SHOTS}/12-phone.png')
    pg.locator('button.seg-btn', has_text='Desktop').click()
    pg.wait_for_timeout(600)
    ok('saved at the end', wait_saved(pg))
    pg.context.close()

    # ======================= desktop: tassel, every kind of block and section =======================
    pg = new_page(browser, 'tassel', viewport={'width': 1440, 'height': 900})
    sign_in_and_open(pg, 'tassel')

    for name, files in [('Button', None), ('Form', None), ('Scrolling text', None), ('Social links', None), ('Instagram', None), ('Photo slideshow', PHOTOS[:2])]:
        select_section(pg, 0)
        pg.locator('.panel button', has_text='Add a block').click()
        pg.wait_for_selector('dialog.dlg')
        pick = pg.locator('dialog .pick', has=pg.locator('.pick-name', has_text=name)).first
        if files:
            with pg.expect_file_chooser() as fc:
                pick.locator('label').click()
            fc.value.set_files(files)
            pg.wait_for_timeout(6000)
        else:
            pick.click()
            pg.wait_for_timeout(1200)
        ok(f'a {name} block is added', pg.locator('.panel .pn-title').inner_text() == name, pg.locator('.panel .pn-title').inner_text())
    fx = active(pg)
    sec0 = fx.locator('main > section.sec').nth(0)
    types = sec0.locator('.fe-block').evaluate_all('els => els.map(e => e.className.split(" ")[1])')
    ok('section 1 holds all the new blocks', all(t in types for t in ['fe-button', 'fe-form', 'fe-marquee', 'fe-social', 'fe-instagram', 'fe-gallery']), str(types))
    ok('no two blocks share a spot', len(set(sec0.locator('.fe-block').evaluate_all("els => els.map(e => e.style.getPropertyValue('--d-area'))"))) == len(types))
    sec0.scroll_into_view_if_needed()
    pg.screenshot(path=f'{SHOTS}/13-blocks.png')

    # ---------- background photo and video ----------
    select_section(pg, 0)
    pg.locator('.panel button', has_text='Remove the background photo').click()
    pg.wait_for_timeout(1200)
    ok('the background photo is removed', active(pg).locator('main > section.sec').nth(0).locator('.sec-bg img.sec-img').count() == 0)
    with pg.expect_file_chooser() as fc:
        pg.locator('.panel label', has_text='Add a photo').click()
    fc.value.set_files(PHOTOS[2])
    pg.wait_for_timeout(5000)
    ok('a new background photo shows', active(pg).locator('main > section.sec').nth(0).locator('.sec-bg img.sec-img').count() == 1)
    ok('the panel shows the shade slider', pg.locator('.panel .fld', has_text='Darken the photo').count() == 1)

    select_section(pg, 1)
    with pg.expect_file_chooser() as fc:
        pg.locator('.panel label', has_text='Add a video').click()
    fc.value.set_files(VIDEO)
    t0 = time.time()
    while time.time() - t0 < 90 and not active(pg).locator('main > section.sec').nth(1).locator('video.sec-video').count():
        pg.wait_for_timeout(1000)
    vid = active(pg).locator('main > section.sec').nth(1).locator('video.sec-video')
    vsrc = vid.locator('source').get_attribute('src') if vid.count() else None
    ok('a background video is added', bool(vsrc), str(vsrc))
    if vsrc:
        r = pg.evaluate("async (u) => { const r = await fetch(u, { headers: { Range: 'bytes=0-99' } }); return [r.status, r.headers.get('content-type'), (await r.arrayBuffer()).byteLength]; }", vsrc)
        ok('the unpublished video is served in byte ranges', r == [206, 'video/mp4', 100], str(r))
        if chrome:
            w = vid.evaluate('v => new Promise((ok) => { if (v.readyState >= 2) ok(v.videoWidth); else v.addEventListener("loadeddata", () => ok(v.videoWidth), { once: true }); setTimeout(() => ok(-1), 8000); })')
            ok('the video plays in the preview', w > 0, str(w))
    pg.screenshot(path=f'{SHOTS}/14-video.png')

    # The server refuses a file that is not an MP4, and photo text that is not base64.
    n_err = len(console_errors)
    st = pg.evaluate("""async () => {
      const a = await fetch('/api/videos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'not-a-video.mp4', width: 640, height: 360 }) });
      const b = await fetch('/api/videos/not-a-video.mp4', { method: 'PUT', headers: { 'Content-Type': 'video/mp4' }, body: new Uint8Array(4000).fill(65) });
      const c = await fetch('/api/media', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'not-a-photo.jpg', width: 10, height: 10 }) });
      const d = await fetch('/api/media/not-a-photo.jpg/full', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'QUJD","encoding":"utf-8' });
      const e = await fetch('/api/media/not-a-photo.jpg/full', { method: 'PUT', headers: { 'Content-Type': 'text/plain' }, body: 'QUJD\\nQUJD' });
      return [a.status, b.status, c.status, d.status, e.status]; }""")
    ok('a file that is not an MP4 is refused', st[:2] == [200, 400], str(st))
    ok('photo text with quotes or line breaks is refused', st[2:] == [200, 400, 400], str(st))
    pg.wait_for_timeout(300)
    # Chrome logs each refused request; those three are expected.
    console_errors[n_err:] = [e for e in console_errors[n_err:] if '400 (Bad Request)' not in e]

    # ---------- section kinds ----------
    n0 = active(pg).locator('main > section.sec').count()
    for kind, files in [('Card list', []), ('Carousel', PHOTOS[:2]), ('Banner slideshow', PHOTOS[:2]), ('Photo grid', PHOTOS)]:
        select_section(pg, active(pg).locator('main > section.sec').count() - 1)
        pg.locator('.panel button', has_text='Add a section below').click()
        pg.wait_for_selector('dialog.dlg')
        pick = pg.locator('dialog .pick', has=pg.locator('.pick-name', has_text=kind)).first
        if files:
            with pg.expect_file_chooser() as fc:
                pick.locator('label', has_text='Choose photos').click()
            fc.value.set_files(files)
            pg.wait_for_timeout(2500 * len(files) + 1500)
        else:
            pick.locator('button', has_text='Without photos').click()
            pg.wait_for_timeout(1500)
        ok(f'a {kind} section is added', pg.locator('.panel .pn-title').inner_text() == kind, pg.locator('.panel .pn-title').inner_text())
        fx = active(pg)
        fx.locator('main > section.sec').nth(fx.locator('main > section.sec').count() - 1).scroll_into_view_if_needed()
        pg.wait_for_timeout(600)
        pg.screenshot(path=f'{SHOTS}/15-{kind.replace(" ", "-").lower()}.png')
    ok('four sections were added', active(pg).locator('main > section.sec').count() == n0 + 4)

    # ---------- publish ----------
    ok('saved before publishing', wait_saved(pg))
    pg.locator('button', has_text='Publish').first.click()
    pg.wait_for_selector('dialog.dlg')
    ok('Publish first asks for photo descriptions', 'description' in pg.locator('dialog.dlg').inner_text())
    pg.locator('dialog.dlg button', has_text='OK').click()

    # Fill the new photo descriptions through the draft (the description fields are tested in e2e.py).
    d = draft(pg, 'tassel')
    page_data = d['draft']['data']
    def describe(n):
        if isinstance(n, list):
            for x in n: describe(x)
        elif isinstance(n, dict):
            if isinstance(n.get('src'), str) and n['src'].startswith('/media/') and not n['src'].startswith('/media/video/') and not n.get('alt'):
                n['alt'] = 'Test photo'
            for v in n.values(): describe(v)
    describe(page_data['sections'])
    st = pg.evaluate("async ([p, base]) => (await fetch('/api/drafts/tassel', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: p, baseSha: base }) })).status", [page_data, d['draft']['baseSha']])
    ok('descriptions saved', st == 200, str(st))
    pg.reload()
    pg.wait_for_selector('iframe.frame.is-active')
    active(pg).locator('main section.sec').first.wait_for()
    pg.wait_for_timeout(800)
    pg.locator('button', has_text='Publish').first.click()
    pg.wait_for_selector('dialog.dlg')
    pg.locator('dialog.dlg button', has_text='Publish').click()
    t0 = time.time()
    while time.time() - t0 < 60 and 'is live' not in pg.locator('.chip').inner_text():
        pg.wait_for_timeout(500)
    ok('published', 'is live' in pg.locator('.chip').inner_text(), pg.locator('.chip').inner_text())

    pub = json.load(open(os.path.join(WORK, 'content', 'pages', 'tassel.json')))
    vids = [s['background']['video'] for s in pub['sections'] if s.get('background') and s['background'].get('video')]
    ok('the published page has the video', len(vids) == 1, json.dumps(vids))
    if vids:
        vp = os.path.join(WORK, vids[0]['src'].lstrip('/'))
        ok('the video file is in the repo, unchanged', os.path.exists(vp) and os.path.getsize(vp) == os.path.getsize(VIDEO), vp)
        ok('its still picture is in the repo', os.path.exists(os.path.join(WORK, vids[0]['poster'].lstrip('/'))))
    kinds = [(s['type'], (s.get('list') or {}).get('layout')) for s in pub['sections']]
    ok('the published page has the four new sections', kinds[-4:] == [('list', 'simple'), ('list', 'carousel'), ('list', 'banner-slideshow'), ('gallery', None)], str(kinds))
    pg.context.close()

    # ======================= tablet: drag by touch =======================
    tab = {'width': 1194, 'height': 834}
    pg = new_page(browser, 'tablet', viewport=tab, screen=tab, has_touch=True, is_mobile=True, device_scale_factor=2)
    sign_in_and_open(pg, 'team-2')
    fx = active(pg)
    img = fx.locator('main section.sec').first.locator('.fe-image').first
    bid = img.get_attribute('data-id')
    before = area(fx, bid)
    pg.touchscreen.tap(*middle(img.bounding_box()))
    pg.wait_for_timeout(400)
    ok('tablet: a tap selects a block and shows the layout tools', fx.locator('.ed-box').is_visible() and pg.locator('.panel .arrange button', has_text='Copy').count() == 1)
    _, pitch, _ = pitches(pg, fx)
    cdp = pg.context.new_cdp_session(pg)
    x, y = middle(fx.locator('.ed-move').bounding_box())
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    for i in range(1, 11):
        cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + pitch * 2 * i / 10, 'y': y}]})
        pg.wait_for_timeout(20)
    cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    pg.wait_for_timeout(500)
    b0, b1 = nums(before), nums(area(fx, bid))
    ok('tablet: dragging the Move tab by touch moves the block 2 columns', b1 == [b0[0], b0[1] + 2, b0[2], b0[3] + 2], f'{before} -> {area(fx, bid)}')
    pg.screenshot(path=f'{SHOTS}/16-tablet.png')
    pg.locator('button', has_text='Undo').first.click()
    pg.wait_for_timeout(600)
    ok('tablet: saved', wait_saved(pg))
    pg.context.close()

    # ======================= phone: words and photos only =======================
    ph = {'width': 390, 'height': 844}
    pg = new_page(browser, 'phone', viewport=ph, screen=ph, has_touch=True, is_mobile=True, device_scale_factor=3)
    sign_in_and_open(pg, 'team-2')
    fx = active(pg)
    ok('phone: the layout tools are off', not fx.evaluate("() => document.documentElement.classList.contains('ed-lay')"))
    img = fx.locator('main section.sec').first.locator('.fe-image').first
    bid = img.get_attribute('data-id')
    before = area(fx, bid)
    img.scroll_into_view_if_needed()
    pg.touchscreen.tap(*middle(img.bounding_box()))
    pg.wait_for_timeout(500)
    panel = pg.locator('.panel').inner_text()
    ok('phone: a tap on a photo still opens its panel', pg.locator('.panel .pn-title').count() == 1 and 'Photo' in pg.locator('.panel .pn-title').inner_text(), pg.locator('.panel .pn-title').inner_text() if pg.locator('.panel .pn-title').count() else '')
    ok('phone: no handles or Move tab', not fx.locator('.ed-box').is_visible())
    ok('phone: the panel says layouts need a computer or tablet', 'computer or tablet' in panel)
    ok('phone: no Copy, Remove or stacking buttons', pg.locator('.panel .arrange button').count() == 0)
    pg.screenshot(path=f'{SHOTS}/17-phone-device.png')
    pg.keyboard.press('ArrowRight')
    pg.wait_for_timeout(300)
    ok('phone: arrow keys do not move blocks', area(fx, bid) == before)
    select_section(pg, 0)
    sp = pg.locator('.panel').inner_text()
    ok('phone: the section panel has no layout settings', 'computer or tablet' in sp and pg.locator('.panel .swatch').count() == 0 and pg.locator('.panel button', has_text='Move up').count() == 0, sp[:160])
    ok('phone: no Add block button on the page', not fx.locator('.ed-add-blk').is_visible())
    txt = fx.locator('main section.sec').first.locator('.fe-text').first
    txt.scroll_into_view_if_needed()
    tb = txt.bounding_box()
    pg.touchscreen.tap(tb['x'] + 10, tb['y'] + 10)
    pg.wait_for_timeout(500)
    ok('phone: tapping text still starts typing', pg.locator('.tb').is_visible())
    pg.screenshot(path=f'{SHOTS}/18-phone-typing.png')
    pg.keyboard.press('Escape')
    pg.context.close()

    browser.close()

ok('only Google sign-in was blocked from outside', all(u.startswith('https://accounts.google.com/') for u in external), '; '.join(sorted(set(external))[:5]))
# Only the Google sign-in script, which the test blocks, may fail to load.
real_errors = [e for e in console_errors if 'Failed to load resource: net::ERR_FAILED' not in e]
ok('no errors in the browser console', not real_errors, str(real_errors[:5]))

passed = sum(1 for _, c, _ in results if c)
print(f'\n{passed} of {len(results)} checks passed')
sys.exit(0 if passed == len(results) else 1)
