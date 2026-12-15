"""Profile settings presentation, synthetic records only."""
from pathlib import Path
import os
from playwright.sync_api import sync_playwright, expect
OUT=Path(os.environ.get("PAYSPLIT_VISUAL_EVIDENCE","/tmp/paysplit-visual-evidence"))
OUT.mkdir(parents=True,exist_ok=True)
BASE="http://127.0.0.1:4173"
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":1440,"height":1050})
    errors=[]
    page.on("pageerror",lambda e:errors.append(str(e)))
    page.route("**/*",lambda route:route.continue_() if route.request.url.startswith(BASE+"/") else route.abort())
    page.goto(BASE+"/tests/browser/profile-settings.html")
    expect(page.get_by_role("heading",name="Fixture Person")).to_be_visible()
    expect(page.get_by_label("Email address")).to_have_attribute("readonly","")
    expect(page.get_by_label("Country")).to_be_disabled()
    expect(page.get_by_text("••••00000001",exact=True)).to_be_visible()
    expect(page.get_by_text("af000000-0000-4000-8000-000000000001",exact=True)).to_have_count(0)
    for width in [320,390,768,1440]:
        page.set_viewport_size({"width":width,"height":1050})
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"),width
        expect(page.get_by_label("Mobile number")).to_be_visible()
    page.screenshot(path=str(OUT/"profile-settings-desktop.png"),full_page=True,animations="disabled")
    page.set_viewport_size({"width":390,"height":844})
    page.screenshot(path=str(OUT/"profile-settings-mobile.png"),full_page=True,animations="disabled")
    page.get_by_label("Mobile number").fill("08111111111")
    page.get_by_label("Expected monthly salary").fill("850000.25")
    page.get_by_label("Expected payday").select_option("31")
    page.get_by_role("switch").uncheck()
    page.get_by_role("button",name="Save fixture settings").click()
    expect(page.get_by_text("08111111111|850000.25|31|false",exact=True)).to_be_visible()
    page.get_by_role("button",name="Return to dashboard").click()
    expect(page.get_by_text("Returned to dashboard fixture")).to_be_visible()
    assert not errors,errors
    browser.close()
print("Profile settings visual fixture passed")
